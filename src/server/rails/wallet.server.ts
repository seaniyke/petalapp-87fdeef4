/** Partner-scoped customer wallets and durable in-app transfer reservations. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { computeFee, fromUnits, markupOf, ruleFor, toUnits, type FeeSchedule } from "./economics";
import { blocksProduct, fundingOf, hasFullName, ownBankAccount, paidInFrom, payoutStep, publicRecipient, publicWalletBalance, recipientQuery, transferRoute, walletGate, walletTerms, WalletCashOutCheck, WalletCashOutInput, WalletResolveInput, WalletTransferInput, WalletWithdrawInput } from "./wallet";
import { maskAccount } from "./usd-accounts";
import { bankTransferStatus } from "./bank-transfer.server";
import { customerRules, levelState, storedRules } from "./levels.server";
import { hmacHex, safeHaven, sha256Hex } from "./providers.server";
import { lagosDayStart } from "./levels";
import { transactionEvent, depositEvent } from "./transaction-event";
import { connectEvent } from "./connect";

type Partner = { id: string; fee_schedule: FeeSchedule; blocked_products?: unknown };
type Deps = {
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
  forward: (id: string, event: unknown) => Promise<boolean>;
};
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const err = (status: number, error: string) => reply({ error }, status);

export async function walletFigures(sb: any, c: any) {
  const state = await levelState(sb, c.id, c);
  if (!state || state.level === null) return null;
  const mine = await customerRules(sb, state, await storedRules(sb));
  if (!mine) return null;
  const rules = mine.rules;
  const { data: balance, error: e1 } = await sb.rpc("rails_wallet_balance", { p_customer: c.id });
  const { data: committed, error: e2 } = await sb.rpc("rails_wallet_committed", { p_customer: c.id });
  if (e1 || e2 || balance === null || committed === null) return null;
  const terms = walletTerms(state.level, rules);
  // No setting may enlarge an unverified customer's wallet beyond the owner's hard limit; a verified wallet holds what its own rule says.
  const hardCap = toUnits("100000");
  const cap = state.level === 0 && !mine.wallet ? (terms.cap === null || terms.cap > hardCap ? hardCap : terms.cap) : terms.cap;
  return { balance: toUnits(String(balance)), committed: toUnits(String(committed)), cap, rules, level: state.level, wallet: mine.wallet };
}

export async function readWallet(c: any) {
  const figures = await walletFigures(supabaseAdmin, c);
  if (!figures) return err(503, "wallet_balance_unavailable");
  // A customer with a bank account of their own has no wallet to load: it is emptied into the account and stays shut.
  const shut = fundingOf(c) === "account" ? { can_credit: false, ...(figures.balance <= 0n ? { status: "closed", can_debit: false } : {}) } : {};
  return reply({ customer_id: c.id, balance: { ...publicWalletBalance(figures.balance, figures.cap, figures.committed), ...shut } });
}

/** Only a recorded result is replayed. Reserved/uncertain work is returned pending, never sent again. */
export async function handleCustomerTransfers(req: Request, seg: string[], p: Partner, d: Deps): Promise<Response> {
  const sb: any = supabaseAdmin;
  let raw: unknown;
  try { raw = await req.json(); } catch { return err(400, "invalid_json"); }
  if (seg.length === 3 && seg[2] === "resolve") {
    const parsed = WalletResolveInput.safeParse(raw);
    if (!parsed.success) return err(422, "invalid_request");
    const q = recipientQuery(parsed.data.recipient);
    if (!q) return err(422, "invalid_recipient");
    const columns = { id: "id", account: "safehaven_account_number", email: "email", username: "username", phone: "phone" };
    let query = sb.from("rails_customers").select("*").eq("partner_id", p.id).eq("pooled", false);
    query = q.by === "phone" ? query.in("phone", [q.value, `0${q.value}`, `234${q.value}`, `+234${q.value}`]) : query.eq(columns[q.by], q.value);
    const { data: c, error } = await query.maybeSingle();
    if (error) return err(503, "recipient_lookup_unavailable");
    if (!c) return err(404, "recipient_not_found");
    const funding = fundingOf(c), figures = funding === "wallet" ? await walletFigures(sb, c) : null;
    if (funding === "wallet" && !figures) return err(503, "wallet_balance_unavailable");
    const room = figures?.cap == null ? null : (figures.cap > figures.committed ? figures.cap - figures.committed : 0n);
    const ownRule = p.fee_schedule.wallet_transfer;
    const fee = parsed.data.amount && ownRule ? markupOf(parsed.data.amount, ownRule) : 0n;
    return reply({ recipient: publicRecipient(c, funding, room), fee: fromUnits(fee, 2), platform_fee: "0.00", partner_fee: fromUnits(fee, 2) });
  }
  if (seg.length !== 2) return err(404, "not_found");
  const parsed = WalletTransferInput.safeParse(raw);
  if (!parsed.success) return err(422, "invalid_request");
  const b = parsed.data, amount = toUnits(b.amount);
  if (amount <= 0n || b.customer_id === b.to_customer_id) return err(422, "invalid_transfer");
  const hash = await sha256Hex(JSON.stringify({ from: b.customer_id, to: b.to_customer_id, amount: fromUnits(amount, 2), narration: b.narration ?? "" }));
  const { data: prev, error: prevError } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
  if (prevError) return err(503, "transfer_store_unavailable");
  if (prev) return prev.kind === "wallet_transfer" && prev.details?.request_hash === hash ? reply({ transaction: prev, replayed: true }, prev.status === "pending" ? 202 : 200) : err(409, "idempotency_conflict");
  const { data: customers, error: ce } = await sb.from("rails_customers").select("*").eq("partner_id", p.id).in("id", [b.customer_id, b.to_customer_id]).eq("pooled", false);
  if (ce) return err(503, "customer_store_unavailable");
  const from = customers?.find((c: any) => c.id === b.customer_id), to = customers?.find((c: any) => c.id === b.to_customer_id);
  if (!from || !to) return err(404, "customer_not_found");
  const state = await levelState(sb, from.id, from);
  if (!state || state.level === null) return err(503, "limit_check_unavailable");
  const rules = (await customerRules(sb, state, await storedRules(sb)))?.rules;
  if (!rules) return err(503, "limit_check_unavailable");
  // A starter may receive but never send; a verified wallet sends to other customers within its own daily limit.
  if (state.level === 0 && state.tier !== "verified_wallet") return err(403, "verification_required_to_send");
  const no = walletGate(state.level, rules, "wallet_transfer");
  if (no) return reply({ error: no.code, message: no.message, required_level: no.required_level }, 403);
  const limit = rules[state.level].single_transfer_ngn;
  if (limit !== null && amount > toUnits(limit)) return err(403, "single_transfer_limit");
  const route = transferRoute(fundingOf(from), fundingOf(to));
  if (!route) return err(403, "transfer_not_available");
  const figures = fundingOf(to) === "wallet" ? await walletFigures(sb, to) : null;
  if (fundingOf(to) === "wallet" && !figures) return err(503, "limit_check_unavailable");
  // Petal's in-app fee is always zero; only the business's validated own markup may be collected.
  const rule = p.fee_schedule.wallet_transfer;
  const fee = rule ? markupOf(b.amount, rule) : 0n;
  const master = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "";
  if (route !== "ledger" && !/^\d{10}$/.test(master)) return err(503, "wallet_not_configured");
  // Money leaving a bank account must fit beside what its owner has set aside in savings.
  if (route === "bank" || route === "bank_to_wallet") {
    const kept = await (await import("./savings.server")).savingsRefusal(sb, from, amount + fee, b.idempotency_key);
    if (kept) return reply({ error: kept.code, message: kept.message }, kept.status);
  }
  const daily = rules[state.level].daily_transfer_ngn;
  if (daily !== null) {
    const { data, error } = await sb.rpc("rails_reserve_daily_transfer", { p_partner: p.id, p_customer: from.id, p_key: b.idempotency_key, p_amount: fromUnits(amount, 2), p_cap: daily, p_since: lagosDayStart(Date.now()) });
    if (error || !data) return err(503, "limit_check_unavailable");
    if (!data.ok) return err(403, "daily_transfer_limit");
  }
  const { data: reserved, error: re } = await sb.rpc("rails_reserve_wallet_transfer", {
    p_partner: p.id, p_from: from.id, p_to: to.id, p_key: b.idempotency_key, p_amount: fromUnits(amount, 2), p_fee: fromUnits(fee, 2),
    p_route: route, p_hash: hash, p_narration: b.narration ?? "In-app transfer", p_cap: figures?.cap == null ? null : fromUnits(figures.cap, 2),
  });
  if (re || !reserved) return err(503, "transfer_reservation_unavailable");
  if (reserved.result === "replayed") return reply({ transaction: reserved.transaction, replayed: true }, reserved.transaction.status === "pending" ? 202 : 200);
  if (reserved.result !== "reserved") {
    if (["recipient_limit", "insufficient", "invalid", "not_found", "conflict"].includes(reserved.result)) await sb.rpc("rails_release_unused_transfer_hold", { p_partner: p.id, p_customer: from.id, p_key: b.idempotency_key });
    return err(reserved.result === "conflict" ? 409 : 422, String(reserved.result));
  }
  let tx = reserved.transaction;
  const reference = route === "ledger" ? null : `wallet-${tx.id}`;
  if (reference) {
    const { data: saved, error } = await sb.from("rails_transactions").update({ provider_ref: reference, details: { ...tx.details, provider_reference: reference } }).eq("partner_id", p.id).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
    if (error || !saved) return reply({ transaction: tx, reconciliation_required: true }, 202);
    tx = saved;
  }
  let outcome: "confirmed" | "failed" | "uncertain" = "confirmed", collected = fee === 0n || route === "ledger", providerRef: string | null = null;
  try {
    if (route === "bank_to_wallet") {
      outcome = await d.transfer(from.safehaven_account_number, master, amount + fee, reference!, b.narration ?? "In-app transfer");
      collected = outcome === "confirmed";
    } else if (route === "bank" || route === "wallet_to_bank") {
      outcome = await d.transfer(route === "bank" ? from.safehaven_account_number : master, to.safehaven_account_number, amount, reference!, b.narration ?? "In-app transfer");
      if (outcome === "confirmed" && fee > 0n) collected = route === "wallet_to_bank" || await d.transfer(from.safehaven_account_number, master, fee, `${reference}-fee`, "In-app transfer fee") === "confirmed";
    }
    providerRef = reference;
  } catch { outcome = "uncertain"; }
  if (outcome === "uncertain") return reply({ transaction: tx, reconciliation_required: true }, 202);
  const { data: closed, error: closeError } = await sb.rpc("rails_close_wallet_transfer", { p_partner: p.id, p_tx: tx.id, p_status: outcome === "confirmed" ? "successful" : "failed", p_provider_ref: providerRef, p_collected: collected });
  if (closeError || !closed?.transaction) return reply({ transaction: tx, reconciliation_required: true }, 202);
  if (outcome === "failed") await sb.from("rails_transfer_holds").update({ released_at: new Date().toISOString() }).eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key);
  // The database queued both notifications while settling; receiver failures never undo money.
  try { await drainWalletEvents(2, p.id); } catch { /* the authenticated watchdog retries */ }
  return reply({ transaction: closed.transaction }, outcome === "confirmed" ? 201 : 422);
}

