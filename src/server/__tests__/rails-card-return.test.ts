import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ bank: vi.fn(), own: vi.fn() }));
vi.mock('../rails/providers.server', () => ({ safeHaven: mocks.bank }));
vi.mock('../rails/crypto-ramp.server', () => ({ ownAccount: mocks.own }));
import { returnCardCash } from '../rails/card-return.server';
import { fromUnits, toUnits } from '../rails/economics';
import { publicWithdrawal } from '../rails/card-float';
import { publicCardLedgerTransaction } from '../rails/card-events';
const result = (data: any) => ({ ok: true, status: 200, data: { statusCode: 200, data } });
function world(over: Record<string, any> = {}) {
  const row: any = { id: 'return-1', kind: 'card_withdrawal', status: 'pending', amount: '1000.00', fee: '50.00', details: { card_debit: 'taken' }, card_return_state: null, ...over };
  const sb = { from() {
    let patch: any; const filters: [string, any][] = [];
    const q: any = { update(v: any) { patch = v; return q; }, select: () => q, eq(k: string, v: any) { filters.push([k,v]); return q; }, is(k: string, v: any) { filters.push([k,v]); return q; }, async maybeSingle() {
      if (!filters.every(([k,v]) => v === null ? row[k] == null : row[k] === v)) return { data: null, error: null };
      if (patch) Object.assign(row, patch);
      return { data: structuredClone(row), error: null };
    } }; return q;
  } };
  return { sb, row, run: () => returnCardCash(sb, structuredClone(row)) };
}
beforeEach(() => {
  vi.stubEnv('SUDO_SETTLEMENT_BANK_ACCOUNT', '1000000001');
  vi.stubEnv('SAFEHAVEN_REVENUE_ACCOUNT', '1000000002');
  mocks.bank.mockReset(); mocks.own.mockReset();
  mocks.own.mockImplementation(async (number: string) => ({ number, name: 'Quarter Ltd', balance: toUnits('100000') }));
  mocks.bank.mockImplementation(async (_method: string, path: string, b: any) => path === '/transfers/name-enquiry' ? result({ sessionId: 'enquiry', accountName: 'Quarter Ltd' }) : result({ paymentReference: b.paymentReference, amount: 1000, status: 'Completed' }));
});
describe('automatic backing-cash return', () => {
  it('returns the entire ₦1,000 cash, including the ₦50 fee; the float gets ₦950', async () => {
    const w = world(); expect((await w.run()).confirmed).toBe(true);
    const call = mocks.bank.mock.calls.find((c) => c[1] === '/transfers');
    expect(call?.[2]).toMatchObject({ debitAccountNumber: '1000000001', beneficiaryAccountNumber: '1000000002', amount: 1000, paymentReference: 'return-1' });
    expect(fromUnits(toUnits(w.row.amount) - toUnits(w.row.fee), 2)).toBe('950.00');
    await w.run(); expect(mocks.bank.mock.calls.filter((c) => c[1] === '/transfers')).toHaveLength(1);
  });
  it('concurrent calls can claim only one bank send', async () => {
    const w = world(); await Promise.all([w.run(), w.run(), w.run()]);
    expect(mocks.bank.mock.calls.filter((c) => c[1] === '/transfers')).toHaveLength(1);
  });
  it('keeps a timeout pending and looks up the original reference, never sends it again', async () => {
    const w = world(); mocks.bank.mockImplementation(async (_m, path) => path === '/transfers/name-enquiry' ? result({ sessionId: 'enquiry', accountName: 'Quarter Ltd' }) : { ok: false, status: 502, data: {} });
    expect((await w.run()).confirmed).toBe(false); expect(w.row.card_return_state).toBe('sending');
    await w.run(); expect(mocks.bank.mock.calls.filter((c) => c[1] === '/transfers')).toHaveLength(1);
    mocks.bank.mockResolvedValue(result({ status: 'Completed', paymentReference: 'return-1', amount: 1000 }));
    expect((await w.run()).confirmed).toBe(true);
    expect(mocks.bank).toHaveBeenLastCalledWith('POST', '/transfers/status', { paymentReference: 'return-1' });
  });
  it('a process lost after claiming sends no new payment, only a status read', async () => {
    const w = world({ card_return_state: 'sending', card_return_from: '1000000001', card_return_to: '1000000002' });
    expect((await w.run()).confirmed).toBe(true); expect(mocks.bank).toHaveBeenCalledTimes(1);
    expect(mocks.bank.mock.calls[0]?.[1]).toBe('/transfers/status');
  });
  it('a refusal stays pending, visible to the owner, and is never automatically re-sent', async () => {
    const w = world(); mocks.bank.mockImplementation(async (_m, path) => path === '/transfers/name-enquiry' ? result({ sessionId: 'enquiry', accountName: 'Quarter Ltd' }) : result({ status: 'Failed' }));
    expect((await w.run()).confirmed).toBe(false); expect(w.row.card_return_state).toBe('refused');
    await w.run(); expect(mocks.bank.mock.calls.filter((c) => c[1] === '/transfers')).toHaveLength(1); expect(w.row.status).toBe('pending');
  });
  it('Processing, a not-found answer, a reversal and mismatched amount never count as confirmed', async () => {
    for (const answer of [result({ status: 'Processing', responseCode: '00' }), { ok: false, status: 404, data: {} }, result({ status: 'Completed', isReversed: true }), result({ status: 'Completed', amount: 999 })]) {
      const w = world({ card_return_state: 'sending', card_return_from: '1000000001', card_return_to: '1000000002' }); mocks.bank.mockResolvedValue(answer);
      expect((await w.run()).confirmed).toBe(false);
    }
  });
  it('different-account confirmations are refused and an unowned account cannot be debited', async () => {
    const w = world(); mocks.own.mockResolvedValue(null); expect((await w.run()).confirmed).toBe(false); expect(mocks.bank).not.toHaveBeenCalled();
    mocks.own.mockResolvedValue({ name: 'Quarter Ltd', balance: toUnits('100000') });
    mocks.bank.mockResolvedValue(result({ sessionId: 'e', accountName: 'Someone Else' }));
    expect((await w.run()).confirmed).toBe(false); expect(mocks.bank.mock.calls.filter((c) => c[1] === '/transfers')).toHaveLength(0);
  });
  it('the same verified account needs no bank transfer', async () => {
    vi.stubEnv('SAFEHAVEN_REVENUE_ACCOUNT','1000000001'); const w = world(); expect((await w.run()).confirmed).toBe(true); expect(mocks.bank).not.toHaveBeenCalled();
  });
  it('cash shortage waits without sending, then can proceed once funded', async () => {
    const w = world(); mocks.own.mockResolvedValue({ name: 'Quarter Ltd', balance: toUnits('900') });
    expect((await w.run()).confirmed).toBe(false); expect(w.row.card_return_state).toBe('due'); expect(mocks.bank).not.toHaveBeenCalled();
    mocks.own.mockResolvedValue({ name: 'Quarter Ltd', balance: toUnits('1000') }); expect((await w.run()).confirmed).toBe(true);
  });
  it('preserves the saved accounts even if configuration changes', async () => {
    const w = world({ card_return_state: 'due', card_return_from: '1000000001', card_return_to: '1000000002' }); vi.stubEnv('SAFEHAVEN_REVENUE_ACCOUNT','1999999999');
    await w.run(); expect(mocks.bank.mock.calls.find((c) => c[1] === '/transfers')?.[2].beneficiaryAccountNumber).toBe('1000000002');
  });
  it('never sends for an older successful withdrawal or before its card debit is saved', async () => {
    for (const over of [{ status: 'successful', card_return_state: 'legacy' }, { details: {} }]) expect((await world(over).run()).confirmed).toBe(false);
    expect(mocks.bank).not.toHaveBeenCalled();
  });
  it('keeps internal bank addresses and transfer state out of both partner reads', () => {
    const row = { kind: 'card_withdrawal', amount: '1000', fee: '50', card_return_state: 'sending', card_return_from: '1000000001', card_return_to: '1000000002', card_return_checked_at: 'now', platform_share: '50', provider: 'sudo' };
    for (const shown of [publicWithdrawal(row), publicCardLedgerTransaction(row)]) expect(shown).toEqual({ kind: 'card_withdrawal', amount: '1000', fee: '50' });
  });
});
