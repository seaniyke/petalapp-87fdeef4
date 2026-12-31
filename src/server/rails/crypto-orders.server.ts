/**
 * Buying crypto with naira, with I/O. Order of events: the price is fixed, the order is saved as pending, the
 * customer's bank account pays the platform's main account, then the coins move from the platform's crypto
 * account to the customer's wallet. When the platform is short of coins the order simply waits as pending and the
 * background worker (`settleCryptoOrders`, run from the watchdog tick) completes it; a paid order is never
 * refunded or cancelled by code. Every change of stage is a compare-and-swap on the saved stage, so the request
 * and the worker can never both hand over the same order.
 */
import { z } from "zod";
import { BUY_COINS, BuyInput, BuyQuoteInput, RECHECK_SECONDS, buyAt, buyRate, deliveryAttemptRef, deliveryState, findDelivery, isOverdue, lockedRate, nextStep, ownerOrder, paymentRef, publicOrder, stageOf, type Stage } from "./crypto-orders";
import { OVERDUE_MINUTES } from "./crypto-orders";
import { decimalsFor, fromUnits, partnerExchange, ruleFor, toUnits, type FeeSchedule, type Operation } from "./economics";
import { quidax } from "./providers.server";
import { checkSwapAmount } from "./crypto-limits.server";

type Partner = { id: string; name: string; fee_schedule: FeeSchedule; platform_schedule?: FeeSchedule; exchange_fee_bps?: number | null; exchange_fee_usdt?: number | string | null };
export type CryptoOrderDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T extends z.ZodTypeAny>(req: Request, schema: T) => Promise<z.infer<T> | Response>;
  db: () => Promise<any>;
  record: (p: any, row: { kind: Operation; provider: string; customer_id: string | null; currency: string; amount: string; fee: bigint; partner_fee?: bigint; idempotency_key?: string | undefined; status: string; details: unknown }) => Promise<any>;
  replay: (p: any, key: string | undefined) => Promise<any>;
  hasFunds: (c: { id?: string; safehaven_account_id: string | null; savings_locked?: unknown }, need: bigint) => Promise<boolean>;
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
  customerOf: (p: any, id: string) => Promise<any | null>;
  level: (p: any, c: any) => Promise<Response | null>;
};

const mainAccount = () => process.env["SAFEHAVEN_REVENUE_ACCOUNT"] || null;
const now = () => new Date().toISOString();
const plain = (v: unknown): string | null => { const s = String(v ?? "").trim(); return /^\d+(\.\d+)?$/.test(s) && Number(s) > 0 ? s : null; };

/** The market's asking price for a coin, in naira. */
async function askPrice(coin: string): Promise<string | null> {
  const pair = `${coin}ngn`;
  const r = await quidax("GET", `/markets/tickers/${pair}`);
  if (!r.ok) return null;
  const t = r.data?.data?.[pair]?.ticker ?? r.data?.data?.ticker ?? r.data?.ticker ?? {};
  return plain(t.sell ?? t.last);
}

/** A business's fixed swap fee (set in USDT) in naira at the market's asking price; null when no price is available. */
async function fixedFeeNaira(usdt: string, coin: string, coinAsk: string): Promise<bigint | null> {
  const fee = toUnits(usdt);
  if (fee <= 0n) return 0n;
  const ask = coin === "usdt" ? coinAsk : await askPrice("usdt");
  return ask ? (fee * toUnits(ask)) / 10n ** 8n : null;
}

/** Moves an order from one stage to the next; null when it was no longer in `from` (someone else moved it). */
async function move(sb: any, tx: any, from: Stage, to: Stage, extra: Record<string, unknown> = {}, status?: "successful" | "failed") {
  const patch: Record<string, unknown> = { details: { ...(tx.details ?? {}), ...extra, stage: to }, updated_at: now() };
  if (status) patch["status"] = status;
  if (status === "failed") { patch["fee"] = 0; patch["partner_share"] = 0; patch["platform_share"] = 0; }
  const { data } = await sb.from("rails_transactions").update(patch).eq("id", tx.id).eq("status", "pending").eq("details->>stage", from).select("*").maybeSingle();
  // The coins arrived: the customer gets their receipt, once.
  if (data && status === "successful") await (await import("./customer-alert.server")).emailCustomerAlert(sb, data);
  return data ?? null;
}
const note = async (sb: any, tx: any, extra: Record<string, unknown>) => (await move(sb, tx, stageOf(tx), stageOf(tx), extra)) ?? tx;