type Outcome = "confirmed" | "failed" | "uncertain";
type Transfer = Deps["transfer"];
export type PayoutDeps = {
  transfer: Transfer;
  resolve: (bankCode: string, account: string) => Promise<{ name: string | null; session: string } | null>;
  send: (from: string, session: string, bankCode: string, to: string, amount: bigint, ref: string, narration: string) => Promise<Outcome>;
};
const masterAccount = () => { const m = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? ""; return /^\d{10}$/.test(m) ? m : null; };

type Reserved = { result: "reserved" | "replayed"; transaction: any } | { result: "conflict" | "not_found" | "invalid" | "in_flight" | "empty" | "insufficient" | "daily_limit" | "unavailable" };
/** Sets a wallet payout aside in the database: one at a time per customer, never more than the wallet holds. `amount` null means everything. */
async function reservePayout(sb: any, partnerId: string, customerId: string, a: { key: string; amount: bigint | null; fee: bigint; hash: string; details: Record<string, unknown>; dayCap: bigint | null }): Promise<Reserved> {
  const { data, error } = await sb.rpc("rails_reserve_wallet_withdrawal", {
    p_partner: partnerId, p_customer: customerId, p_key: a.key, p_amount: a.amount === null ? null : fromUnits(a.amount, 2), p_fee: fromUnits(a.fee, 2),
    p_hash: a.hash, p_details: a.details, p_day_cap: a.dayCap === null ? null : fromUnits(a.dayCap, 2), p_since: lagosDayStart(Date.now()),
  });
  if (error || !data || typeof data.result !== "string") return { result: "unavailable" };
  return data as Reserved;
}

