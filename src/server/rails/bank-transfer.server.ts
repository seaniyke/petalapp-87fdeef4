/** Durable outward transfers. A request key never causes a second provider payment. */
import { addMarkup, computeFee, fromUnits, markupOf, ruleFor, splitFee, tierSplit, toUnits, type FeeSchedule } from "./economics";
import { safeHaven, sha256Hex } from "./providers.server";
import { rejectionReason } from "./transaction-event";

type Partner = { id: string; revenue_share_pct: number; fee_schedule: FeeSchedule };
type Input = { customer_id: string; session_id: string; bank_code: string; account_number: string; amount: string; narration: string; idempotency_key: string };
export type BankTransferDeps = {
  sb: any;
  customer: (id: string) => Promise<any>;
  gate: (c: any, amount: string, key: string) => Promise<Response | null>;
  release: (key: string) => Promise<void>;
  notify: (tx: any, previous: string) => Promise<void>;
};
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const err = (status: number, error: string) => reply({ error }, status);

/** Safe Haven statusCode=200 only means found; Created/Processing are not success. */
export function bankTransferStatus(data: any): "pending" | "successful" | "failed" {
  if (data?.isReversed === true) return "failed";
  const status = String(data?.status ?? "").toLowerCase();
  if (["completed", "successful", "success"].includes(status)) return "successful";
  if (["failed", "reversed"].includes(status)) return "failed";
  return "pending";
}
const refused = (r: any) => r.status >= 400 && r.status < 500 && ![408, 409, 429].includes(r.status);
const transactionReply = (tx: any, replayed = false, initial = false) => reply({ transaction: tx, ...(replayed ? { replayed: true } : {}), ...(tx.status === "pending" ? { reconciliation_required: true } : {}) }, tx.status === "pending" ? 202 : initial ? 201 : 200);

async function stored(p: Partner, key: string, d: BankTransferDeps) {
  const { data, error } = await d.sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("idempotency_key", key).maybeSingle();
  if (error) throw new Error("bank_transfer_store_unavailable");
  return data;
}
async function readTx(p: Partner, id: string, d: BankTransferDeps) {
  const { data, error } = await d.sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("id", id).maybeSingle();
  if (error || !data) throw new Error("bank_transfer_store_unavailable");
  return data;
}

/** Claim first; a lost/uncertain fee answer is queried later, never charged again. */
async function collectBankFee(p: Partner, tx: any, c: any, d: BankTransferDeps) {
  if (tx.status !== "successful" || toUnits(tx.fee) <= 0n || tx.details?.bank_reservation !== true) return tx;
  const { data: claimed, error } = await d.sb.rpc("rails_claim_bank_fee", { p_partner: p.id, p_tx: tx.id });
  if (error) throw new Error("bank_fee_store_unavailable");
  if (!claimed) return readTx(p, tx.id, d);
  let outcome = "pending";
  const reference = `${claimed.details.provider_reference}-fee`;
  const master = process.env["SAFEHAVEN_REVENUE_ACCOUNT"];
  try {
    if (!/^\d{10}$/.test(master ?? "")) outcome = "owed";
    else {
      const enq = await safeHaven("POST", "/transfers/name-enquiry", { bankCode: "090286", accountNumber: master });
      const session = enq.data?.data?.sessionId;
      if (!enq.ok || !session) outcome = "owed";
      else {
        const r = await safeHaven("POST", "/transfers", { nameEnquiryReference: session, debitAccountNumber: c.safehaven_account_number, beneficiaryBankCode: "090286", beneficiaryAccountNumber: master, amount: Number(claimed.fee), saveBeneficiary: false, narration: "Service fee", paymentReference: reference });
        const status = r.ok ? bankTransferStatus(r.data?.data) : refused(r) ? "failed" : "pending";
        outcome = status === "successful" ? "collected" : status;
      }
    }
  } catch { /* The durable claim retains pending on an unanswered fee call. */ }
  const { error: updateError } = await d.sb.from("rails_transactions").update({ details: { ...claimed.details, fee_collection: outcome, fee_reference: reference }, updated_at: new Date().toISOString() }).eq("partner_id", p.id).eq("id", tx.id).eq("details->>fee_collection", "pending");
  if (updateError) throw new Error("bank_fee_store_unavailable");
  return readTx(p, tx.id, d);
}

/** CAS prevents a delayed response or duplicate callback from regressing a terminal result. */
export async function settleBankTransfer(p: Partner, tx: any, data: any, d: BankTransferDeps) {
  const status = bankTransferStatus(data);
  let current = tx;
  if (status !== "pending" && tx.status === "pending") {
    const { data: saved, error } = await d.sb.from("rails_transactions").update({ status, ...(status === "failed" ? { fee: "0.00", partner_share: "0.00", platform_share: "0.00", details: { ...tx.details, reversed: data?.isReversed === true || String(data?.status).toLowerCase() === "reversed", failure_reason: "The bank did not complete this payment.", alert_reason: rejectionReason(data) } } : {}), provider_ref: data?.sessionId ?? tx.provider_ref, updated_at: new Date().toISOString() }).eq("partner_id", p.id).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
    if (error) throw new Error("bank_transfer_settlement_unavailable");
    current = saved ?? await readTx(p, tx.id, d);
    if (saved) {
      if (status === "failed") await d.release(tx.idempotency_key);
      try { await d.notify(saved, tx.status); } catch { /* The database queued the partner notification. */ }
    }
  } else current = await readTx(p, tx.id, d);
  if (current.status === "successful") {
    const c = await d.customer(current.customer_id);
    if (c?.safehaven_account_number) current = await collectBankFee(p, current, c, d);
  }
  return current;
}

