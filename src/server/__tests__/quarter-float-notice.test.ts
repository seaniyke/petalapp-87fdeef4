import { describe, expect, it, vi } from 'vitest';
import { floatInvoiceNumber, floatNoticeDue, floatRetryAt } from '../rails/float-notice';
import { invoicePdf } from '../rails/invoice-pdf';
vi.mock('../rails/owner-email.server', () => ({ ownerAddress: vi.fn(async () => ({ name: 'KeshPay', to: 'support@keshonline.com' })) }));
const send = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../rails/credit-email.server', () => ({ deliver: send }));
import { sweepFloatNotices } from '../rails/float-notice.server';
function db(previous: string | null = null, balance = '500') {
  const updates: any[] = [];
  const row = { id: 'n1', partner_id: 'p1', reference: 'r1', kind: 'receipt', attempts: 0, facts: { receipt_id: 'abc-def', amount: '1000', fee: '0', credited: '1000', paid_at: '2026-12-24T09:00:00Z' } };
  const sb = { rpc: vi.fn(async (name: string) => ({ data: name === 'rails_pooled_balance' ? balance : null, error: null })), from: (table: string) => {
    const q: any = { select: () => q, eq: () => q, lte: () => q, order: () => q, update: (v: any) => { updates.push(v); return q; }, limit: async () => ({ data: [row], error: null }), maybeSingle: async () => ({ data: table === 'rails_customers' ? { id: 'c1' } : previous ? { status: previous } : null, error: null }), then: (resolve: any) => resolve({ error: null }) };
    return q;
  } };
  return { sb, row, updates };
}
describe('company float emails', () => {
  it('warns below 2000 but never for an unreadable balance', () => {
    expect(floatNoticeDue('1999.99')).toBe(true);
    expect(floatNoticeDue('2000')).toBe(false);
    expect(floatNoticeDue('0')).toBe(true);
    expect(floatNoticeDue(null)).toBe(false);
    expect(floatNoticeDue('oops')).toBe(false);
  });
  it('keeps a stable unique invoice per confirmed receipt and prints naira not USD', () => {
    expect(floatInvoiceNumber('abc-def')).toBe('QF-ABCDEF');
    expect(floatInvoiceNumber('abc-def')).not.toBe(floatInvoiceNumber('abc-dee'));
    const pdf = new TextDecoder().decode(invoicePdf({ number: 'QF-ABC', issued: '24 Dec 2026', status: 'paid', billedTo: { name: 'KeshPay', lines: [] }, items: [], total: 'NGN 1000.00', payUrl: 'https://usequarter.com/dashboard/cards', currencyLabel: 'Nigerian naira' }));
    expect(pdf).toContain('Nigerian naira');
    expect(pdf).not.toContain('US dollars');
  });
  it('sends the paid PDF and receipt to the current owner', async () => {
    send.mockClear(); send.mockResolvedValue(true);
    const d = db(); expect(await sweepFloatNotices(d.sb)).toBe(1);
    expect(send).toHaveBeenCalledWith('support@keshonline.com', 'p1', 'r1', expect.stringContaining('paid invoice'), expect.anything(), 'billing', [expect.objectContaining({ filename: 'QF-ABCDEF.pdf' })]);
    expect(d.updates).toContainEqual({ status: 'sent' });
  });
  it('does not mark a failed email as sent, and retries without losing the receipt', async () => {
    send.mockClear(); send.mockResolvedValue(false);
    const d = db('failed'); expect(await sweepFloatNotices(d.sb)).toBe(0);
    expect(send).toHaveBeenCalledOnce();
    expect(d.updates).not.toContainEqual({ status: 'sent' });
    expect(d.updates).toContainEqual(expect.objectContaining({ attempts: 1 }));
    expect(Date.parse(floatRetryAt(10, 0))).toBe(3600000);
  });
  it('never repeats an accepted receipt email', async () => {
    send.mockClear(); const d = db('accepted'); expect(await sweepFloatNotices(d.sb)).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
  it('cancels a stale low reminder when the float has recovered', async () => {
    send.mockClear(); const d = db(null, '3000'); d.row.kind = 'low'; Object.assign(d.row.facts, { threshold: '2000', balance: '500' });
    expect(await sweepFloatNotices(d.sb)).toBe(0); expect(send).not.toHaveBeenCalled(); expect(d.updates).toContainEqual({ status: 'cancelled' });
  });
});