const closePayout = async (sb: any, id: string, status: "successful" | "failed"): Promise<any | null> => {
  const { data, error } = await sb.rpc("rails_close_wallet_withdrawal", { p_tx: id, p_status: status });
  return error || !data ? null : data;
};

/**
 * Hands one reserved payout to the bank, once. The row is claimed first, so a payout that is already with the bank
 * (or already closed as not sent) is never sent by a second caller; an unclear answer leaves it open to be looked up.
 */
async function payOut(sb: any, tx: any, send: (reference: string, amount: bigint) => Promise<Outcome>): Promise<any> {
  const { data: claimed, error } = await sb.from("rails_transactions").update({ details: { ...tx.details, payout: "claimed" }, updated_at: new Date().toISOString() })
    .eq("id", tx.id).eq("status", "pending").eq("details->>payout", "queued").select("*").maybeSingle();
  if (error || !claimed) return tx;
  let outcome: Outcome;
  try { outcome = await send(String(claimed.provider_ref), toUnits(String(claimed.amount))); } catch { outcome = "uncertain"; }
  if (outcome === "uncertain") return claimed;
  return (await closePayout(sb, claimed.id, outcome === "confirmed" ? "successful" : "failed")) ?? claimed;
}

const payoutReply = (tx: any, replayed = false) =>
  reply({ transaction: tx, ...(replayed ? { replayed: true } : {}), ...(tx.status === "pending" ? { reconciliation_required: true } : {}) }, tx.status === "pending" ? 202 : tx.status === "failed" ? 422 : replayed ? 200 : 201);
