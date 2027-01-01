/**
 * USD cards (Maplerad company cards). Every load is paid in naira from the
 * customer's bank account at Maplerad's live rate plus the platform margin
 * (the owner-set rate is the fallback): Rails debits the naira first,
 * then asks Maplerad, and gives the naira back only when Maplerad certainly
 * refused. An uncertain answer leaves the movement pending for reconciliation.
 */
import type { z } from "zod";
import { publicCard, readsBalance, withBalance } from "./cards";
import { usdSpreadBps, computeFee, fromUnits, markupOf, ruleFor, toUnits, usdCustomerRate, usdToNgn, type FeeSchedule, type Operation } from "./economics";
import { isPooled, pooledBalanceUnits } from "./pooled";
import { fundingOf, onLedger, walletMark } from "./wallet";
import { walletRefusal } from "./levels.server";
import { platformSchedule } from "./pricing.server";
import { maplerad, mapleradConfigured } from "./providers.server";
import {
  UsdCardInput, UsdCardStatusInput, UsdTopupInput, ZERO_BALANCE, autoFrozen, cardBalanceCents, cardStatus, creationReference, definiteRefusal,
  freezeAction, fromCents, fxBaseRate, mapleradCardPayload, mapleradEvent, secureCard, toCents, usdCardTransaction, verifySvix,
} from "./usd-cards";
import { usdAccountEvent } from "./usd-accounts";

type Partner = { id: string; fee_schedule: FeeSchedule };
export type LedgerRow = { kind: Operation; provider: string; customer_id: string | null; currency: string; amount: string; fee: bigint; /** The partner's own price inside `fee`, in the row's currency. */ markup?: bigint; idempotency_key?: string | undefined; provider_ref?: string | null; status: string; details: unknown };

/** Router helpers, passed in so this module never imports the router. */
export type UsdCardDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: z.ZodType<T>) => Promise<T | Response>;
  db: () => Promise<any>;
  record: (p: any, row: LedgerRow) => Promise<any>;
  replay: (p: any, key: string | undefined) => Promise<any>;
  hasFunds: (c: { id?: string; safehaven_account_id: string | null; savings_locked?: unknown }, need: bigint) => Promise<boolean>;
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
  /** Looks up a Nigerian bank account: its holder's name and the reference a payment to it must carry. Null when it cannot be found. */
  resolveBank: (bankCode: string, account: string) => Promise<{ name: string | null; session: string } | null>;
  /** One payment from a platform account to a looked-up account at any Nigerian bank, with the same three-way answer as `transfer`. */
  sendBank: (from: string, session: string, bankCode: string, account: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
  /** Nigerian banks a payout can go to; null when the list cannot be read. */
  banks: () => Promise<{ code: string; name: string }[] | null>;
  forward: (partnerId: string, event: unknown) => Promise<boolean>;
  claimEvent: (provider: string, eventId: string, eventType: string, payload: unknown) => Promise<Response | null>;
};

export const USD_RATE_KEY = "rails_usd_ngn_rate";

/** Fallback naira per dollar, set by the owner; used only when Maplerad gives no live rate. Null until it is set. */
export async function usdRate(sb: any): Promise<string | null> {
  const { data } = await sb.from("system_settings").select("value").eq("key", USD_RATE_KEY).maybeSingle();
  const rate = data?.value?.rate;
  return typeof rate === "string" && /^\d+(\.\d+)?$/.test(rate) && toUnits(rate) > 0n ? rate : null;
}

/** The platform's own naira account that receives USD card payments. */
export const settlementAccount = () => process.env["USD_CARD_SETTLEMENT_ACCOUNT"] || process.env["SAFEHAVEN_REVENUE_ACCOUNT"] || null;

export type UsdFx = { /** Provider (or fallback) naira per dollar. */ base: string; /** What the customer gets: base ± the margin. */ rate: string; source: "live" | "fallback"; /** The margin applied, from the platform fee rules. */ spread_bps: number };
type FxSide = "buy" | "sell";
const FX_TTL_MS = 5 * 60_000;
const fxCache = new Map<FxSide, { base: string; at: number }>();
export const resetUsdFxCache = () => fxCache.clear();

/**
 * The rate for a load ("buy": naira → dollars) or a withdrawal ("sell": dollars → naira): Maplerad's live quote,
 * kept for five minutes, else the owner-set fallback; the margin is applied on top. Null when neither exists.
 */
