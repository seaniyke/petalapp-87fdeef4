/**
 * Reserve first, then send (see pre-send.ts). A crypto send or a swap is written as a pending ledger row before the
 * provider is asked; a retry or the watchdog reads the provider's own record under our reference and never sends again.
 * Provider calls, pricing and the ledger insert are handed in, so the router keeps one copy of each.
 */
import { decimalsFor, fromUnits, toUnits, type Operation } from "./economics";
import { BILL_KINDS, SWEEP_DAYS, billRecord, cryptoAnswer, feeSeen, findMove, findSwap, isClaimed, mayLookUp, sameRequest, swapState, waitingOn } from "./pre-send";

type Result = { ok: boolean; status: number; data: any; unsent?: boolean };
type Shares = { fee: string; partner_share: string; platform_share: string };
type SwapPrice = { net: bigint; spread: bigint; flatFee: bigint; partnerFee: bigint; bps: number; usdt: string };
export type SendDeps = {
  sb: any;
  json: (data: unknown, status?: number) => Response;
  /** The router's ledger insert; throws when the row cannot be written (a used key included). */
  record: (p: any, row: { kind: Operation; provider: string; customer_id: string | null; currency: string; amount: string; fee: bigint; idempotency_key: string; status: string; details: unknown }) => Promise<any>;
  existing: (p: any, key: string) => Promise<any | null>;
  quidax: (method: string, path: string, body?: unknown) => Promise<Result>;
  /** The bank's own bill records, newest first; null when it did not answer. */
  bills: (page: number) => Promise<any[] | null>;
  collectFee: (userId: string, currency: string, fee: bigint, ref: string) => Promise<string>;
  /** What a confirmed swap is worth to the customer and what it earned, at the business's prices. */
  priceSwap: (p: any, swap: any, to: string, quoteId?: string) => Promise<SwapPrice>;
  shares: (p: any, row: { kind: Operation; currency: string; amount: string; fee: bigint; flat_fee?: bigint; partner_fee?: bigint }) => Shares;
  status: (s: unknown) => string;
  /** The answer a business gets for a refused provider call (unchanged from before the reservation). */
  refusal: (r: Result) => Response;
  alert: (tx: any) => Promise<void>;
  now?: () => number;
};

const waiting = (d: SendDeps, tx: any, replayed = false) => d.json({ transaction: tx, ...(replayed ? { replayed: true } : {}), reconciliation_required: true }, 202);
const clock = (d: SendDeps) => d.now?.() ?? Date.now();
const NOTHING_SENT = "This payment did not go through. Nothing was sent.";

async function read(d: SendDeps, id: string): Promise<any | null> {
  const { data } = await d.sb.from("rails_transactions").select("*").eq("id", id).maybeSingle();
  return data ?? null;
}

/** Writes the provider's answer on a reservation, once: a row somebody else already answered is left as it is. */
export async function settleSend(d: SendDeps, tx: any, out: { status: string; provider_ref?: string | null; details?: Record<string, unknown>; columns?: Record<string, unknown> }): Promise<any | null> {
  const patch: Record<string, unknown> = { ...(out.columns ?? {}), details: { ...(tx.details ?? {}), ...(out.details ?? {}), send: "answered", waiting_on: null }, updated_at: new Date(clock(d)).toISOString() };
  // A status another path already settled is never pulled back to pending.
  if (out.status !== "pending") patch["status"] = out.status;
  if (out.provider_ref) patch["provider_ref"] = out.provider_ref;
  if (out.status === "failed") { patch["fee"] = 0; patch["partner_share"] = 0; patch["platform_share"] = 0; }
  const { data, error } = await d.sb.from("rails_transactions").update(patch).eq("id", tx.id).eq("details->>send", "claimed").select("*").maybeSingle();
  if (error) return null;
  if (!data) return read(d, tx.id);
  if (data.status === "successful" && tx.status !== "successful") { try { await d.alert(data); } catch { /* the customer's email never decides a payment */ } }
  return data;
}

/** A refusal on the spot sent nothing and showed nobody a payment: the reservation is removed and the key is free again. */
export async function dropClaim(d: Pick<SendDeps, "sb">, tx: any): Promise<void> {
  await d.sb.from("rails_transactions").delete().eq("id", tx.id).eq("status", "pending").eq("details->>send", "claimed");
}