const refusal = (result: string) =>
  result === "conflict" ? err(409, "idempotency_conflict") : result === "in_flight" ? err(409, "wallet_payout_in_progress") : result === "empty" ? err(422, "wallet_empty")
    : result === "insufficient" ? err(422, "insufficient_wallet_balance") : result === "daily_limit" ? err(403, "daily_withdrawal_limit") : result === "not_found" ? err(404, "not_found")
      : result === "invalid" ? err(422, "invalid_request") : err(503, "wallet_payout_unavailable");

export type WalletMove = { status: "nothing" | "moved" | "being_processed" | "not_moved"; amount?: string; transaction?: any; result?: string };
/**
 * Empties a wallet into its owner's own new bank account. Everything left goes, in one payment under one reference;
 * an unclear answer stays "being processed" and is only looked up. The account is never touched when this fails.
 */
export async function moveOwnWallet(sb: any, partnerId: string, c: any, transfer: Transfer, key: string): Promise<WalletMove> {
  const master = masterAccount();
  if (!master || !c?.safehaven_account_number || c.pooled) return { status: "not_moved", result: "unavailable" };
  const r = await reservePayout(sb, partnerId, c.id, { key, amount: null, fee: 0n, hash: "own_bank_account", details: { destination: "own_bank_account" }, dayCap: null });
  if (r.result === "empty") return { status: "nothing" };
  if (r.result !== "reserved" && r.result !== "replayed") return { status: r.result === "in_flight" ? "being_processed" : "not_moved", result: r.result };
  const tx = r.result === "replayed" ? r.transaction : await payOut(sb, r.transaction, (reference, amount) => transfer(master, c.safehaven_account_number, amount, reference, "Your wallet balance"));
  return { status: tx.status === "successful" ? "moved" : tx.status === "failed" ? "not_moved" : "being_processed", amount: String(tx.amount), transaction: tx, result: r.result };
}