async function platformBalance(coin: string): Promise<bigint | null> {
  const r = await quidax("GET", `/users/me/wallets/${coin}`);
  const b = plain(r.data?.data?.balance) ?? (r.ok && Number(r.data?.data?.balance) === 0 ? "0" : null);
  return r.ok && b !== null ? toUnits(Number(b).toFixed(8)) : null;
}
/** Buys the missing coins with the platform's own naira at the crypto provider; true only when the coins are then there. */
async function topUp(coin: string, need: bigint, short: bigint, market: string): Promise<boolean> {
  const m = plain(market);
  if (!m) return false;
  const naira = (short * toUnits(m) * 102n) / (100n * 10n ** 8n); // 2% over the saved market price, for movement
  const have = await platformBalance("ngn");
  if (have === null || have < naira) return false;
  const q = await quidax("POST", "/users/me/swap_quotation", { from_currency: "ngn", to_currency: coin, from_amount: fromUnits(naira, 2) });
  const id = q.data?.data?.id;
  if (!q.ok || !id) return false;
  const done = await quidax("POST", `/users/me/swap_quotation/${encodeURIComponent(String(id))}/confirm`);
  if (!done.ok) return false;
  const after = await platformBalance(coin);
  return after !== null && after >= need;
}

/** Hands the coins of a paid order to the customer's wallet, or leaves it waiting when the platform is short. */
async function deliver(sb: any, tx: any, customer: any): Promise<any> {
  const coin = String(tx.details?.coin ?? ""), amount = plain(tx.details?.coins);
  if (!customer?.quidax_user_id || !amount || !(BUY_COINS as readonly string[]).includes(coin)) return note(sb, tx, { waiting_on: "owner" });
  const mine = await move(sb, tx, "paid", "delivering", { send_attempted: false, delivery_started_at: now() });
  if (!mine) return tx;
  const need = toUnits(amount), have = await platformBalance(coin);
  if (have === null || (have < need && !(await topUp(coin, need, need - have, String(mine.details?.market_rate ?? ""))))) {
    return (await move(sb, mine, "delivering", "paid", { waiting_on: have === null ? "provider" : "liquidity" })) ?? mine;
  }
  const sending = await move(sb, mine, "delivering", "delivering", { send_attempted: true });
  if (!sending) return mine;
  const r = await quidax("POST", "/users/me/withdraws", { currency: coin, amount, fund_uid: customer.quidax_user_id, reference: deliveryAttemptRef(tx.id, sending.details?.attempt), transaction_note: "Crypto purchase" });
  if (r.ok) return settleDelivery(sb, sending, r.data?.data);
  // A plain refusal means nothing was sent: the order goes back to waiting. Anything else is looked up later, never re-sent blind.
  if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) return (await move(sb, sending, "delivering", "paid", { send_attempted: false, waiting_on: "liquidity" })) ?? sending;
  return note(sb, sending, { waiting_on: "confirmation" });
}

/**
 * Books what the provider says about a hand-over it knows: complete only when it says the coins arrived; a
 * hand-over it says failed sent nothing, so the order waits again and the next try carries a new reference.
 */
async function settleDelivery(sb: any, tx: any, w: any) {
  const state = deliveryState(w), id = w?.id == null ? tx.details?.delivery_id ?? null : String(w.id);
  if (state === "done") return (await move(sb, tx, "delivering", "delivered", { waiting_on: null, delivery_id: id, delivered_at: now() }, "successful")) ?? tx;
  if (state === "failed") return (await move(sb, tx, "delivering", "paid", { send_attempted: false, delivery_id: null, attempt: (Math.floor(Number(tx.details?.attempt)) || 0) + 1, waiting_on: "liquidity" })) ?? tx;
  return note(sb, tx, { delivery_id: id, waiting_on: "confirmation" });
}

const old = (tx: any, seconds: number) => Date.now() - Date.parse(String(tx.updated_at ?? "")) >= seconds * 1000;

/**
 * A payment the bank never confirmed: nothing on a statement proves both the amount and that the main account
 * received it, so the code never decides. The order stays pending for the owner to settle either way.
 */
async function checkPayment(sb: any, tx: any) {
  return old(tx, RECHECK_SECONDS) ? note(sb, tx, { waiting_on: "owner" }) : tx;
}

