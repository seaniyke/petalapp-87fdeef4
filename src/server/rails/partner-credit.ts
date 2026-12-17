/**
 * Partner credit — pure rules, no I/O. Credit is held in dollars. A business starts with a free amount and is
 * charged from it for services Quarter pays a provider for on its behalf (identity lookups and checks). The
 * balance may go below zero: that is what the business owes, and no customer is ever refused because of it.
 */
import { z } from "zod";
import { fromUnits, toUnits } from "./economics";

export const CREDIT_KINDS = ["grant", "kyc_lookup", "kyc_verification", "support", "adjustment", "topup"] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number];

/** The owner adding to or taking from a business's credit. `ref` makes a repeat of the same request harmless. */
export const CreditAdjustment = z.object({
  amount_usd: z.string().regex(/^-?\d{1,6}(\.\d{1,4})?$/, "dollars, e.g. \"10.00\" or \"-2.50\""),
  ref: z.string().min(8).max(100),
  note: z.string().max(300).optional(),
});

/** Naira as dollars of credit at a naira-per-dollar rate, rounded up to a hundredth of a cent. Null without a usable rate. */
export function ngnToUsd(ngn: bigint, rate: string): string | null {
  let r: bigint;
  try { r = toUnits(rate); } catch { return null; }
  if (r <= 0n || ngn <= 0n) return null;
  const step = toUnits("0.0001"), raw = (ngn * toUnits("1")) / r;
  return fromUnits(((raw + step - 1n) / step) * step, 4);
}

/** The balance as a business sees it: to the cent, with what it owes called out when it is below zero. */
export function publicCredit(balance: unknown) {
  const n = Number(balance);
  if (balance == null || !Number.isFinite(n)) return null;
  const cents = Math.round(n * 100) / 100;
  return { currency: "usd", balance: cents.toFixed(2), owed: cents < 0 ? Math.abs(cents).toFixed(2) : "0.00" };
}

export function publicCreditRow(r: any) {
  return { id: String(r.id), kind: String(r.kind), amount_usd: Number(r.amount_usd ?? 0).toFixed(4), ref: String(r.ref), created_at: r.created_at };
}