export async function usdFx(sb: any, side: FxSide): Promise<UsdFx | null> {
  const hit = fxCache.get(side);
  let base = hit && Date.now() - hit.at < FX_TTL_MS ? hit.base : null;
  let source: UsdFx["source"] = "live";
  if (!base && mapleradConfigured()) {
    // Quote amounts are in the smallest unit of the source currency: ₦1,000,000 or $1,000.
    const r = await maplerad("POST", "/fx/quote", side === "buy" ? { source_currency: "NGN", target_currency: "USD", amount: 100_000_000 } : { source_currency: "USD", target_currency: "NGN", amount: 100_000 });
    base = r.ok && r.data?.status !== false ? fxBaseRate(r.data?.data) : null;
    if (base) fxCache.set(side, { base, at: Date.now() });
  }
  // Maplerad may quote only one direction (dollar → naira is switched off on some accounts): the other
  // direction's live rate is the same market rate, and is preferred over the hand-set fallback.
  if (!base && side === "sell") { const buy = await usdFx(sb, "buy"); if (buy?.source === "live") base = buy.base; }
  if (!base) { base = await usdRate(sb); source = "fallback"; }
  if (!base) return null;
  const spread_bps = usdSpreadBps(side, await platformSchedule(sb));
  return { base, rate: usdCustomerRate(base, side, spread_bps), source, spread_bps };
}

/**
 * A load priced at the customer rate. `revenue` is the dollar fees plus the exchange margin (what the customer
 * pays above the provider-rate cost of the dollars); `principal` is that cost. principal + revenue = total.
 */
function price(amountUsd: string, schedule: FeeSchedule, fx: UsdFx, newCard: boolean) {
  const usd = toUnits(amountUsd);
  const issue = ruleFor("usd_card_issuance", schedule), load = ruleFor("usd_card_topup", schedule);
  const usdFee = (newCard ? computeFee("0", issue) : 0n) + computeFee(amountUsd, load);
  const ngn = usdToNgn(usd, fx.rate), ngnFee = usdToNgn(usdFee, fx.rate), total = ngn + ngnFee;
  const cost = usdToNgn(usd, fx.base), principal = cost < total ? cost : total, revenue = total - principal;
  // The partner's own price on the card and the load, in naira at the same rate; the exchange margin is never part of it.
  const own = usdToNgn((newCard ? markupOf("0", issue) : 0n) + markupOf(amountUsd, load), fx.rate, "down");
  return { usd, usdFee, ngn, ngnFee, total, principal, revenue, markup: own < ngnFee ? own : ngnFee };
}

const quoteBody = (q: ReturnType<typeof price>, fx: UsdFx) => ({
  rate: fx.rate, usd: { amount: fromUnits(q.usd, 2), fee: fromUnits(q.usdFee, 2) },
  ngn: { amount: fromUnits(q.ngn, 2), fee: fromUnits(q.ngnFee, 2), total: fromUnits(q.total, 2) },
});
/** Saved on the ledger row: the customer's quote plus where the rate came from and the exchange margin earned. */
const ledgerDetails = (q: ReturnType<typeof price>, fx: UsdFx) => ({ ...quoteBody(q, fx), fx: { source: fx.source, spread_bps: fx.spread_bps, margin: fromUnits(q.revenue - q.ngnFee, 2) } });

/** GET /cards/usd/quote?amount=25.00&new_card=true — what a load costs the customer in naira right now. */
export async function usdQuote(req: Request, p: Partner, d: UsdCardDeps): Promise<Response> {
  const u = new URL(req.url);
  const amount = u.searchParams.get("amount") ?? "";
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || toUnits(amount) <= 0n) return d.err(422, "invalid_amount", "amount in dollars, e.g. 25.00");
  const sb = await d.db();
  const fx = await usdFx(sb, "buy");
  if (!fx) return d.err(503, "usd_rate_not_set");
  return d.json({ ...quoteBody(price(amount, p.fee_schedule, fx, u.searchParams.get("new_card") === "true"), fx), withdrawals_supported: false, withdrawal_rate: null });
}

export async function closeTx(sb: any, tx: any, status: string, extra: Record<string, unknown>, providerRef?: string | null) {
  const details: Record<string, unknown> = { ...(tx.details ?? {}), ...extra };
  // A partner's own price counts as its earnings only once the row succeeded with the money in hand.
  if (status === "successful" && Number(tx.partner_share ?? 0) > 0 && details["fee_collection"] === undefined) details["fee_collection"] = "collected";
  const patch: Record<string, unknown> = { status, details, updated_at: new Date().toISOString() };
  if (providerRef) patch["provider_ref"] = providerRef;
  if (status === "failed") { patch["fee"] = 0; patch["partner_share"] = 0; patch["platform_share"] = 0; }
  const { data } = await sb.from("rails_transactions").update(patch).eq("id", tx.id).select("*").maybeSingle();
  // A row that has just gone through: the customer is told once (only the kinds customers are told about).
  if (data && status === "successful" && tx.status !== "successful") await (await import("./customer-alert.server")).emailCustomerAlert(sb, data);
  return data ?? { ...tx, ...patch };
}

/** Sends naira back to the customer; "owed" unless the bank confirms it. Never repeated automatically. */
async function refundNgn(d: UsdCardDeps, account: string, amount: bigint, ref: string): Promise<"refunded" | "owed"> {
  const from = settlementAccount();
  return from && (await d.transfer(from, account, amount, ref, "USD card refund")) === "confirmed" ? "refunded" : "owed";
}