async function checkDelivery(sb: any, tx: any) {
  if (tx.details?.send_attempted !== true) return old(tx, RECHECK_SECONDS) ? (await move(sb, tx, "delivering", "paid", { waiting_on: "liquidity" })) ?? tx : tx;
  if (!old(tx, 45)) return tx;
  // A hand-over the provider gave an id for is read back by that id; one with no answer is looked for by our reference.
  const id = tx.details?.delivery_id;
  if (typeof id === "string" && id) {
    const r = await quidax("GET", `/users/me/withdraws/${encodeURIComponent(id)}`);
    return r.ok && r.data?.data ? settleDelivery(sb, tx, r.data.data) : note(sb, tx, { waiting_on: "confirmation" });
  }
  const r = await quidax("GET", `/users/me/withdraws?currency=${encodeURIComponent(String(tx.details?.coin ?? ""))}`);
  const seen = findDelivery(r.ok ? r.data?.data : null, deliveryAttemptRef(tx.id, tx.details?.attempt));
  // Not finding it is not proof it was never sent: only the owner may send again.
  return seen === "unknown" ? note(sb, tx, { waiting_on: old({ updated_at: tx.details?.delivery_started_at }, OVERDUE_MINUTES * 60) ? "owner" : "confirmation" }) : settleDelivery(sb, tx, seen);
}

/** The partner routes: a price, an order, and a customer's orders. */
export async function handleCryptoOrders(req: Request, m: string, seg: string[], p: Partner, d: CryptoOrderDeps): Promise<Response> {
  const c = await d.customerOf(p, seg[1]!);
  if (!c) return d.err(404, "not_found");
  const sb = await d.db();
  if (m === "GET" && seg.length === 4 && seg[3] === "orders") {
    const { data } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("customer_id", c.id).eq("kind", "crypto_buy").order("created_at", { ascending: false }).limit(20);
    return d.json({ data: (data ?? []).map(publicOrder) });
  }
  if (m !== "POST" || seg[3] !== "buy" || (seg.length !== 4 && !(seg.length === 5 && seg[4] === "quote"))) return d.err(404, "not_found");
  if (!c.quidax_user_id) return d.err(409, "customer_has_no_crypto_account");
  const spread = ruleFor("conversion", p.fee_schedule).spread_bps ?? 0, mine = partnerExchange(p.exchange_fee_bps, p.exchange_fee_usdt, p.platform_schedule), own = mine.bps;

  if (seg.length === 5) {
    const b = await d.body(req, BuyQuoteInput);
    if (b instanceof Response) return b;
    const ask = await askPrice(b.coin);
    if (!ask) return d.err(503, "fee_rate_unavailable");
    const fixed = await fixedFeeNaira(mine.usdt, b.coin, ask);
    if (fixed === null) return d.err(503, "fee_rate_unavailable");
    const rate = buyRate(ask, spread, own), price = buyAt(b.amount, b.coin, rate, ask, own, fixed);
    if (!price) return d.err(400, "amount_below_fee");
    const limits = await checkSwapAmount("ngn", b.coin, fromUnits(price.coins, decimalsFor(b.coin)), "to");
    if (limits) return d.json({ error: limits.code, message: limits.message, ...(limits.minimum ? { minimum: limits.minimum, currency: limits.currency } : {}) }, limits.status);
    return d.json({ coin: b.coin, pay: fromUnits(toUnits(b.amount), 2), rate: fromUnits(rate, 2), get: fromUnits(price.coins, decimalsFor(b.coin)), exchange_fee: { pct: own / 100, usdt: mine.usdt, amount: fromUnits(price.partnerFee, 2), currency: "ngn" } });
  }

  const b = await d.body(req, BuyInput);
  if (b instanceof Response) return b;
  const prev = await d.replay(p, b.idempotency_key);
  if (prev) return d.json({ transaction: prev, order: publicOrder(prev), replayed: true });
  if (!c.safehaven_account_number) return d.err(409, "customer_has_no_bank_account");
  { const no = await d.level(p, c); if (no) return no; }
  const main = mainAccount();
  if (!main) return d.err(503, "crypto_buy_not_configured");
  const ask = await askPrice(b.coin);
  if (!ask) return d.err(503, "fee_rate_unavailable");
  const live = buyRate(ask, spread, own), rate = lockedRate(live, b.max_rate);
  if (rate === null) return d.json({ error: "price_moved", message: "The price has moved since it was shown.", rate: fromUnits(live, 2) }, 409);
  const fixed = await fixedFeeNaira(mine.usdt, b.coin, ask);
  if (fixed === null) return d.err(503, "fee_rate_unavailable");
  const price = buyAt(b.amount, b.coin, rate, ask, own, fixed);
  if (!price) return d.err(400, "amount_below_fee");
  const limits = await checkSwapAmount("ngn", b.coin, fromUnits(price.coins, decimalsFor(b.coin)), "to");
  if (limits) return d.json({ error: limits.code, message: limits.message, ...(limits.minimum ? { minimum: limits.minimum, currency: limits.currency } : {}) }, limits.status);
  const naira = toUnits(b.amount);
  if (!(await d.hasFunds(c, naira))) return d.err(402, "insufficient_funds");

  let tx: any;
  try {
    tx = await d.record(p, {
      kind: "crypto_buy", provider: "quidax", customer_id: c.id, currency: "ngn", amount: fromUnits(naira, 2), fee: price.spread, partner_fee: price.partnerFee, idempotency_key: b.idempotency_key, status: "pending",
      details: { stage: "opened", coin: b.coin, coins: fromUnits(price.coins, decimalsFor(b.coin)), rate: fromUnits(rate, 2), market_rate: ask, cost_ngn: fromUnits(price.cost, 2), exchange_fee: { bps: own, usdt: mine.usdt, amount: fromUnits(price.partnerFee, 2) } },
    });
  } catch (e) {
    const again = await d.replay(p, b.idempotency_key);
    if (again) return d.json({ transaction: again, order: publicOrder(again), replayed: true });
    throw e;
  }
  const paid = await d.transfer(c.safehaven_account_number, main, naira, paymentRef(tx.id), `Crypto purchase ${paymentRef(tx.id)}`);
  if (paid === "failed") {
    await move(sb, tx, "opened", "opened", { payment: "failed" }, "failed");
    return d.err(402, "payment_failed", "The bank did not take the payment, so no order was placed. Use a new idempotency_key to try again.");
  }
  if (paid === "uncertain") {
    const waiting = (await move(sb, tx, "opened", "payment_unconfirmed", { waiting_on: "bank_confirmation" })) ?? tx;
    return d.json({ transaction: waiting, order: publicOrder(waiting) }, 202);
  }
  const open = (await move(sb, tx, "opened", "paid", { fee_collection: "collected", paid_at: now() })) ?? tx;
  const end = await deliver(sb, open, c);
  return d.json({ transaction: end, order: publicOrder(end) }, end.status === "successful" ? 201 : 202);
}

