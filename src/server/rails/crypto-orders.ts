/**
 * Buying crypto with naira — pure rules, no I/O. The customer pays first: the naira moves to the platform's main
 * bank account, the order waits as "processing", and the coins are handed over as soon as the platform holds them.
 * An order is never refused or refunded because the platform is short of coins (owner decision 16 Dec 2026), and
 * it keeps the price the customer was shown when they paid.
 */
import { z } from "zod";
import { customerRate, decimalsFor, fromUnits, toUnits } from "./economics";

export const BUY_COINS = ["usdt", "btc", "eth"] as const;
export type BuyCoin = (typeof BUY_COINS)[number];
/** How far the live price may be above the price shown before the customer is asked to look again (0.5%). */
export const PRICE_TOLERANCE_BPS = 50;
/** An order waiting this long is brought to the owner's attention. */
export const OVERDUE_MINUTES = 15;
/** A hand-over that got no clear answer is looked up again only after this long, so the first attempt can finish. */
export const RECHECK_SECONDS = 180;

const Naira = z.string().regex(/^\d{3,9}(\.\d{1,2})?$/, 'an amount in naira like "5000"');
const Rate = z.string().regex(/^\d{1,12}(\.\d{1,8})?$/).refine((v) => Number(v) > 0);
export const BuyQuoteInput = z.object({ coin: z.enum(BUY_COINS), amount: Naira });
export const BuyInput = BuyQuoteInput.extend({ max_rate: Rate, idempotency_key: z.string().min(8).max(100) });

const ONE = 10n ** 8n;
const floorTo = (u: bigint, decimals: number) => { const drop = 10n ** BigInt(8 - decimals); return (u / drop) * drop; };

export type BuyPrice = { rate: bigint; coins: bigint; partnerFee: bigint; spread: bigint; cost: bigint };
/**
 * What `naira` buys at a customer price (naira per coin). The customer pays exactly `naira`; the business's own
 * exchange fee is its share of that, the rest above the market cost is the platform's rate margin.
 */
export function buyAt(naira: string, coin: string, rate: bigint, market: string, partnerBps: number, partnerFlat = 0n): BuyPrice | null {
  const paid = toUnits(naira), m = toUnits(market), flat = partnerFlat > 0n ? partnerFlat : 0n;
  // A business's fixed fee (already in naira) comes off first; the rest buys coins at the customer price.
  const n = paid - flat;
  if (rate <= 0n || m <= 0n || n <= 0n) return null;
  const coins = floorTo((n * ONE) / rate, decimalsFor(coin));
  if (coins <= 0n) return null;
  const f = BigInt(Math.min(9_999, Math.max(0, Math.round(partnerBps))));
  const partnerFee = (n * f) / 10_000n + flat;
  const cost = (coins * m) / ONE;
  const spread = paid - partnerFee - cost;
  return { rate, coins, partnerFee, spread: spread > 0n ? spread : 0n, cost };
}
/** The customer price for a buy: the market's asking price with the platform's margin and the business's fee in it. */
export const buyRate = (ask: string, spreadBps: number, partnerBps: number): bigint => customerRate(ask, "buy", spreadBps, partnerBps);

/**
 * The price an order is fixed at: the lower of the price shown and the live price, so the customer never pays more
 * than they saw. Null when the live price has moved above what they saw by more than the tolerance: nothing is
 * charged and they are shown the new price.
 */
export function lockedRate(live: bigint, shown: string): bigint | null {
  const s = toUnits(shown);
  if (live <= 0n || s <= 0n) return null;
  if (live > (s * BigInt(10_000 + PRICE_TOLERANCE_BPS)) / 10_000n) return null;
  return live < s ? live : s;
}

/**
 * Where an order is. `opened`: nothing asked of the bank yet. `payment_unconfirmed`: the bank gave no clear answer.
 * `paid`: the naira is in the main account and the coins are owed. `delivering`: a hand-over was started.
 * `delivered`: the customer has the coins.
 */
export const STAGES = ["opened", "payment_unconfirmed", "paid", "delivering", "delivered"] as const;
export type Stage = (typeof STAGES)[number];
export const stageOf = (tx: { details?: any }): Stage => (STAGES.includes(tx?.details?.stage) ? tx.details.stage : "opened");
/** What the background worker does next for an order in this stage. */
export function nextStep(stage: Stage): "check_payment" | "deliver" | "check_delivery" | null {
  if (stage === "opened" || stage === "payment_unconfirmed") return "check_payment";
  if (stage === "paid") return "deliver";
  return stage === "delivering" ? "check_delivery" : null;
}
export const paymentRef = (txId: string) => `cbp-${txId}`;
export const deliveryRef = (txId: string) => `cbd-${txId}`;
export const minutesWaiting = (createdAt: unknown, now: number) => { const t = Date.parse(String(createdAt ?? "")); return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60_000)) : 0; };
export const isOverdue = (createdAt: unknown, now: number) => minutesWaiting(createdAt, now) >= OVERDUE_MINUTES;

export const deliveryAttemptRef = (txId: string, attempt: unknown) => { const n = Math.floor(Number(attempt)); return n > 0 ? `${deliveryRef(txId)}-${n}` : deliveryRef(txId); };
/** What the crypto provider says about one hand-over: only "done" means the customer has the coins. */
export function deliveryState(w: any): "done" | "failed" | "pending" {
  const v = String(w?.status ?? w?.state ?? "").toLowerCase();
  if (/^(done|success|successful|completed|confirmed)$/.test(v)) return "done";
  return /(fail|reject|cancel|declin)/.test(v) ? "failed" : "pending";
}
/**
 * Looks for our hand-over in a list from the provider. Not finding it proves nothing (the list may be partial),
 * so the answer is then "unknown" and the hand-over is never repeated by code.
 */
export function findDelivery(list: unknown, ref: string): { state: "done" | "failed" | "pending"; id: string | null } | "unknown" {
  const hit = Array.isArray(list) ? list.find((w) => w && typeof w === "object" && (w as any).reference === ref) : null;
  return hit ? { state: deliveryState(hit), id: (hit as any).id == null ? null : String((hit as any).id) } : "unknown";
}

/** An order as the customer and the business see it: never the stage names, the market cost or the margin. */
export function publicOrder(tx: any) {
  const d = tx?.details ?? {};
  const status = tx?.status === "successful" ? "completed" : tx?.status === "failed" ? "failed" : "processing";
  return { id: String(tx?.id ?? ""), coin: String(d.coin ?? ""), coins: String(d.coins ?? "0"), naira: fromUnits(toUnits(String(tx?.amount ?? "0")), 2), rate: String(d.rate ?? ""), status, created_at: tx?.created_at ?? null };
}
/** The same order for the owner: what is waiting on what. */
export function ownerOrder(tx: any, now: number) {
  const d = tx?.details ?? {};
  return { ...publicOrder(tx), partner_id: tx?.partner_id ?? null, customer_id: tx?.customer_id ?? null, stage: stageOf(tx), waiting_on: d.waiting_on ?? null, minutes_waiting: minutesWaiting(tx?.created_at, now), overdue: tx?.status === "pending" && isOverdue(tx?.created_at, now), market_cost_ngn: String(d.cost_ngn ?? "") };
}