/** Notes one more look that found nothing; who the payment now waits on follows its age. */
async function note(d: SendDeps, tx: any): Promise<any> {
  const details = { ...(tx.details ?? {}), send_looks: Number(tx.details?.send_looks ?? 0) + 1, waiting_on: waitingOn(tx, clock(d)) };
  const { data } = await d.sb.from("rails_transactions").update({ details, updated_at: new Date(clock(d)).toISOString() }).eq("id", tx.id).eq("details->>send", "claimed").select("*").maybeSingle();
  return data ?? tx;
}

/** Answers a repeated request from the ledger; a reservation still open is looked up at the provider first. Null when the key is new. */
export async function replaySend(p: any, key: string, kind: string, customerId: string, d: SendDeps, customer?: any): Promise<Response | null> {
  const prev = await d.existing(p, key);
  if (!prev) return null;
  if (!sameRequest(prev, kind, customerId)) return d.json({ error: "idempotency_key_reused", message: "This idempotency_key was used for something else." }, 409);
  let tx = prev;
  if (isClaimed(prev) && mayLookUp(prev, clock(d))) { try { tx = await reconcileSend(p, prev, d, customer); } catch { tx = prev; } }
  return isClaimed(tx) && tx.status === "pending" ? waiting(d, tx, true) : d.json({ transaction: tx, replayed: true });
}

/** Crypto sent to an outside address: reserved, sent once, and its fee collected only on the provider's yes. */
export async function startCryptoSend(p: any, c: any, b: { currency: string; amount: string; address: string; network?: string | undefined; destination_tag?: string | undefined; idempotency_key: string }, fee: bigint, d: SendDeps): Promise<Response> {
  const cur = b.currency.toLowerCase(), key = b.idempotency_key;
  let tx: any;
  try { tx = await d.record(p, { kind: "crypto_withdrawal", provider: "quidax", customer_id: c.id, currency: cur, amount: b.amount, fee, idempotency_key: key, status: "pending", details: { send: "claimed", address: b.address, network: b.network } }); }
  catch { return (await replaySend(p, key, "crypto_withdrawal", c.id, d, c).catch(() => null)) ?? d.json({ error: "reservation_unavailable" }, 503); }
  let r: Result;
  try { r = await d.quidax("POST", `/users/${c.quidax_user_id}/withdraws`, { currency: cur, amount: b.amount, fund_uid: b.address, fund_uid2: b.destination_tag, network: b.network, reference: key, transaction_note: "withdrawal" }); }
  catch { return waiting(d, tx); }
  const answer = cryptoAnswer(r);
  if (answer === "unclear") return waiting(d, tx);
  if (answer === "refused") { await dropClaim(d, tx); return d.refusal(r); }
  const w = r.data?.data ?? {};
  const feeCollection = await d.collectFee(c.quidax_user_id, cur, fee, `${key}-fee`).catch(() => "owed");
  const saved = await settleSend(d, tx, { status: d.status(w.status), provider_ref: w.id == null ? null : String(w.id), details: { fee_collection: feeCollection } });
  return saved ? d.json({ transaction: saved }, 201) : waiting(d, tx);
}

/** Writes a swap the provider confirmed: the amount, currency and fee shares are only known now. */
async function finishSwap(p: any, c: any, tx: any, s: any, d: SendDeps, fee: "send" | "look", status: string): Promise<any | null> {
  const to = String(s?.to_currency ?? "").toLowerCase() || "usdt", dec = decimalsFor(to), key = String(tx.idempotency_key);
  const price = await d.priceSwap(p, s, to, tx.details?.quote_id ? String(tx.details.quote_id) : undefined), total = price.spread + price.flatFee + price.partnerFee;
  let feeCollection: string;
  if (fee === "send") feeCollection = await d.collectFee(c.quidax_user_id, to, total, `${key}-fee`).catch(() => "owed");
  else if (total <= 0n) feeCollection = "none";
  else {
    // The fee may already have been taken by the request that was cut off: it is looked for, never taken again.
    const list = await d.quidax("GET", `/users/${c.quidax_user_id}/withdraws?currency=${encodeURIComponent(to)}`).catch(() => null);
    feeCollection = feeSeen(list?.ok ? list.data?.data : null, `${key}-fee`, total);
  }
  const amount = fromUnits(price.net, dec);
  const shares = d.shares(p, { kind: "conversion", currency: to, amount, fee: price.spread, flat_fee: price.flatFee, partner_fee: price.partnerFee });
  return settleSend(d, tx, {
    status, provider_ref: String(s?.id ?? tx.details?.quote_id ?? ""), columns: { currency: to, amount, ...shares },
    details: { from_currency: s?.from_currency, from_amount: s?.from_amount, fee_collection: feeCollection, exchange_fee: { bps: price.bps, usdt: price.usdt, amount: fromUnits(price.partnerFee, dec) } },
  });
}

