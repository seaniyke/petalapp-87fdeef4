/**
 * Partner credit — pure rules, no I/O. Credit is held in dollars and shown to a business as credits
 * (`CREDITS_PER_USD` to the dollar). A business starts with a free amount and is charged from it for services
 * Quarter pays for on its behalf (running its app on the days it is used, identity lookups and checks, assistant conversations). The balance
 * may go below zero: that is what the business owes, and no customer is ever refused because of it.
 */
import { z } from "zod";
import { creditsFromUsd } from "@/lib/credit-units";
import { fromUnits, toUnits, type FeeRule } from "./economics";

export const CREDIT_KINDS = ["grant", "kyc_lookup", "kyc_verification", "support", "cloud", "adjustment", "topup", "launch"] as const;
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
  return {
    currency: "usd", balance: cents.toFixed(2), owed: cents < 0 ? Math.abs(cents).toFixed(2) : "0.00",
    /** The same balance as the business sees it. */
    credits: `${cents < 0 ? "-" : ""}${creditsFromUsd(cents)}`, credits_owed: cents < 0 ? creditsFromUsd(cents) : "0.00",
  };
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
  grant: "Starting credits from Quarter", topup: "Credits bought by bank transfer", kyc_lookup: "BVN or NIN lookup",
  kyc_verification: "ID and selfie check", support: "Assistant", cloud: "Running your app",
};
/** One line of a business's credit history, in words: what it was, whether it added or used credit, and how many credits. */
export function creditLine(r: any) {
  const n = Number(r?.amount_usd ?? 0), kind = String(r?.kind ?? "");
  const paid = kind === "topup" ? Number(r?.details?.ngn) : NaN;
  return {
    id: String(r?.id), added: n >= 0, amount: creditsFromUsd(n),
    label: kind === "adjustment" ? (n >= 0 ? "Added by Quarter" : "Taken by Quarter") : kind === "support" && n > 0 ? "Assistant, returned" : LINE[kind] ?? "Other",
    naira: Number.isFinite(paid) && paid > 0 ? paid.toFixed(2) : null,
    at: typeof r?.created_at === "string" ? r.created_at : null,
  };
}

/** The totals above the history, in credits: added by bank transfer, used so far and used this month. */
export function publicCreditSummary(row: any) {
  return { added: creditsFromUsd(row?.added), used: creditsFromUsd(row?.used), used_month: creditsFromUsd(row?.used_month) };
}

/**
 * What a business is charged for assistant use Quarter's reserve covered: the covered cost plus the rule's markup,
 * in dollars to a hundredth of a cent. Null when nothing is owed (no cost, or a currency other than dollars).
 */
export function supportCharge(coveredCents: unknown, currency: unknown, rule: FeeRule): string | null {
  const cents = Number(coveredCents);
  if (!Number.isInteger(cents) || cents <= 0) return null;
  if (typeof currency === "string" && currency && currency.toUpperCase() !== "USD") return null;
  const markup = Math.max(0, Number(rule.cost_markup_pct ?? 0));
  if (!Number.isFinite(markup)) return null;
  // Hundredths of a cent, rounded up so a small cost is never charged below itself.
  const units = Math.ceil(cents * 100 * (1 + markup / 100) - 1e-9);
  return (units / 10_000).toFixed(4);
}

/** Whether a covered notice falls inside the month's free allowance: it is among the first `free` of the month. */
export function insideFreeAllowance(firstOfMonth: readonly string[], dedupeKey: string, rule: FeeRule): boolean {
  const free = Math.max(0, Math.floor(Number(rule.free_per_month ?? 0)));
  return free > 0 && firstOfMonth.slice(0, free).includes(dedupeKey);
}
