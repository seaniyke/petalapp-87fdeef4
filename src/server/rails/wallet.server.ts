/** Partner-scoped customer wallets and durable in-app transfer reservations. */
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fromUnits, markupOf, toUnits, type FeeSchedule } from "./economics";
import { fundingOf, publicRecipient, publicWalletBalance, recipientQuery, transferRoute, walletGate, walletTerms, WalletResolveInput, WalletTransferInput, WalletWithdrawInput } from "./wallet";
import { levelState, storedRules } from "./levels.server";
import { hmacHex, sha256Hex } from "./providers.server";
import { lagosDayStart } from "./levels";
import { transactionEvent, depositEvent } from "./transaction-event";
import { connectEvent } from "./connect";

type Partner = { id: string; fee_schedule: FeeSchedule };
type Deps = {
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
  forward: (id: string, event: unknown) => Promise<boolean>;
};
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const err = (status: number, error: string) => reply({ error }, status);

export async function walletFigures(sb: any, c: any) {
  const rules = await storedRules(sb), state = await levelState(sb, c.id, c);
  if (!rules || !state || state.level === null) return null;
  const { data: balance, error: e1 } = await sb.rpc("rails_wallet_balance", { p_customer: c.id });
  const { data: committed, error: e2 } = await sb.rpc("rails_wallet_committed", { p_customer: c.id });
  if (e1 || e2 || balance === null || committed === null) return null;
  const terms = walletTerms(state.level, rules);
  // No partner setting may enlarge an unverified customer's wallet beyond the owner's hard limit.
  const hardCap = toUnits("100000");
  const cap = state.level === 0 ? (terms.cap === null || terms.cap > hardCap ? hardCap : terms.cap) : terms.cap;
  return { balance: toUnits(String(balance)), committed: toUnits(String(committed)), cap, rules, level: state.level };
}

export async function readWallet(c: any) {
  const figures = await walletFigures(supabaseAdmin, c);
  return figures ? reply({ customer_id: c.id, balance: publicWalletBalance(figures.balance, figures.cap, figures.committed) }) : err(503, "wallet_balance_unavailable");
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
  const rules = await storedRules(sb), state = await levelState(sb, from.id, from);
  if (!rules || !state || state.level === null) return err(503, "limit_check_unavailable");
  if (state.level === 0) return err(403, "verification_required_to_send");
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

/** After verification only: move the remaining wallet balance into this same customer's own new bank account. */
export async function moveWalletToOwnAccount(req: Request, p: Partner, c: any, d: Deps) {
  if (!c.safehaven_account_number || c.pooled) return err(403, "verification_required_to_send");
  let raw: unknown;
  try { raw = await req.json(); } catch { return err(400, "invalid_json"); }
  const b = WalletWithdrawInput.safeParse(raw);
  if (!b.success) return err(422, "invalid_request");
  const sb: any = supabaseAdmin;
  const { data: prev, error: pe } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("idempotency_key", b.data.idempotency_key).maybeSingle();
  if (pe) return err(503, "transfer_store_unavailable");
  if (prev) return prev.kind === "wallet_withdrawal" && prev.customer_id === c.id ? reply({ transaction: prev, replayed: true }, prev.status === "pending" ? 202 : 200) : err(409, "idempotency_conflict");
  const master = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "";
  if (!/^\d{10}$/.test(master)) return err(503, "wallet_not_configured");
  const { data: left, error } = await sb.rpc("rails_wallet_balance", { p_customer: c.id });
  if (error || left === null) return err(503, "wallet_balance_unavailable");
  const amount = toUnits(String(left));
  if (amount <= 0n) return err(422, "wallet_empty");
  const reference = `wallet-bank-${crypto.randomUUID()}`;
  const { data: tx, error: reserveError } = await sb.from("rails_transactions").insert({ partner_id: p.id, customer_id: c.id, kind: "wallet_withdrawal", provider: "safehaven", idempotency_key: b.data.idempotency_key, provider_ref: reference, currency: "ngn", amount: fromUnits(amount, 2), fee: 0, partner_share: 0, platform_share: 0, status: "pending", details: { funding: "wallet", destination: "own_bank_account", provider_reference: reference } }).select("*").single();
  if (reserveError || !tx) return err(409, "wallet_transfer_not_reserved");
  let outcome: "confirmed" | "failed" | "uncertain";
  try { outcome = await d.transfer(master, c.safehaven_account_number, amount, reference, "Your wallet balance"); } catch { outcome = "uncertain"; }
  if (outcome === "uncertain") return reply({ transaction: tx, reconciliation_required: true }, 202);
  const { data: saved, error: saveError } = await sb.from("rails_transactions").update({ status: outcome === "confirmed" ? "successful" : "failed", updated_at: new Date().toISOString() }).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
  return saveError || !saved ? reply({ transaction: tx, reconciliation_required: true }, 202) : reply({ transaction: saved }, outcome === "confirmed" ? 201 : 422);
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