export type SettleResult = { checked: number; completed: number; waiting: number; overdue: number; alerted: boolean };
/** One pass over the waiting orders, oldest first. Safe to run as often as wanted and alongside live requests. */
export async function settleCryptoOrders(sb: any, origin?: string): Promise<SettleResult> {
  // Least recently looked-at first, and every order looked at is stamped, so orders stuck on the owner never hold up the rest.
  const { data } = await sb.from("rails_transactions").select("*").eq("kind", "crypto_buy").eq("status", "pending").order("updated_at", { ascending: true }).limit(50);
  const rows: any[] = data ?? [];
  let completed = 0;
  const short = new Set<string>();
  for (const tx of rows) {
    try {
      const step = nextStep(stageOf(tx)), coin = String(tx.details?.coin ?? "");
      let end = tx;
      if (step === "check_payment") end = await checkPayment(sb, tx);
      else if (step === "check_delivery") end = await checkDelivery(sb, tx);
      // A paid order younger than a few seconds may still be inside the request that placed it.
      else if (step === "deliver" && old(tx, 20)) {
        if (short.has(coin)) end = await note(sb, tx, { waiting_on: "liquidity" });
        else {
          const { data: customer } = await sb.from("rails_customers").select("id, quidax_user_id").eq("id", tx.customer_id).maybeSingle();
          end = await deliver(sb, tx, customer);
          if (end.status !== "successful" && end.details?.waiting_on === "liquidity") short.add(coin);
        }
      }
      if (end.status === "successful") completed++;
    } catch { /* this order is tried again on the next pass */ }
  }
  const late = rows.filter((tx) => tx.status === "pending" && isOverdue(tx.created_at, Date.now()));
  const overdue = late.length;
  const alerted = await alertOwner(sb, origin, overdue, late).catch(() => false);
  return { checked: rows.length, completed, waiting: rows.length - completed, overdue, alerted };
}

