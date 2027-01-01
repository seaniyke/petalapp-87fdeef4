/**
 * Adding credit by bank transfer — pure rules, no I/O. A business asks for whole dollars of credit, is shown a
 * temporary Safe Haven account and the exact naira to send, and the credit is added only once the bank's own
 * record shows that exact payment. The naira is fixed when the account is opened, at the provider's dollar rate.
 */
import { z } from "zod";
import { fromUnits, toUnits } from "./economics";
import { creditsForPurchase } from "@/lib/credit-units";
import { TOPUP_MAX_USD, TOPUP_MIN_USD } from "@/lib/topup-limits";

/** Smallest and largest single top-up, in dollars of credit (one definition, shared with the page). */
export { TOPUP_MAX_USD, TOPUP_MIN_USD };
/** How long the temporary account stays open. */
export const TOPUP_MINUTES = 60;
/** Accounts one business may open in an hour. */
export const TOPUP_MAX_PER_HOUR = 6;

export const TopupInput = z.object({
  amount_usd: z.number().int().min(TOPUP_MIN_USD).max(TOPUP_MAX_USD),
  /** Names one press of the button, so a repeat returns the same account instead of opening another. */
  key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

/** The naira to send for `usd` dollars at `rate` naira per dollar, rounded up to a whole naira. Null without a usable rate. */
export function topupNaira(usd: number, rate: string): string | null {
  let r: bigint, d: bigint;
  try { r = toUnits(rate); d = toUnits(usd.toFixed(2)); } catch { return null; }
  if (r <= 0n || d <= 0n) return null;
  const one = toUnits("1");
  const whole = (d * r + one * one - 1n) / (one * one);
  return `${whole.toString()}.00`;
}

/** A transfer that pays an invoice: exactly the invoice's amount, to the cent. */
export const InvoiceTopupInput = z.object({
  amount_usd: z.number().positive().max(TOPUP_MAX_USD).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6),
  key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

export type TopupState = "opening" | "waiting" | "paid" | "checking" | "expired" | "failed";
/** What the business is shown. A payment of the wrong amount is "checking": Quarter looks at it by hand. */
export function topupState(row: { status?: unknown; expires_at?: unknown; created_at?: unknown }, now: number): TopupState {
  const s = String(row.status ?? "");
  if (s === "paid") return "paid";
  if (s === "review") return "checking";
  if (s === "pending") return typeof row.expires_at === "string" && Date.parse(row.expires_at) <= now ? "expired" : "waiting";
  if (s === "provisioning") return typeof row.created_at === "string" && Date.parse(row.created_at) < now - 120_000 ? "failed" : "opening";
  return "failed";
}

/** A top-up as the dashboard shows it: the account to pay, never the bank's internal references. */
export function publicTopup(row: any, now: number) {
  const state = topupState(row, now), show = state === "waiting";
  return {
    id: String(row.id), state,
    amount_usd: Number(row.amount_usd ?? 0).toFixed(2),
    /** The credits this payment delivers. */
    credits: creditsForPurchase(Number(row.amount_usd ?? 0)),
    amount_ngn: fromUnits(toUnits(String(row.amount_ngn ?? "0")), 2),
    account_number: show && typeof row.account_number === "string" ? row.account_number : null,
    account_name: show && typeof row.account_name === "string" && row.account_name ? row.account_name : null,
    bank: "Safe Haven MFB",
    expires_at: typeof row.expires_at === "string" ? row.expires_at : null,
  };
}
export type PublicTopup = ReturnType<typeof publicTopup>;

/** Whether an account opened earlier is put back on the owner's screen: still open, and not one they cancelled. */
export function resumable(row: { status?: unknown; expires_at?: unknown; dismissed_at?: unknown }, now: number): boolean {
  return topupState(row, now) === "waiting" && !row.dismissed_at;
}

/** An open request for the same amount is given back instead of opening a second account, while it has time left. */
export function reusable(row: { status?: unknown; expires_at?: unknown; amount_usd?: unknown; account_number?: unknown }, usd: number, now: number): boolean {
  return row.status === "pending" && typeof row.account_number === "string" && Number(row.amount_usd) === usd
    && typeof row.expires_at === "string" && Date.parse(row.expires_at) > now + 10 * 60_000;
}