type Payer = { id: string; pooled?: unknown; account_type?: unknown; safehaven_account_id?: string | null; safehaven_account_number?: string | null };

/** Naira a pooled customer may still spend (database `rails_pooled_balance`); null when it cannot be read. */
export async function pooledBalance(sb: any, customerId: string): Promise<bigint | null> {
  const { data, error } = await sb.rpc("rails_pooled_balance", { p_customer: customerId });
  return error ? null : pooledBalanceUnits(data);
}

/** Whether the customer can pay `need`: the ledger balance for a pooled customer, the bank balance otherwise. */
async function canPay(sb: any, d: UsdCardDeps, c: Payer, need: bigint): Promise<boolean> {
  if (fundingOf(c) === "wallet") {
    const { data, error } = await sb.rpc("rails_wallet_balance", { p_customer: c.id });
    return !error && data !== null && toUnits(String(data)) >= need;
  }
  if (!onLedger(c)) return d.hasFunds({ id: c.id, safehaven_account_id: c.safehaven_account_id ?? null }, need);
  const left = await pooledBalance(sb, c.id);
  return left !== null && left >= need;
}

/**
 * Takes the naira for a load, AFTER its pending ledger row exists. A pooled customer's money is already in the
 * platform account, so nothing is transferred: the pending row is the hold, and it stands only while the balance
 * with it counted is not negative (two loads racing each other both see the other and both stop).
 */
async function collect(sb: any, d: UsdCardDeps, c: Payer, settlement: string, amount: bigint, ref: string, narration: string): Promise<"confirmed" | "failed" | "uncertain"> {
  if (fundingOf(c) === "wallet") {
    const { data, error } = await sb.rpc("rails_wallet_balance", { p_customer: c.id });
    return error || data === null ? "uncertain" : toUnits(String(data)) >= 0n ? "confirmed" : "failed";
  }
  if (!onLedger(c)) return c.safehaven_account_number ? d.transfer(c.safehaven_account_number, settlement, amount, ref, narration) : "failed";
  const left = await pooledBalance(sb, c.id);
  return left !== null && left >= 0n ? "confirmed" : "failed";
}

/** Closes a movement as failed with the refund recorded as owed BEFORE the refund is tried, so a crash or bank failure never loses it. */
async function failAndRefund(sb: any, d: UsdCardDeps, tx: any, c: Payer | null | undefined, amount: bigint, ref: string, extra: Record<string, unknown> = {}) {
  // Pooled: the money never left the platform account, so closing the row as failed gives it back to the balance.
  // It counts as returned only once the saved row is confirmed failed; otherwise the hold still stands and it is owed.
  if (isPooled(c) || tx.details?.funding === "wallet") {
    const details = { ...(tx.details ?? {}), ...extra, refund: "refunded", refund_to: "balance", refund_amount: fromUnits(amount, 2) };
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await sb.from("rails_transactions").update({ status: "failed", fee: 0, partner_share: 0, platform_share: 0, details, updated_at: new Date().toISOString() }).eq("id", tx.id).select("*").maybeSingle();
      if (!error && data?.status === "failed") return { refund: "refunded" as const, tx: data };
    }
    return { refund: "owed" as const, tx };
  }
  const account = c?.safehaven_account_number;
  const owed = await closeTx(sb, tx, "failed", { ...extra, refund: "owed", refund_amount: fromUnits(amount, 2) });
  const refund = account ? await refundNgn(d, account, amount, ref) : "owed";
  return { refund, tx: refund === "refunded" ? await closeTx(sb, owed, "failed", { refund }) : owed };
}

/** Reserves the idempotency key as a pending ledger row; a second request with the same key gets the first one back. */
export async function openTx(d: UsdCardDeps, p: Partner, row: LedgerRow): Promise<{ tx: any } | { replayed: any }> {
  try { return { tx: await d.record(p, row) }; } catch (e) {
    const prev = await d.replay(p, row.idempotency_key);
    if (prev) return { replayed: prev };
    throw e;
  }
}