const ALERT_KEY = "rails_crypto_orders_alert";
/** One email to the owner when orders have waited too long; armed again once none are overdue. */
async function alertOwner(sb: any, origin: string | undefined, overdue: number, rows: any[]): Promise<boolean> {
  const { data } = await sb.from("system_settings").select("value").eq("key", ALERT_KEY).maybeSingle();
  const at = typeof data?.value?.alerted_at === "string" ? Date.parse(data.value.alerted_at) : NaN;
  const save = (value: Record<string, unknown>) => sb.from("system_settings").upsert({ key: ALERT_KEY, value, description: "Rails: when the owner was last told about crypto orders waiting too long", updated_at: now() }, { onConflict: "key" });
  if (overdue === 0) { if (Number.isFinite(at)) await save({ alerted_at: null }); return false; }
  if (Number.isFinite(at) && Date.now() - at < 6 * 3_600_000) return false;
  const secret = process.env["BUILDER_SHARED_SECRET"];
  if (!origin || !secret) return false;
  const need = new Map<string, bigint>();
  for (const tx of rows) if (isOverdue(tx.created_at, Date.now())) { const c = String(tx.details?.coin ?? ""), a = plain(tx.details?.coins); if (a) need.set(c, (need.get(c) ?? 0n) + toUnits(a)); }
  const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
  const stamp = now();
  const res = await fetch(new URL("/lovable/email/transactional/send", origin).toString(), {
    method: "POST", headers: { "Content-Type": "application/json", "x-petal-internal-secret": secret },
    body: JSON.stringify({ templateName: "crypto-orders-waiting", recipientEmail: PARTNER_ALERT_RECIPIENT, idempotencyKey: `crypto-orders-${stamp.slice(0, 13)}`, templateData: { count: String(overdue), needs: [...need].map(([c, u]) => `${fromUnits(u, decimalsFor(c))} ${c.toUpperCase()}`).join(", ") } }),
  }).catch(() => null);
  if (!res?.ok) return false;
  await save({ alerted_at: stamp });
  return true;
}

const Resolve = z.object({ action: z.enum(["paid", "not_paid", "delivered", "retry"]), note: z.string().max(300).optional() });
/** Owner-only: what is waiting and on what, the platform's coin balances, and settling an order the code could not prove either way. */
export async function adminCryptoOrders(req: Request, m: string, seg: string[], d: Pick<CryptoOrderDeps, "json" | "err" | "body" | "db">): Promise<Response> {
  const sb = await d.db();
  if (m === "GET" && seg.length === 2) {
    const { data } = await sb.from("rails_transactions").select("*").eq("kind", "crypto_buy").eq("status", "pending").order("created_at", { ascending: true }).limit(200);
    const t = Date.now(), orders = (data ?? []).map((x: any) => ownerOrder(x, t));
    const need: Record<string, string> = {}, balances: Record<string, string | null> = {};
    for (const coin of BUY_COINS) {
      const sum = (data ?? []).filter((x: any) => x.details?.coin === coin && ["paid", "delivering"].includes(stageOf(x))).reduce((a: bigint, x: any) => a + toUnits(plain(x.details?.coins) ?? "0"), 0n);
      need[coin] = fromUnits(sum, decimalsFor(coin));
    }
    for (const coin of [...BUY_COINS, "ngn"]) { const b = await platformBalance(coin); balances[coin] = b === null ? null : fromUnits(b, decimalsFor(coin)); }
    return d.json({ waiting: orders.length, overdue: orders.filter((o: any) => o.overdue).length, coins_owed: need, platform_balances: balances, data: orders });
  }
  if (m === "POST" && seg.length === 3 && seg[2] === "settle") return d.json(await settleCryptoOrders(sb, new URL(req.url).origin));
  if (m === "POST" && seg.length === 4 && seg[3] === "resolve") {
    const b = await d.body(req, Resolve);
    if (b instanceof Response) return b;
    const { data: tx } = await sb.from("rails_transactions").select("*").eq("id", seg[2]!).eq("kind", "crypto_buy").maybeSingle();
    if (!tx) return d.err(404, "not_found");
    const stage = stageOf(tx), by = { resolved_by: "owner", ...(b.note ? { note: b.note } : {}) };
    const unpaid = stage === "opened" || stage === "payment_unconfirmed";
    const next = b.action === "paid" && unpaid ? await move(sb, tx, stage, "paid", { ...by, fee_collection: "collected", paid_at: now(), waiting_on: null })
      : b.action === "not_paid" && unpaid ? await move(sb, tx, stage, stage, { ...by, payment: "failed" }, "failed")
      : b.action === "delivered" && stage === "delivering" ? await move(sb, tx, stage, "delivered", { ...by, waiting_on: null, delivered_at: now() }, "successful")
      : b.action === "retry" && stage === "delivering" ? await move(sb, tx, stage, "paid", { ...by, send_attempted: false, waiting_on: "liquidity" })
      : null;
    return next ? d.json({ order: ownerOrder(next, Date.now()) }) : d.err(409, "not_allowed_now", `This order is ${tx.status === "pending" ? `at "${stage}"` : tx.status}; that action does not apply.`);
  }
  return d.err(404, "not_found");
}