/** A quoted swap confirmed: reserved under the request key first, so one key confirms a quote at most once. */
export async function startSwap(p: any, c: any, quoteId: string, key: string, d: SendDeps): Promise<Response> {
  let tx: any;
  // What is received is only known once the provider confirms, so the reservation carries the quote and no amount.
  try { tx = await d.record(p, { kind: "conversion", provider: "quidax", customer_id: c.id, currency: "usdt", amount: "0", fee: 0n, idempotency_key: key, status: "pending", details: { send: "claimed", quote_id: quoteId } }); }
  catch { return (await replaySend(p, key, "conversion", c.id, d, c).catch(() => null)) ?? d.json({ error: "reservation_unavailable" }, 503); }
  let r: Result;
  try { r = await d.quidax("POST", `/users/${c.quidax_user_id}/swap_quotation/${encodeURIComponent(quoteId)}/confirm`); }
  catch { return waiting(d, tx); }
  const answer = cryptoAnswer(r);
  if (answer === "unclear") return waiting(d, tx);
  if (answer === "refused") { await dropClaim(d, tx); return d.refusal(r); }
  let saved: any | null;
  try { saved = await finishSwap(p, c, tx, r.data?.data ?? {}, d, "send", d.status(r.data?.data?.status)); } catch { saved = null; }
  return saved ? d.json({ transaction: saved }, 201) : waiting(d, tx);
}

/** The bank's bill records for one pass, a few pages deep; null when the bank did not answer. */
async function billPages(d: SendDeps, seen: Map<string, unknown>): Promise<any[] | null> {
  if (seen.has("bills")) return seen.get("bills") as any[] | null;
  let all: any[] | null = null;
  for (let page = 0; page < 3; page++) {
    const list = await d.bills(page).catch(() => null);
    if (list === null) { if (page === 0) all = null; break; }
    all = [...(all ?? []), ...list];
    if (!list.length) break;
  }
  seen.set("bills", all);
  return all;
}

/**
 * Reads the provider's own record of a reserved payment and writes what it says. Nothing is ever sent from here:
 * a fee the cut-off request may not have taken is marked owed, and a payment the provider does not show stays pending.
 */
export async function reconcileSend(p: any, tx: any, d: SendDeps, customer?: any, seen: Map<string, unknown> = new Map()): Promise<any> {
  if (!isClaimed(tx)) return tx;
  const key = String(tx.idempotency_key ?? "");
  if ((BILL_KINDS as readonly string[]).includes(tx.kind)) {
    const list = await billPages(d, seen);
    if (list === null) return tx;
    const hit = billRecord(list, key);
    const status = hit ? d.status(hit.status) : "pending";
    if (!hit || status === "pending") return note(d, tx);
    if (status === "failed") return (await settleSend(d, tx, { status: "failed", details: { reason: "provider_refused", failure_reason: NOTHING_SENT } })) ?? tx;
    // Whether the cut-off request took the fee and any price difference is unknown, so a bank bill is always left
    // owed (even with no fee): nothing more is ever taken from the customer by itself. A wallet bill already holds both.
    const feeCollection = tx.details?.funding === "wallet" ? "collected" : "owed";
    return (await settleSend(d, tx, { status: "successful", provider_ref: hit._id ?? hit.reference ?? null, details: { fee_collection: feeCollection, commission: null } })) ?? tx;
  }
  const c = customer ?? (await d.sb.from("rails_customers").select("id, quidax_user_id").eq("id", tx.customer_id).maybeSingle()).data;
  if (!c?.quidax_user_id) return note(d, tx);
  const user = encodeURIComponent(String(c.quidax_user_id));
  if (tx.kind === "crypto_withdrawal") {
    const r = await d.quidax("GET", `/users/${user}/withdraws?currency=${encodeURIComponent(String(tx.currency))}`);
    if (!r.ok) return tx;
    const hit = findMove(r.data?.data, key);
    if (hit === "unknown") return note(d, tx);
    if (hit.state === "failed") return (await settleSend(d, tx, { status: "failed", details: { failure_reason: NOTHING_SENT } })) ?? tx;
    const feeCollection = feeSeen(r.data?.data, `${key}-fee`, toUnits(String(tx.fee ?? "0")));
    return (await settleSend(d, tx, { status: hit.state === "done" ? "successful" : "pending", provider_ref: hit.id, details: { fee_collection: feeCollection } })) ?? tx;
  }
  if (tx.kind === "conversion") {
    const r = await d.quidax("GET", `/users/${user}/swap_transactions`);
    if (!r.ok) return tx;
    const quote = String(tx.details?.quote_id ?? ""), hit = quote ? findSwap(r.data?.data, quote) : null;
    const state = hit ? swapState(hit) : "pending";
    if (!hit || state === "pending") return note(d, tx);
    if (state === "failed") return (await settleSend(d, tx, { status: "failed", details: { failure_reason: NOTHING_SENT } })) ?? tx;
    return (await finishSwap(p, c, tx, hit, d, "look", "successful")) ?? tx;
  }
  return tx;
}

