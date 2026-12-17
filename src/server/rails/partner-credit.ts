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

/** Dollars to the cent, or to a hundredth of a cent when a charge is smaller than that. */
export function dollars(v: unknown): string {
  const n = Math.abs(Number(v ?? 0));
  if (!Number.isFinite(n)) return "0.00";
  return n.toFixed(4).replace(/0{1,2}$/, "");
}

const LINE: Record<string, string> = {
  grant: "Starting credit from Quarter", topup: "Credit added by bank transfer", kyc_lookup: "BVN or NIN lookup",
  kyc_verification: "Identity check", support: "Assistant conversations",
};
/** One line of a business's credit history, in words: what it was, whether it added or used credit, and how much. */
export function creditLine(r: any) {
  const n = Number(r?.amount_usd ?? 0), kind = String(r?.kind ?? "");
  const paid = kind === "topup" ? Number(r?.details?.ngn) : NaN;
  return {
    id: String(r?.id), added: n >= 0, amount: dollars(n),
    label: kind === "adjustment" ? (n >= 0 ? "Added by Quarter" : "Taken by Quarter") : LINE[kind] ?? "Other",
    naira: Number.isFinite(paid) && paid > 0 ? paid.toFixed(2) : null,
    at: typeof r?.created_at === "string" ? r.created_at : null,
  };
}

/** The totals above the history: added by bank transfer, used so far and used this month. */
export function publicCreditSummary(row: any) {
  const two = (v: unknown) => { const n = Number(v ?? 0); return (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0).toFixed(2); };
  return { added: two(row?.added), used: two(row?.used), used_month: two(row?.used_month) };
}