/** After verification only: move the remaining wallet balance into this same customer's own new bank account. */
export async function moveWalletToOwnAccount(req: Request, p: Partner, c: any, d: Deps) {
  if (!c.safehaven_account_number || c.pooled) return err(403, "verification_required_to_send");
  let raw: unknown;
  try { raw = await req.json(); } catch { return err(400, "invalid_json"); }
  const b = WalletWithdrawInput.safeParse(raw);
  if (!b.success) return err(422, "invalid_request");
  if (!masterAccount()) return err(503, "wallet_not_configured");
  const moved = await moveOwnWallet(supabaseAdmin, p.id, c, d.transfer, b.data.idempotency_key);
  if (moved.transaction) return payoutReply(moved.transaction, moved.result === "replayed");
  return moved.status === "nothing" ? err(422, "wallet_empty") : refusal(moved.result ?? "unavailable");
}

async function ownAccountsPaidFrom(sb: any, c: any) {
  const { data: made } = await sb.from("rails_collections").select("id").eq("customer_id", c.id).eq("wallet", true).order("created_at", { ascending: false }).limit(50);
  const ids = (made ?? []).map((r: any) => r.id);
  if (!ids.length) return [];
  const { data: receipts } = await sb.from("rails_collection_receipts").select("payer").in("collection_id", ids).limit(100);
  return paidInFrom(c, (receipts ?? []).map((r: any) => r.payer));
}

/** Whether this customer's wallet may pay out to a bank account, and the figures that decide how much. */
async function cashOutGate(sb: any, p: Partner, c: any) {
  if (c.pooled || fundingOf(c) !== "wallet") return { no: err(409, "has_bank_account") };
  const figures = await walletFigures(sb, c);
  if (!figures) return { no: err(503, "limit_check_unavailable") };
  if (blocksProduct(p, "own_bank_withdrawal")) return { no: err(403, "not_available") };
  const no = walletGate(figures.level, figures.rules, "own_bank_withdrawal");
  if (no) return { no: reply({ error: no.code, message: figures.level === 0 ? "Withdrawing opens once the customer's ID is checked or they open a bank account. Nothing was sent." : no.message, required_level: no.required_level }, 403) };
  if (!hasFullName(c)) return { no: reply({ error: "customer_name_required", message: "A wallet pays out only to its owner's own bank account, so the customer needs a first and a last name." }, 422) };
  return { figures };
}
/** The most a wallet may pay out to its owner's bank in a day: the verified wallet's own figure, otherwise what the wallet may hold. */
const dayOut = (f: { cap: bigint | null; wallet: { daily_own_bank_ngn: string | null } | null }): bigint | null =>
  f.wallet ? (f.wallet.daily_own_bank_ngn === null ? null : toUnits(f.wallet.daily_own_bank_ngn)) : f.cap;
const MISMATCH = "A wallet pays out only to a bank account in its owner's own name. The name on that account is not the customer's.";

/** Before paying out: the bank's name for an account, whether it is the owner's own, the fee, and their own accounts the wallet was loaded from. */
export async function checkOwnBank(req: Request, p: Partner, c: any, d: PayoutDeps) {
  let raw: unknown;
  try { raw = await req.json(); } catch { return err(400, "invalid_json"); }
  const b = WalletCashOutCheck.safeParse(raw);
  if (!b.success) return err(422, "invalid_request");
  const sb: any = supabaseAdmin, gate = await cashOutGate(sb, p, c);
  if (gate.no) return gate.no;
  const fee = b.data.amount ? computeFee(b.data.amount, ruleFor("wallet_withdrawal", p.fee_schedule)) : null;
  const base = { available: fromUnits(gate.figures.balance > 0n ? gate.figures.balance : 0n, 2), fee: fee === null ? null : fromUnits(fee, 2), paid_in_from: await ownAccountsPaidFrom(sb, c) };
  if (!b.data.bank_code || !b.data.account_number) return reply(base);
  const found = await d.resolve(b.data.bank_code, b.data.account_number);
  if (!found?.name) return reply({ error: "account_not_found", message: "That account could not be looked up. Nothing was sent." }, 422);
  const matches = ownBankAccount(c, found.name);
  return reply({ ...base, bank_code: b.data.bank_code, account_number: b.data.account_number, account_name: found.name, matches, ...(matches ? {} : { message: MISMATCH }) });
}