export async function startBankTransfer(p: Partner, b: Input, d: BankTransferDeps): Promise<Response> {
  const amount = fromUnits(toUnits(b.amount), 2);
  const hash = await sha256Hex(JSON.stringify({ customer: b.customer_id, bank: b.bank_code, account: b.account_number, amount, narration: b.narration }));
  const matches = (tx: any) => tx.kind === "bank_transfer" && (tx.details?.request_hash ? tx.details.request_hash === hash : tx.customer_id === b.customer_id && fromUnits(toUnits(tx.amount), 2) === amount && tx.details?.beneficiary === b.account_number && tx.details?.bank_code === b.bank_code);
  let prev;
  try { prev = await stored(p, b.idempotency_key, d); } catch { return err(503, "bank_transfer_store_unavailable"); }
  if (prev) return matches(prev) ? transactionReply(prev, true) : err(409, "idempotency_conflict");
  const c = await d.customer(b.customer_id);
  if (!c?.safehaven_account_number) return err(409, "customer_has_no_bank_account");
  const no = await d.gate(c, amount, b.idempotency_key); if (no) return no;
  const rule = ruleFor("bank_transfer", p.fee_schedule), fee = computeFee(amount, rule);
  const asked = markupOf(amount, rule), markup = asked > fee ? fee : asked;
  const shares = addMarkup(tierSplit(amount, rule) ?? splitFee(fee - markup, rule.partner_pct ?? p.revenue_share_pct), markup);
  // References are globally unique within the shared provider client, not partner-chosen keys.
  const reference = `bank-${crypto.randomUUID()}`;
  const details = { bank_reservation: true, request_hash: hash, provider_reference: reference, beneficiary: b.account_number, bank_code: b.bank_code, fee_collection: fee === 0n ? "collected" : "unconfirmed" };
  const { data: tx, error } = await d.sb.from("rails_transactions").insert({ partner_id: p.id, kind: "bank_transfer", provider: "safehaven", customer_id: c.id, currency: "ngn", amount, fee: shares.fee, partner_share: shares.partner_share, platform_share: shares.platform_share, idempotency_key: b.idempotency_key, provider_ref: reference, status: "pending", details }).select("*").single();
  if (error || !tx) {
    try { prev = await stored(p, b.idempotency_key, d); } catch { return err(503, "bank_transfer_store_unavailable"); }
    return prev ? matches(prev) ? transactionReply(prev, true) : err(409, "idempotency_conflict") : err(503, "bank_transfer_reservation_unavailable");
  }
  let result: any;
  try {
    const r = await safeHaven("POST", "/transfers", { nameEnquiryReference: b.session_id, debitAccountNumber: c.safehaven_account_number, beneficiaryBankCode: b.bank_code, beneficiaryAccountNumber: b.account_number, amount: Number(amount), saveBeneficiary: false, narration: b.narration, paymentReference: reference });
    result = r.ok ? r.data?.data : refused(r) ? { status: "Failed" } : null;
  } catch { return transactionReply(tx); }
  try { return transactionReply(await settleBankTransfer(p, tx, result, d), false, true); }
  catch { return reply({ transaction: tx, reconciliation_required: true }, 202); }
}

export async function reconcileBankTransfer(p: Partner, id: string, d: BankTransferDeps): Promise<Response> {
  let tx;
  try { tx = await readTx(p, id, d); } catch { return err(404, "transaction_not_found"); }
  if (tx.kind !== "bank_transfer") return err(404, "transaction_not_found");
  if (tx.status === "pending") {
    try {
      const reference = tx.details?.provider_reference ?? tx.idempotency_key;
      const r = await safeHaven("POST", "/transfers/status", { paymentReference: reference });
      // A not-found result is not proof that a timed-out transfer did not happen.
      if (r.ok && Number(r.data?.statusCode ?? 200) === 200 && r.data?.data) tx = await settleBankTransfer(p, tx, r.data.data, d);
    } catch { return reply({ transaction: tx, reconciliation_required: true }, 202); }
  }
  if (tx.status === "successful" && tx.details?.fee_collection === "unconfirmed" && tx.details?.bank_reservation) {
    try {
      const c = await d.customer(tx.customer_id);
      if (c?.safehaven_account_number) tx = await collectBankFee(p, tx, c, d);
    } catch { return reply({ transaction: tx, reconciliation_required: true }, 202); }
  }
  if (tx.status === "successful" && tx.details?.fee_collection === "pending" && tx.details?.bank_reservation) {
    try {
      const reference = tx.details.fee_reference ?? `${tx.details.provider_reference}-fee`;
      const r = await safeHaven("POST", "/transfers/status", { paymentReference: reference });
      const status = r.ok && Number(r.data?.statusCode ?? 200) === 200 ? bankTransferStatus(r.data?.data) : "pending";
      if (status !== "pending") {
        const { error } = await d.sb.from("rails_transactions").update({ details: { ...tx.details, fee_collection: status === "successful" ? "collected" : "failed", fee_reference: reference }, updated_at: new Date().toISOString() }).eq("partner_id", p.id).eq("id", id).eq("details->>fee_collection", "pending");
        if (!error) tx = await readTx(p, id, d);
      }
    } catch { /* No automatic fee re-send. */ }
  }
  return transactionReply(tx);
}