/** The watchdog's pass over reservations whose request ended without an answer, least recently looked at first. */
export async function sweepSends(d: SendDeps, partner: (id: string) => Promise<any | null>, limit = 10): Promise<{ checked: number; settled: number } | null> {
  const now = clock(d);
  const { data: rows, error } = await d.sb.from("rails_transactions").select("*").eq("details->>send", "claimed")
    .gte("created_at", new Date(now - SWEEP_DAYS * 86_400_000).toISOString()).order("updated_at", { ascending: true }).limit(limit);
  if (error) return null;
  const seen = new Map<string, unknown>(), partners = new Map<string, any | null>();
  let settled = 0;
  for (const tx of rows ?? []) {
    if (!mayLookUp(tx, now)) continue;
    if (!partners.has(tx.partner_id)) partners.set(tx.partner_id, await partner(tx.partner_id).catch(() => null));
    const p = partners.get(tx.partner_id);
    if (!p) continue;
    try { if (!isClaimed(await reconcileSend(p, tx, d, undefined, seen))) settled += 1; } catch { /* looked at again on the next pass */ }
  }
  return { checked: rows?.length ?? 0, settled };
}

/** Owner only: the reservations nobody could confirm, and the one decision the owner may make by hand (nothing was sent). */
export async function adminSends(req: Request, m: string, seg: string[], d: SendDeps): Promise<Response> {
  if (m === "GET" && seg.length === 2) {
    const { data, error } = await d.sb.from("rails_transactions").select("id, partner_id, customer_id, kind, currency, amount, status, idempotency_key, details, created_at, updated_at")
      .eq("details->>send", "claimed").order("created_at", { ascending: true }).limit(100);
    if (error) return d.json({ error: "transaction_store_unavailable" }, 503);
    return d.json({ data: (data ?? []).map((t: any) => ({ ...t, waiting_on: waitingOn(t, clock(d)) })) });
  }
  if (m === "PATCH" && seg.length === 3) {
    let b: any; try { b = await req.json(); } catch { b = null; }
    // A payment that went through is always written from the provider's own record, never typed in.
    if (b?.status !== "failed") return d.json({ error: "invalid_status", message: 'Only "failed" can be set by hand.' }, 422);
    const tx = /^[0-9a-f-]{36}$/i.test(seg[2] ?? "") ? await read(d, seg[2]!) : null;
    if (!tx) return d.json({ error: "not_found" }, 404);
    if (!isClaimed(tx) || tx.status !== "pending") return d.json({ error: "already_settled" }, 409);
    const saved = await settleSend(d, tx, { status: "failed", details: { failure_reason: NOTHING_SENT, settled_by: "owner" } });
    return saved ? d.json({ transaction: saved }) : d.json({ error: "transaction_store_unavailable" }, 503);
  }
  return d.json({ error: "not_found" }, 404);
}