/**
 * A wallet pays out to a bank account in its owner's own name and nowhere else. The bank is asked whose account it
 * is on every request, the amount and fee are set aside before the bank is asked to pay, and the day's total out
 * never passes what the wallet may hold.
 */
export async function withdrawToOwnBank(req: Request, p: Partner, c: any, d: PayoutDeps) {
  let raw: unknown;
  try { raw = await req.json(); } catch { return err(400, "invalid_json"); }
  const parsed = WalletCashOutInput.safeParse(raw);
  if (!parsed.success) return err(422, "invalid_request");
  const b = parsed.data, amount = toUnits(b.amount), sb: any = supabaseAdmin;
  if (amount <= 0n) return err(422, "invalid_request");
  const hash = await sha256Hex(JSON.stringify({ bank: b.bank_code, account: b.account_number, amount: fromUnits(amount, 2) }));
  const { data: prev, error: pe } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
  if (pe) return err(503, "transfer_store_unavailable");
  if (prev) return prev.kind === "wallet_withdrawal" && prev.customer_id === c.id && prev.details?.request_hash === hash ? payoutReply(prev, true) : err(409, "idempotency_conflict");
  const gate = await cashOutGate(sb, p, c);
  if (gate.no) return gate.no;
  const master = masterAccount();
  if (!master) return err(503, "wallet_not_configured");
  const found = await d.resolve(b.bank_code, b.account_number);
  if (!found?.name) return reply({ error: "account_not_found", message: "That account could not be looked up. Nothing was sent." }, 422);
  if (!ownBankAccount(c, found.name)) return reply({ error: "destination_name_mismatch", message: MISMATCH }, 422);
  const fee = computeFee(b.amount, ruleFor("wallet_withdrawal", p.fee_schedule));
  const r = await reservePayout(sb, p.id, c.id, {
    key: b.idempotency_key, amount, fee, hash, dayCap: dayOut(gate.figures),
    details: { destination: "external_bank", bank_code: b.bank_code, account: maskAccount(b.account_number), account_name: found.name, narration: b.narration ?? "Wallet withdrawal" },
  });
  if (r.result === "replayed") return payoutReply(r.transaction, true);
  if (r.result !== "reserved") return refusal(r.result);
  const tx = await payOut(sb, r.transaction, (reference, sum) => d.send(master, found.session, b.bank_code, b.account_number, sum, reference, b.narration ?? "Wallet withdrawal"));
  try { await drainWalletEvents(2, p.id); } catch { /* the authenticated watchdog retries */ }
  return payoutReply(tx);
}

/**
 * The background pass: a payout set aside and never handed to the bank is closed as not sent, one the bank was asked
 * about is looked up (never sent again), and a customer who now has a bank account has what is left in their old
 * wallet moved into it.
 */
