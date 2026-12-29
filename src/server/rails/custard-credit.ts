/**
 * One credit (owner decision 29 Dec 2026): a linked business's Custard AI use is taken straight from its Quarter
 * credit, asked for by Custard AI one charge at a time. Pure rules: what Custard AI may ask and what it is told.
 */
import { z } from "zod";
import { creditsFromUsd } from "@/lib/credit-units";
import type { FeeRule } from "./economics";

export const CREDIT_ACTIONS = ["balance", "spend", "refund"] as const;
export type CreditAction = (typeof CREDIT_ACTIONS)[number];
export const isCreditAction = (v: unknown): v is CreditAction => typeof v === "string" && (CREDIT_ACTIONS as readonly string[]).includes(v);

const workspace = z.string().uuid();
/** Names one charge on Custard AI's side; the same reference sent again is the same charge. */
const reference = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{7,99}$/);
/** Custard AI's own price for the use, in whole cents; at most $10,000 in one charge. */
const cents = z.number().int().min(1).max(1_000_000);
const usd = z.string().regex(/^usd$/i).optional();

export const BalanceInput = z.object({ workspace_id: workspace });
export const SpendInput = z.object({
  workspace_id: workspace, reference, amount_cents: cents, currency: usd,
  /** What was used ("voice", "chat"), kept beside the charge and never shown as a price. */
  what: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
});
export const RefundInput = z.object({ workspace_id: workspace, reference, amount_cents: cents, currency: usd });

const markupOf = (rule: FeeRule): number => {
  const m = Number(rule.cost_markup_pct ?? 0);
  return Number.isFinite(m) && m > 0 ? m : 0;
};

/**
 * How much Custard AI may still spend for a business, in its own cents: the Quarter balance less the rule's
 * markup, rounded down, so a charge of exactly this much is never refused. Nothing below zero.
 */
export function spendableCents(balanceUsd: unknown, rule: FeeRule): number {
  const units = Math.round(Number(balanceUsd) * 10_000);
  if (!Number.isFinite(units) || units <= 0) return 0;
  return Math.max(0, Math.floor(units / (100 * (1 + markupOf(rule) / 100)) + 1e-9));
}

/** What Custard AI is told about a business's credit: what it may spend, and the balance as the business sees it. */
export function creditAnswer(balanceUsd: unknown, rule: FeeRule) {
  const n = Number(balanceUsd), bal = Number.isFinite(n) ? n : 0;
  return { currency: "USD", available_cents: spendableCents(bal, rule), credits: `${bal < 0 ? "-" : ""}${creditsFromUsd(bal)}` };
}

export type SpendState = "spent" | "replayed" | "conflict" | "insufficient" | "invalid";
export type RefundState = "returned" | "replayed" | "unknown" | "too_much" | "invalid";
/** The answer for each outcome of a spend or a return. Only "spent", "returned" and their repeats mean money moved. */
export function outcome(state: unknown): { status: number; ok: boolean; error?: string } {
  switch (state) {
    case "spent": case "returned": case "replayed": return { status: 200, ok: true };
    case "insufficient": return { status: 402, ok: false, error: "insufficient_credit" };
    case "conflict": return { status: 409, ok: false, error: "reference_reused" };
    case "unknown": return { status: 404, ok: false, error: "unknown_reference" };
    case "too_much": return { status: 422, ok: false, error: "exceeds_charge" };
    case "invalid": return { status: 422, ok: false, error: "invalid_amount" };
    default: return { status: 503, ok: false, error: "unavailable" };
  }
}
