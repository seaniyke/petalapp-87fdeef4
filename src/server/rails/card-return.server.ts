/** Returns the backing cash for one float-card withdrawal. A claimed bank call is never sent twice. */
import { safeHaven } from './providers.server';
import { ownAccount } from './crypto-ramp.server';
import { bankTransferStatus } from './bank-transfer.server';
import { fromUnits, toUnits } from './economics';

type Row = Record<string, any>;
type Result = { row: Row; confirmed: boolean };
const now = () => new Date().toISOString();
const validAccount = (a: unknown): a is string => typeof a === 'string' && /^\d{10}$/.test(a);
const matches = (v: any, tx: Row) =>
  (v.paymentReference == null || v.paymentReference === tx['id']) &&
  (v.debitAccountNumber == null || v.debitAccountNumber === tx['card_return_from']) &&
  (v.beneficiaryAccountNumber == null || v.beneficiaryAccountNumber === tx['card_return_to']) &&
  (v.amount == null || Number(v.amount) === Number(tx['amount']));

export async function returnCardCash(sb: any, original: Row): Promise<Result> {
  let tx = original;
  if (tx['card_return_state'] === 'confirmed') return { row: tx, confirmed: true };
  if (tx['status'] !== 'pending' || tx['details']?.card_debit !== 'taken') return { row: tx, confirmed: false };
  const patch = async (values: Row, state: string | null) => {
    let q = sb.from('rails_transactions').update({ ...values, card_return_checked_at: now(), updated_at: now() }).eq('id', tx['id']).eq('kind', 'card_withdrawal').eq('status', 'pending');
    q = state === null ? q.is('card_return_state', null) : q.eq('card_return_state', state);
    const { data, error } = await q.select('*').maybeSingle();
    if (error) return null;
    return data as Row | null;
  };
  const reread = async (): Promise<Result> => {
    const { data } = await sb.from('rails_transactions').select('*').eq('id', tx['id']).maybeSingle();
    return { row: data ?? tx, confirmed: data?.card_return_state === 'confirmed' };
  };
  if (tx['card_return_state'] == null) {
    const from = process.env['SUDO_SETTLEMENT_BANK_ACCOUNT'], to = process.env['SAFEHAVEN_REVENUE_ACCOUNT'];
    if (!validAccount(from) || !validAccount(to)) return { row: tx, confirmed: false };
    const ready = await patch({ card_return_state: 'due', card_return_from: from, card_return_to: to }, null);
    if (!ready) return reread();
    tx = ready;
  }
  if (tx['card_return_state'] === 'refused' || tx['card_return_state'] === 'legacy') return { row: tx, confirmed: false };
  if (tx['card_return_state'] === 'sending') {
    // A timeout, crash or missing status is not permission to send the movement again.
    const r = await safeHaven('POST', '/transfers/status', { paymentReference: tx['id'] });
    const v = r.data?.data;
    if (r.ok && Number(r.data?.statusCode ?? 200) === 200 && v && matches(v, tx)) {
      const status = bankTransferStatus(v);
      const saved = await patch({ card_return_state: status === 'successful' ? 'confirmed' : status === 'failed' ? 'refused' : 'sending' }, 'sending');
      if (saved) return { row: saved, confirmed: saved['card_return_state'] === 'confirmed' };
    } else { await patch({}, 'sending'); }
    return reread();
  }
  if (tx['card_return_state'] !== 'due') return { row: tx, confirmed: false };
  const from = tx['card_return_from'], to = tx['card_return_to'];
  if (!validAccount(from) || !validAccount(to)) return { row: tx, confirmed: false };
  const [source, target] = await Promise.all([ownAccount(from), ownAccount(to)]);
  // Only accounts verified as ours may be used. The partner never supplies either address.
  if (!source || !target || source.balance < toUnits(String(tx['amount']))) { await patch({}, 'due'); return reread(); }
  if (from === to) {
    const saved = await patch({ card_return_state: 'confirmed' }, 'due');
    return saved ? { row: saved, confirmed: true } : reread();
  }
  const enq = await safeHaven('POST', '/transfers/name-enquiry', { bankCode: '090286', accountNumber: to });
  const session = enq.data?.data?.sessionId;
  const name = enq.data?.data?.accountName;
  const normal = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!enq.ok || Number(enq.data?.statusCode ?? 200) !== 200 || typeof session !== 'string' || !session || !target.name || typeof name !== 'string' || normal(name) !== normal(target.name)) { await patch({}, 'due'); return reread(); }
  const claimed = await patch({ card_return_state: 'sending' }, 'due');
  if (!claimed) return reread();
  tx = claimed;
  const r = await safeHaven('POST', '/transfers', {
    nameEnquiryReference: session, debitAccountNumber: from, beneficiaryBankCode: '090286', beneficiaryAccountNumber: to,
    amount: Number(fromUnits(toUnits(String(tx['amount'])), 2)), saveBeneficiary: false, narration: 'Card cash return', paymentReference: tx['id'],
  });
  const status = r.ok && Number(r.data?.statusCode ?? 200) === 200 && r.data?.data && matches(r.data.data, tx) ? bankTransferStatus(r.data.data) : 'pending';
  // Even a 4xx is kept for status verification; there is no automatic second send.
  const saved = await patch({ card_return_state: status === 'successful' ? 'confirmed' : status === 'failed' ? 'refused' : 'sending' }, 'sending');
  return saved ? { row: saved, confirmed: saved['card_return_state'] === 'confirmed' } : reread();
}

export async function cardReturnDesk(sb: any) {
  const { data, error } = await sb.from('rails_transactions').select('id, partner_id, amount, card_return_state, card_return_checked_at, created_at').eq('kind', 'card_withdrawal').eq('status', 'pending').order('created_at', { ascending: true }).order('id', { ascending: true }).limit(20);
  return error ? null : (data ?? []).map((r: any) => ({ id: r.id, business: r.partner_id, amount: r.amount, state: r.card_return_state === 'refused' ? 'needs_you' : 'processing', checked_at: r.card_return_checked_at, created_at: r.created_at }));
}