export async function settleWalletPayouts(sb: any, transfer: Transfer, limit = 10): Promise<{ unsent: number; looked: number; moved: number }> {
  const out = { unsent: 0, looked: 0, moved: 0 }, now = Date.now();
  const { data: open } = await sb.from("rails_transactions").select("*").eq("kind", "wallet_withdrawal").eq("status", "pending").order("updated_at").limit(limit);
  for (const tx of open ?? []) {
    const step = payoutStep(tx, now);
    if (step === "unsent") {
      const { data } = await sb.from("rails_transactions").update({ status: "failed", fee: 0, platform_share: 0, details: { ...tx.details, payout: "unsent" }, updated_at: new Date().toISOString() })
        .eq("id", tx.id).eq("status", "pending").eq("details->>payout", "queued").select("id").maybeSingle();
      if (data) out.unsent += 1;
    } else if (step === "look_up") {
      out.looked += 1;
      let status: "pending" | "successful" | "failed" = "pending";
      try {
        const r = await safeHaven("POST", "/transfers/status", { paymentReference: tx.provider_ref });
        // A not-found answer is not proof that an unanswered payment did not happen.
        if (r.ok && Number(r.data?.statusCode ?? 200) === 200 && r.data?.data) status = bankTransferStatus(r.data.data);
      } catch { /* looked at again on a later pass */ }
      if (status !== "pending") await closePayout(sb, tx.id, status);
      else await sb.from("rails_transactions").update({ updated_at: new Date().toISOString() }).eq("id", tx.id).eq("status", "pending");
    }
  }
  const { data: due } = await sb.rpc("rails_wallets_to_sweep", { p_limit: limit });
  const ids = (Array.isArray(due) ? due : []).map((r: any) => r?.customer_id).filter((v: unknown) => typeof v === "string");
  if (ids.length) {
    const { data: customers } = await sb.from("rails_customers").select("*").in("id", ids);
    for (const c of customers ?? []) {
      try { if ((await moveOwnWallet(sb, c.partner_id, c, transfer, `wallet-sweep-${crypto.randomUUID()}`)).status === "moved") out.moved += 1; } catch { /* tried again on a later pass */ }
    }
  }
  return out;
}

/** Stable delivery IDs, the existing timestamped Rails signature, and durable exponential backoff. */
export async function drainWalletEvents(limit = 20, partnerId?: string) {
  const sb: any = supabaseAdmin, now = new Date().toISOString();
  let q = sb.from("rails_wallet_events").select("*").is("delivered_at", null).lte("next_attempt_at", now).order("next_attempt_at").limit(limit);
  if (partnerId) q = q.eq("partner_id", partnerId);
  const { data: rows, error } = await q;
  if (error) throw new Error("wallet_event_store_unavailable");
  for (const r of rows ?? []) {
    const { data: claim, error: claimError } = await sb.from("rails_wallet_events").update({ next_attempt_at: new Date(Date.now() + 60000).toISOString() }).eq("id", r.id).eq("next_attempt_at", r.next_attempt_at).is("delivered_at", null).select("id").maybeSingle();
    if (claimError || !claim) continue;
    const { data: partner } = await sb.from("rails_partners").select("webhook_url,webhook_secret").eq("id", r.partner_id).maybeSingle();
    let delivered = false;
    if (partner?.webhook_url && partner.webhook_secret) {
      const line = r.payload.data;
      // A deposit keeps its own name and fields, a Connect alert its own; every other payment uses the one settlement projection.
      const type = String(r.payload?.type ?? "");
      const event = type.startsWith("connect.") ? connectEvent(r.payload) : type.startsWith("deposit.") ? depositEvent(line, r.status) : transactionEvent(line, r.status, line.updated_at, line);
      if (!event) { await sb.from("rails_wallet_events").update({ delivered_at: now, attempts: r.attempts + 1 }).eq("id", r.id); continue; }
      const body = JSON.stringify({ id: r.id, ...event }), t = String(Math.floor(Date.now() / 1000));
      try { delivered = (await fetch(partner.webhook_url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(3000), headers: { "Content-Type": "application/json", "X-Rails-Delivery": r.id, "X-Rails-Signature": `t=${t},s=${await hmacHex(partner.webhook_secret, `${t}.${body}`)}` }, body })).ok; } catch { /* retain it */ }
    }
    const { error: saveError } = await sb.from("rails_wallet_events").update({ attempts: r.attempts + 1, next_attempt_at: new Date(Date.now() + Math.min(86400000, 60000 * 2 ** Math.min(r.attempts, 10))).toISOString(), ...(delivered ? { delivered_at: now } : {}) }).eq("id", r.id);
    if (saveError) throw new Error("wallet_event_store_unavailable");
  }
  return rows?.length ?? 0;
}