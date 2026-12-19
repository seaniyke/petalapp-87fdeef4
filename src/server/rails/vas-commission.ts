/**
 * Bill commission that was not known when the bill was paid. Safe Haven's pay answer often leaves out what it really
 * debited, and its own record carries it a little later; a bill whose commission is still empty is looked at again here.
 * Pure rules only: what to do with one bill once the provider's debited amount is (or is not) known.
 */
import { vasDiscount } from "./economics";

export const VAS_KINDS = ["vas_airtime", "vas_data", "vas_cable_tv", "vas_utility"] as const;
/** A bill older than this is never collected from by itself: taking money from a customer weeks later needs the owner. */
export const COMMISSION_WINDOW_DAYS = 7;
/** How long to wait before looking at the bank's record again: 1, 2, 4… minutes, at most 6 hours. Looking stops only when the bill leaves the window. */
export const nextLookMs = (tries: number): number => Math.min(6 * 3_600_000, 60_000 * 2 ** Math.max(0, Math.min(tries - 1, 20)));

export type CommissionStep =
  /** The provider's record has no debited amount yet. */
  | { step: "wait" }
  /** The provider took the full price: nothing was earned on this bill. */
  | { step: "none" }
  /** The difference is already in Quarter's hands (the bill was paid from a wallet at full price). */
  | { step: "record"; discount: bigint }
  /** The customer's bank account was debited less than the price, so the difference is collected first. */
  | { step: "collect"; discount: bigint }
  /** The bill's own fee was never collected, so nothing more is taken by itself; the difference is noted as owed. */
  | { step: "owed"; discount: bigint };

export function commissionStep(row: { amount: unknown; details?: any }, debited: unknown): CommissionStep {
  if (debited == null || !/^\d+(\.\d+)?$/.test(String(debited))) return { step: "wait" };
  const discount = vasDiscount(String(row.amount), debited);
  if (discount <= 0n) return { step: "none" };
  if (row.details?.funding === "wallet") return { step: "record", discount };
  // A bill whose own fee is still owed is left for the owner: money taken now could not be counted as earned.
  return row.details?.fee_collection === "owed" ? { step: "owed", discount } : { step: "collect", discount };
}
