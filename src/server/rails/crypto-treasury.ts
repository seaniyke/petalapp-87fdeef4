/**
 * The crypto autopilot — pure rules, no I/O. When a customer sells crypto the platform ends up holding the coins
 * and owing naira. The autopilot does what the owner used to do by hand: it swaps those coins for naira at the
 * crypto account, and when the main bank account is short of what is owed it moves naira from the crypto account
 * to the main bank account. Customers are still paid only from the main bank account, by the sale itself, so
 * nothing here can pay a customer, pay one twice, or fail a sale: every move is the platform's own money going to
 * the platform's own account (owner decision 24 Dec 2026).
 */
import { fromUnits, toUnits } from "./economics";

/** The main bank's code in the crypto account's bank list (read live 24 Dec 2026). */
export const TOPUP_BANK_CODE = "090286";
/** Naira left in the crypto account for the payout's own charge (₦200 plus ₦50 stamp duty seen on past payouts). */
export const TOPUP_FEE_ROOM = "300";
/** The smallest top-up worth its charge. */
export const TOPUP_MIN = "1000";
/** A sale's swap is tried at most this many times before it waits for the owner. */
export const MAX_SWAP_TRIES = 3;
export const SWAP_UNCLEAR_MINUTES = 15;
export const TOPUP_UNCLEAR_MINUTES = 30;
/** After a top-up lands, the bank's balance is given this long to show it before another is considered. */
export const TOPUP_REST_MINUTES = 5;
/** Sales older than this are left for the owner rather than swapped by themselves. */
export const SWAP_WINDOW_DAYS = 3;

export type MoveState = "claimed" | "sent" | "done" | "failed" | "unclear";
const NAIRA = 10n ** 8n;
const amount = (v: unknown): bigint | null => { const s = String(v ?? "").trim(); return /^\d+(\.\d+)?$/.test(s) ? toUnits(Number(s).toFixed(8)) : null; };

/** What the crypto account says about a swap: only "completed" means the naira is there. */
export function swapState(s: any): "done" | "failed" | "pending" {
  const v = String(s?.status ?? s?.state ?? "").toLowerCase();
  if (/^(completed|complete|success|successful|done)$/.test(v)) return "done";
  return /(fail|cancel|reject|revers|declin|expire)/.test(v) ? "failed" : "pending";
}
/** The naira a swap really gave, when the answer says so. */
export const swapReceived = (s: any): bigint | null => (String(s?.to_currency ?? "").toLowerCase() === "ngn" ? amount(s?.received_amount) : null);
/** The naira a quote offers for the coins; null unless it is a naira quote with an id. */
export function quoteNaira(q: any): { id: string; naira: bigint } | null {
  const id = q?.id == null ? "" : String(q.id), naira = amount(q?.to_amount);
  return id && naira !== null && naira > 0n && String(q?.to_currency ?? "").toLowerCase() === "ngn" ? { id, naira } : null;
}
/** A swap goes ahead only when it brings in at least what the sale owes (the customer's naira and the business's share). */
export const worthSwapping = (quoted: bigint, owed: bigint) => owed > 0n && quoted >= owed;
/** What a sale owes in naira: what the customer is paid plus the business's share of the fee. */
export const owedOf = (tx: any): bigint => toUnits(String(tx?.amount ?? "0")) + toUnits(String(tx?.partner_share ?? "0") || "0");
/** Finds our swap in the crypto account's list by the quote it was made from. */
export function findSwap(list: unknown, quotationId: string): any | null {
  return (Array.isArray(list) ? list.find((x) => x && typeof x === "object" && String((x as any).swap_quotation?.id ?? "") === quotationId) : null) ?? null;
}
/** What the crypto account says about a bank payout: done only when it says done and when. */
export function payoutState(w: any): "done" | "failed" | "pending" {
  const v = String(w?.status ?? w?.state ?? "").toLowerCase();
  if (/^(done|success|successful|completed)$/.test(v) && typeof w?.done_at === "string" && w.done_at) return "done";
  return /(fail|reject|cancel|declin|revers)/.test(v) ? "failed" : "pending";
}
/**
 * How much naira to move to the main bank account: what is missing there (rounded up to a whole naira, and at
 * least the smallest worthwhile amount), never more than the crypto account holds after its own charge. Only what
 * is missing moves, so the naira the crypto account needs for customers buying coins stays where it is.
 */
export function topupAmount(short: bigint, held: bigint): string | null {
  if (short <= 0n) return null;
  const whole = (u: bigint) => (u / NAIRA) * NAIRA, min = toUnits(TOPUP_MIN);
  const up = short % NAIRA === 0n ? short : whole(short) + NAIRA, want = up > min ? up : min;
  const can = whole(held - toUnits(TOPUP_FEE_ROOM)), send = want < can ? want : can;
  return send >= min ? fromUnits(send, 0) : null;
}
const words = (v: unknown) => new Set(String(v ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 4));
/** Whether two names read from two places are plausibly the same account holder: they share a word of four letters or more. */
export function sameOwnAccount(a: unknown, b: unknown): boolean {
  const x = words(a), y = words(b);
  for (const w of x) if (y.has(w)) return true;
  return false;
}
export const swapRef = (saleId: string, attempt: number) => `ctw-${saleId}${attempt > 0 ? `-${attempt}` : ""}`;
export const topupRef = (now: number) => `ctu-${new Date(now).toISOString().replace(/\D/g, "").slice(0, 14)}`;
export const minutesSince = (at: unknown, now: number) => { const t = Date.parse(String(at ?? "")); return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60_000)) : 0; };

/** A move as the owner sees it. */
export function publicMove(m: any, now: number) {
  return {
    id: String(m?.id ?? ""), kind: m?.kind === "topup" ? ("topup" as const) : ("swap" as const), coin: m?.coin ? String(m.coin) : null, coins: m?.coins == null ? null : String(m.coins),
    naira: fromUnits(toUnits(String(m?.naira ?? "0")), 2), fee: fromUnits(toUnits(String(m?.fee ?? "0")), 2), state: String(m?.state ?? "claimed") as MoveState,
    minutes: minutesSince(m?.created_at, now), created_at: m?.created_at ?? null,
  };
}