/** POST /customers/:id/cards with currency "USD". The card is confirmed by Maplerad's alert moments later. */
export async function issueUsdCard(req: Request, p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  const b = await d.body(req, UsdCardInput);
  if (b instanceof Response) return b;
  const sb = await d.db();
  const { data: prev } = await sb.from("rails_cards").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
  if (prev) return d.json({ ...(await cardNow(prev)), replayed: true });
  if (!mapleradConfigured()) return d.err(503, "usd_cards_not_configured");
  const settlement = settlementAccount();
  if (!settlement) return d.err(503, "usd_cards_not_configured", "The account that receives USD card payments is not set.");
  if (!onLedger(c) && !c.safehaven_account_number) return d.err(409, "customer_has_no_bank_account");
  if (toUnits(b.amount) <= 0n) return d.err(400, "invalid_amount");
  const rate = await usdFx(sb, "buy");
  if (!rate) return d.err(503, "usd_rate_not_set");
  const q = price(b.amount, p.fee_schedule, rate, true);
  if (!(await canPay(sb, d, c, q.total))) return d.err(402, "insufficient_funds", `Needs ₦${fromUnits(q.total, 2)} including the ₦${fromUnits(q.ngnFee, 2)} fee.`);

  const { data: card, error } = await sb.from("rails_cards").insert({
    partner_id: p.id, customer_id: c.id, idempotency_key: b.idempotency_key, provider: "maplerad",
    sudo_card_id: `maplerad:${crypto.randomUUID()}`, currency: "USD", type: "virtual", brand: b.brand ?? "VISA", card_name: b.name.toUpperCase(), status: "pending",
  }).select("*").single();
  if (error?.code === "23505") {
    const { data: again } = await sb.from("rails_cards").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
    return again ? d.json({ ...(await cardNow(again)), replayed: true }) : d.err(409, "duplicate_request");
  }
  if (error || !card) return d.err(500, "card_store_failed");
  const setCard = async (patch: Record<string, unknown>) => (await sb.from("rails_cards").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", card.id).select("*").maybeSingle()).data ?? { ...card, ...patch };

  let tx: any;
  try { tx = await d.record(p, {
    kind: "usd_card_issuance", provider: "maplerad", customer_id: c.id, currency: "ngn", amount: fromUnits(q.principal, 2), fee: q.revenue, markup: q.markup,
    idempotency_key: `card-${b.idempotency_key}`, status: "pending", details: { ...walletMark(c), card_id: card.id, ...ledgerDetails(q, rate) },
  }); } catch {
    await setCard({ status: "failed" });
    return d.err(402, "card_payment_reservation_failed");
  }
  const debit = await collect(sb, d, c, settlement, q.total, `${b.idempotency_key}-load`, "USD card");
  if (debit === "failed") {
    await closeTx(sb, tx, "failed", { debit: "failed" });
    await setCard({ status: "failed" });
    if (onLedger(c)) return d.err(402, "insufficient_funds", `Needs ₦${fromUnits(q.total, 2)} including the ₦${fromUnits(q.ngnFee, 2)} fee. Use a new idempotency_key to try again.`);
    return d.err(502, "card_debit_failed", "The customer's account could not be debited, so no card was requested. Use a new idempotency_key to try again.");
  }
  if (debit === "uncertain") {
    // The bank has not confirmed the payment, so the card is not requested yet.
    await closeTx(sb, tx, "pending", { debit: "unconfirmed", reconcile: true });
    return d.json({ card: withBalance(publicCard(card), null), balance: null, ...quoteBody(q, rate), note: "The bank has not confirmed the payment yet; the request is being reconciled." }, 202);
  }
  const r = await maplerad("POST", "/issuing/business", mapleradCardPayload(b));
  const reference = creationReference(r.data);
  if (r.ok && r.data?.status !== false && reference) {
    const row = await setCard({ provider_reference: reference });
    const open = await closeTx(sb, tx, "pending", { debit: "collected" }, reference);
    // The provider's answer may have arrived before this reference was saved.
    const early = await takeEarlyOutcome(sb, reference);
    if (early) {
      let event;
      try { event = await applyCreation(sb, d, row, open, early.outcome); } catch { return d.json({ card: withBalance(publicCard(row), null), balance: null, reconciliation_required: true }, 202); }
      if (!event || (await d.forward(p.id, event))) await settleEarlyOutcome(sb, early.eventId);
      const { data: now } = await sb.from("rails_cards").select("*").eq("id", card.id).maybeSingle();
      return d.json({ card: withBalance(publicCard(now ?? row), null), balance: null, ...quoteBody(q, rate) }, 202);
    }
    return d.json({ card: withBalance(publicCard(row), null), balance: null, ...quoteBody(q, rate), note: "The card is being created; a card.created or card.failed alert follows." }, 202);
  }
  if (definiteRefusal(r)) {
    await setCard({ status: "failed" });
    const { refund } = await failAndRefund(sb, d, tx, c, q.total, `${b.idempotency_key}-refund`, { debit: "collected" });
    return d.json({ error: "card_failed", message: "The card provider refused the card.", refund }, r.status === 503 ? 503 : 422);
  }
  // No clear answer: the card may exist. Nothing is refunded or re-sent automatically.
  await closeTx(sb, tx, "pending", { debit: "collected", reconcile: true });
  return d.json({ card: withBalance(publicCard(card), null), balance: null, ...quoteBody(q, rate), note: "The card provider did not confirm yet; the request is being reconciled." }, 202);
}

/**
 * Applies `freezeAction` at Maplerad and on the saved card. `live` is the card as Maplerad just returned it; without
 * it the card is read first. Returns the changed card and the partner alert, or null when nothing changed.
 */
async function syncFreeze(sb: any, card: any, live?: any): Promise<{ card: any; event: { type: string; data: Record<string, unknown> } } | null> {
  if (typeof card.provider_card_id !== "string" || !card.provider_card_id) return null;
  const id = encodeURIComponent(card.provider_card_id);
  let data = live;
  if (data === undefined) { const r = await maplerad("GET", `/issuing/${id}`); data = r.ok ? r.data?.data : null; }
  const action = freezeAction(card, cardBalanceCents(data));
  if (!action) return null;
  const r = await maplerad("PATCH", `/issuing/${id}/${action}`);
  if (!r.ok || r.data?.status === false) return null;
  const patch = action === "freeze" ? { status: "inactive", frozen_reason: ZERO_BALANCE } : { status: "active", frozen_reason: null };
  const { data: row } = await sb.from("rails_cards").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", card.id).select("*").maybeSingle();
  return { card: row ?? { ...card, ...patch }, event: { type: "card.updated", data: { card_id: card.id, customer_id: card.customer_id, status: patch.status, reason: action === "freeze" ? ZERO_BALANCE : "balance_restored" } } };
}

/** /cards/:id… for a Maplerad card. */
/** A dollar card's balance as the provider holds it now, in dollars; null when it cannot be read. Only reads: nothing is frozen or changed. */
export async function usdCardBalance(card: any): Promise<string | null> {
  const id = typeof card?.provider_card_id === "string" && card.provider_card_id ? encodeURIComponent(card.provider_card_id) : null;
  if (!id) return null;
  const r = await maplerad("GET", `/issuing/${id}`);
  const cents = r.ok ? cardBalanceCents(r.data?.data) : null;
  return cents === null ? null : fromCents(cents);
}

/** A dollar card as every answer returns it: the card with what it holds now, inside the card and beside it. */
async function cardNow(row: any): Promise<{ card: ReturnType<typeof publicCard> & { balance: string | null }; balance: string | null }> {
  const balance = readsBalance(row) ? await usdCardBalance(row).catch(() => null) : null;
  return { card: withBalance(publicCard(row), balance), balance };
}

export async function usdCardRoute(req: Request, m: string, seg: string[], p: Partner, card: any, d: UsdCardDeps): Promise<Response> {
  const at = (...parts: string[]) => seg.length === parts.length && parts.every((x, i) => x === "*" || x === seg[i]);
  // Ownership is verified by the router before dispatch. Refuse without parsing, recording or moving funds.
  if (m === "POST" && at("cards", "*", "withdraw")) return d.err(400, "withdrawals_not_supported", "USD agent cards are spend-only. Keep remaining funds for future purchases.");
  const sb = await d.db();
  const liveId = typeof card.provider_card_id === "string" && card.provider_card_id ? encodeURIComponent(card.provider_card_id) : null;
  const setCard = async (patch: Record<string, unknown>) => (await sb.from("rails_cards").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", card.id).select("*").maybeSingle()).data ?? { ...card, ...patch };
  const setStatus = (status: string) => setCard({ status });

  if (m === "GET" && at("cards", "*")) {
    if (!liveId) return d.json({ card: withBalance(publicCard(card), null), live: false, balance: null });
    const r = await maplerad("GET", `/issuing/${liveId}`);
    if (!r.ok || !r.data?.data) return d.json({ card: withBalance(publicCard(card), null), live: false, balance: null });
    const status = card.status === "terminated" ? "terminated" : cardStatus(r.data.data.status) ?? card.status;
    const row = status !== card.status ? await setStatus(status) : card;
    // An empty active card is frozen here too, in case the purchase alert that emptied it never arrived.
    const synced = await syncFreeze(sb, row, r.data.data);
    // A balance the provider did not give is "not known", never zero.
    const cents = cardBalanceCents(r.data.data), balance = cents === null ? null : fromCents(cents);
    return d.json({ card: withBalance(publicCard(synced?.card ?? row), balance), balance });
  }

  // Full number, expiry and security code, for the card's own partner. Each read is logged; the details are never stored.
  if (m === "GET" && at("cards", "*", "secure")) {
    if (!liveId || card.status !== "active") return d.err(409, "card_not_active");
    const { error } = await sb.from("rails_card_access_log").insert({ card_id: card.id, partner_id: p.id });
    if (error) return d.err(503, "access_log_unavailable");
    const r = await maplerad("GET", `/issuing/${liveId}`);
    const details = r.ok ? secureCard(r.data?.data, card.id) : null;
    if (!details?.number || !details.cvv) return d.err(502, "card_details_unavailable");
    return d.json(details);
  }

  if (m === "GET" && at("cards", "*", "transactions")) {
    if (!liveId) return d.json({ data: [], pagination: { page: 0, limit: 25, total: 0, pages: 0 } });
    const u = new URL(req.url);
    const page = Math.max(0, Number(u.searchParams.get("page") ?? 0) || 0);
    const limit = Math.min(100, Math.max(1, Number(u.searchParams.get("limit") ?? 25) || 25));
    const qs = new URLSearchParams({ page: String(page + 1), page_size: String(limit) });
    for (const k of ["from", "to"]) { const v = u.searchParams.get(k); if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) qs.set(k === "from" ? "start_date" : "end_date", v); }
    const r = await maplerad("GET", `/issuing/${liveId}/transactions?${qs}`);
    if (!r.ok || !Array.isArray(r.data?.data)) return d.err(502, "card_transactions_unavailable");
    const total = Number(r.data?.meta?.total ?? r.data.data.length) || 0;
    return d.json({ data: r.data.data.map((o: unknown) => usdCardTransaction(o, card)), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  }

  if (m === "PATCH" && at("cards", "*")) {
    const b = await d.body(req, UsdCardStatusInput);
    if (b instanceof Response) return b;
    if (!liveId || card.status === "terminated" || card.status === "failed") return d.err(409, "card_not_active");
    if (b.status === "terminated") {
      // Closing is final; remaining funds must be spent, not withdrawn.
      const live = await maplerad("GET", `/issuing/${liveId}`);
      if (!live.ok || !live.data?.data) return d.err(502, "card_unavailable");
      if (Number(live.data.data.balance ?? 0) > 0) return d.err(409, "card_has_balance", "Use the remaining balance for purchases before closing the card, or freeze it for later use.");
    }
    // Pausing a card Rails froze for being empty makes the freeze the partner's own: a load no longer releases it.
    if (b.status === "inactive" && autoFrozen(card)) return d.json(await cardNow(await setCard({ frozen_reason: null })));
    if (b.status === "active" && card.status !== "active") {
      const live = await maplerad("GET", `/issuing/${liveId}`);
      if (!live.ok || !live.data?.data) return d.err(502, "card_unavailable");
      const balance = cardBalanceCents(live.data.data);
      // Refused without touching the card: a partner's own freeze stays the partner's.
      if (balance !== null && balance <= 0) {
        return d.err(409, "card_needs_funding", autoFrozen(card) ? "The card is empty. Load it to reactivate it." : "The card is empty. Activate it after it has money, or leave it frozen.");
      }
    }
    const r = b.status === "terminated" ? await maplerad("PUT", `/issuing/${liveId}/terminate`) : await maplerad("PATCH", `/issuing/${liveId}/${b.status === "active" ? "unfreeze" : "freeze"}`);
    if (!r.ok || r.data?.status === false) return d.err(422, "card_update_failed");
    return d.json(await cardNow(await setCard({ status: b.status, frozen_reason: null })));
  }

  const customer = async () => (await sb.from("rails_customers").select("*").eq("id", card.customer_id).maybeSingle()).data as any | null;

  if (m === "POST" && at("cards", "*", "topup")) {
    const b = await d.body(req, UsdTopupInput);
    if (b instanceof Response) return b;
    const prev = await d.replay(p, b.idempotency_key); if (prev) return d.json({ transaction: prev, replayed: true });
    // A card Rails froze for being empty is loadable: the load reactivates it. A card the partner froze is not.
    const wake = autoFrozen(card);
    if (!liveId || (card.status !== "active" && !wake)) return d.err(409, "card_not_active");
    const c = await customer();
    if (!c || (!onLedger(c) && !c.safehaven_account_number)) return d.err(409, "customer_has_no_bank_account");
    { const no = await walletRefusal(sb, c, "usd_card", d); if (no) return no; }
    const settlement = settlementAccount();
    if (!settlement) return d.err(503, "usd_cards_not_configured", "The account that receives USD card payments is not set.");
    if (toUnits(b.amount) <= 0n) return d.err(400, "invalid_amount");
    const rate = await usdFx(sb, "buy");
    if (!rate) return d.err(503, "usd_rate_not_set");
    const q = price(b.amount, p.fee_schedule, rate, false);
    if (!(await canPay(sb, d, c, q.total))) return d.err(402, "insufficient_funds", `Needs ₦${fromUnits(q.total, 2)} including the ₦${fromUnits(q.ngnFee, 2)} fee.`);
    const opened = await openTx(d, p, { kind: "usd_card_topup", provider: "maplerad", customer_id: c.id, currency: "ngn", amount: fromUnits(q.principal, 2), fee: q.revenue, markup: q.markup, idempotency_key: b.idempotency_key, status: "pending", details: { ...walletMark(c), card_id: card.id, ...ledgerDetails(q, rate) } });
    if ("replayed" in opened) return d.json({ transaction: opened.replayed, replayed: true });
    const debit = await collect(sb, d, c, settlement, q.total, `${b.idempotency_key}-load`, "USD card top-up");
    if (debit === "failed") {
      await closeTx(sb, opened.tx, "failed", { debit: "failed" });
      if (onLedger(c)) return d.err(402, "insufficient_funds", `Needs ₦${fromUnits(q.total, 2)} including the ₦${fromUnits(q.ngnFee, 2)} fee. Use a new idempotency_key to try again.`);
      return d.err(502, "card_topup_debit_failed", "The customer's account could not be debited, so the card was not loaded. Use a new idempotency_key to try again.");
    }
    if (debit === "uncertain") return d.json({ transaction: await closeTx(sb, opened.tx, "pending", { debit: "unconfirmed", card_funding: "not_requested", reconcile: true }) }, 202);
    // Maplerad refuses to load a frozen card, so it is released first and frozen again if the load is refused.
    let woke = false;
    if (wake) {
      const u = await maplerad("PATCH", `/issuing/${liveId}/unfreeze`);
      if (definiteRefusal(u) || (u.ok && u.data?.status === false)) {
        const out = await failAndRefund(sb, d, opened.tx, c, q.total, `${b.idempotency_key}-refund`, { debit: "collected", card_funding: "not_requested" });
        return d.json({ error: "card_topup_failed", message: "The card could not be reactivated, so it was not loaded.", refund: out.refund, transaction: out.tx }, u.status === 503 ? 503 : 422);
      }
      // No clear answer: read the card to learn whether it was released. Unknown means stop, with the naira held for reconciliation.
      let released = u.ok;
      if (!released) {
        const live = await maplerad("GET", `/issuing/${liveId}`);
        const now = live.ok ? cardStatus(live.data?.data?.status) : null;
        if (now === "inactive") {
          const out = await failAndRefund(sb, d, opened.tx, c, q.total, `${b.idempotency_key}-refund`, { debit: "collected", card_funding: "not_requested" });
          return d.json({ error: "card_topup_failed", message: "The card could not be reactivated, so it was not loaded.", refund: out.refund, transaction: out.tx }, 422);
        }
        if (now !== "active") return d.json({ transaction: await closeTx(sb, opened.tx, "pending", { debit: "collected", card_funding: "not_requested", card_release: "unconfirmed", reconcile: true }) }, 202);
        released = true;
      }
      await setCard({ status: "active", frozen_reason: null }); woke = true;
    }
    const r = await maplerad("POST", `/issuing/${liveId}/fund`, { amount: toCents(b.amount) });
    if (r.ok && r.data?.status !== false) {
      const row = wake ? await setCard({ status: "active", frozen_reason: null }) : null;
      return d.json({ transaction: await closeTx(sb, opened.tx, "successful", { debit: "collected", card_funding: "funded" }, r.data?.data?.id ?? null), ...(row ? await cardNow(row) : {}) }, 201);
    }
    if (definiteRefusal(r)) {
      if (woke) {
        const f = await maplerad("PATCH", `/issuing/${liveId}/freeze`);
        if (f.ok && f.data?.status !== false) await setCard({ status: "inactive", frozen_reason: ZERO_BALANCE });
      }
      const out = await failAndRefund(sb, d, opened.tx, c, q.total, `${b.idempotency_key}-refund`, { debit: "collected" });
      return d.json({ error: "card_topup_failed", message: "The card provider refused the load.", refund: out.refund, transaction: out.tx }, r.status === 503 ? 503 : 422);
    }
    return d.json({ transaction: await closeTx(sb, opened.tx, "pending", { debit: "collected", card_funding: "unconfirmed", reconcile: true }) }, 202);
  }


  return d.err(404, "not_found");
}

type Outcome = Extract<NonNullable<ReturnType<typeof mapleradEvent>>, { kind: "created" | "failed" }>;
const EARLY = "card.outcome.unmatched";

/** A signed creation answer that arrived before its card's reference was saved. It stays unprocessed until `settleEarlyOutcome`. */
async function takeEarlyOutcome(sb: any, reference: string): Promise<{ outcome: Outcome; eventId: string } | null> {
  const { data } = await sb.from("rails_webhook_events").select("event_id, payload").eq("provider", "maplerad").eq("event_type", EARLY).eq("payload->>reference", reference).maybeSingle();
  const o = data?.payload?.outcome;
  if (!data || (o?.kind !== "created" && o?.kind !== "failed")) return null;
  return { outcome: o as Outcome, eventId: data.event_id };
}

/** Marks a held answer as handled; left open when the partner did not accept the alert, so the provider's re-send delivers it. */
const settleEarlyOutcome = (sb: any, eventId: string) => sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", "maplerad").eq("event_id", eventId);

/**
 * Applies a creation answer. Money and status change only on the pending → final step; a later answer is
 * re-sent to the partner only when it agrees with the saved outcome, and a contradicting one is dropped (null).
 */
async function applyCreation(sb: any, d: UsdCardDeps, card: any, tx: any, ev: Outcome): Promise<{ type: string; data: Record<string, unknown> } | null> {
  const now = new Date().toISOString();
  if (ev.kind === "created") {
    const { data: moved } = await sb.from("rails_cards").update({ ...ev.card, updated_at: now }).eq("id", card.id).eq("status", "pending").select("*").maybeSingle();
    if (moved && tx) await closeTx(sb, tx, "successful", { card_funding: "funded" }, ev.card.provider_card_id);
    if (!moved && (card.status === "failed" || card.status === "pending" || card.provider_card_id !== ev.card.provider_card_id)) return null;
    return { type: "card.created", data: publicCard(moved ?? card) };
  }
  const { data: moved } = await sb.from("rails_cards").update({ status: "failed", updated_at: now }).eq("id", card.id).eq("status", "pending").select("*").maybeSingle();
  if (!moved && card.status !== "failed") return null;
  let refund: string = tx?.details?.refund ?? "owed";
  const { data: c } = tx ? await sb.from("rails_customers").select("id, pooled, safehaven_account_number").eq("id", card.customer_id).maybeSingle() : { data: null };
  // A pooled hold that could not be released earlier is released on the provider's re-sent answer (no bank transfer, so repeating is safe).
  if (tx && (moved || ((isPooled(c) || tx.details?.funding === "wallet") && tx.status === "pending"))) {
    refund = (await failAndRefund(sb, d, tx, c, toUnits(String(tx.amount)) + toUnits(String(tx.fee)), `${card.idempotency_key}-refund`)).refund;
    if (tx.details?.funding === "wallet" && refund !== "refunded") throw new Error("wallet_refund_unconfirmed");
  }
  return { type: "card.failed", data: { card_id: card.id, customer_id: card.customer_id, status: "failed", reason: "The card provider could not create the card.", refund } };
}

/** Maplerad alerts: signed, only for cards Rails issued, each money effect applied once, re-sent until the partner accepts. */
export async function handleMapleradWebhook(req: Request, raw: string, d: UsdCardDeps): Promise<Response> {
  const secret = process.env["MAPLERAD_WEBHOOK_SECRET"] ?? "";
  const eventId = req.headers.get("svix-id");
  if (!(await verifySvix(secret, { id: eventId, timestamp: req.headers.get("svix-timestamp"), signature: req.headers.get("svix-signature") }, raw)) || !eventId) return d.err(401, "bad_signature");
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return d.err(400, "invalid_json"); }
  const account = usdAccountEvent(payload);
  if (account) return (await import("./usd-accounts.server")).handleUsdAccountEvent(account, eventId, d);
  const ev = mapleradEvent(payload);
  if (!ev) return d.json({ ok: true, ignored: true });
  const sb = await d.db();
  const lookup = sb.from("rails_cards").select("*").eq("provider", "maplerad");
  const { data: card } = await (ev.kind === "activity" ? lookup.eq("provider_card_id", ev.cardId) : lookup.eq("provider_reference", ev.reference)).maybeSingle();
  if (!card) {
    if (ev.kind === "activity") return d.json({ ok: true, ignored: true });
    // No card has this reference yet: keep the answer so the card request can pick it up (masked card data only).
    const stop = await d.claimEvent("maplerad", eventId, EARLY, { reference: ev.reference, outcome: ev });
    return stop ?? d.json({ ok: true, held: true });
  }
  const ref = { id: card.id as string, customer_id: card.customer_id as string };
  const name = ev.kind === "created" ? "card.created" : ev.kind === "failed" ? "card.failed" : ev.build(ref).type;
  const stored = ev.kind === "activity" ? ev.stored(ref) : { type: name, data: { card_id: ref.id, customer_id: ref.customer_id } };
  const stop = await d.claimEvent("maplerad", eventId, name, stored);
  if (stop) return stop;

  let event: { type: string; data: Record<string, unknown> } | null;
  if (ev.kind === "activity") {
    if (ev.status && ev.status !== card.status) await sb.from("rails_cards").update({ status: ev.status, updated_at: new Date().toISOString() }).eq("id", card.id);
    event = ev.build(ref);
  } else {
    const { data: tx } = await sb.from("rails_transactions").select("*").eq("partner_id", card.partner_id).eq("idempotency_key", `card-${card.idempotency_key}`).maybeSingle();
    try { event = await applyCreation(sb, d, card, tx, ev); } catch { return d.err(503, "wallet_refund_unconfirmed"); }
  }
  const done = () => sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", "maplerad").eq("event_id", eventId);
  if (!event) { await done(); return d.json({ ok: true, ignored: true }); }
  // The cardholder is told alongside the partner; their email never decides the answer to the provider.
  const [delivered] = await Promise.all([d.forward(card.partner_id, event), ev.kind === "activity" ? (await import("./customer-alert.server")).emailCardActivity(sb, card, ev.stored(ref), eventId) : false]);
  if (delivered) await done();
  // Whatever just happened on the card, freeze it if it is now empty (or release it if a refund refilled it).
  if (ev.kind === "activity" && ev.status !== "terminated") {
    const { data: now } = await sb.from("rails_cards").select("*").eq("id", card.id).maybeSingle();
    const synced = await syncFreeze(sb, now ?? card);
    if (synced) await d.forward(card.partner_id, synced.event);
  }
  return delivered ? d.json({ ok: true, delivered }) : d.err(502, "partner_delivery_failed");
}
