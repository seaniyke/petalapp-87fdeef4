/**
 * Going live, as pure rules shared by the page and the server: what a business tells Quarter in its application,
 * where a review stands, and what approval leads to. No I/O.
 *
 * A business builds and tests without paying. "Go live" opens the application; Quarter reviews it within
 * REVIEW_HOURS while the business keeps testing. On approval a ready-made bank goes live free, and a built
 * product gets an invoice and goes live the moment it is paid (owner decisions, 22 Dec 2026).
 */
import { z } from "zod";

/** The longest a review takes, as every screen and email promises it. */
export const REVIEW_HOURS = 48;

export const STATUSES = ["draft", "submitted", "changes", "approved", "declined"] as const;
export type GoLiveStatus = (typeof STATUSES)[number];

export const CUSTOMER_BANDS = ["under_100", "100_1000", "1000_10000", "over_10000"] as const;
export type CustomerBand = (typeof CUSTOMER_BANDS)[number];
export const BAND_WORDS: Record<CustomerBand, string> = { under_100: "Under 100", "100_1000": "100 to 1,000", "1000_10000": "1,000 to 10,000", over_10000: "More than 10,000" };

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
/** A full application, as it must be to send. */
export const Answers = z.object({
  legal_name: text(2, 120),
  reg_number: z.string().trim().regex(/^[A-Za-z]{0,3}[\s-]?\d{4,10}$/),
  about: text(10, 600),
  address_line: text(3, 160),
  city: text(2, 80),
  state: text(2, 80),
  director_name: text(3, 120),
  phone: z.string().trim().regex(/^\+?\d[\d\s]{7,16}$/),
  customers: z.enum(CUSTOMER_BANDS),
  website: z.string().trim().max(200).optional(),
  confirmed: z.literal(true),
});
export type GoLiveAnswers = z.infer<typeof Answers>;
export type AnswerKey = keyof GoLiveAnswers;
export type Draft = Partial<Record<Exclude<AnswerKey, "confirmed">, string>> & { confirmed?: boolean };

const KEYS = ["legal_name", "reg_number", "about", "address_line", "city", "state", "director_name", "phone", "customers", "website"] as const;
/** What was typed so far, kept as it is: only known answers, trimmed to a safe length. Nothing is judged yet. */
export function cleanDraft(input: unknown): Draft {
  const from = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const out: Draft = {};
  for (const key of KEYS) {
    const value = from[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, 600);
  }
  if (from["confirmed"] === true) out.confirmed = true;
  return out;
}

/** The questions, in the order they are asked, and the answers each one fills. */
export const QUESTIONS = [
  { id: "name", keys: ["legal_name"] },
  { id: "number", keys: ["reg_number"] },
  { id: "about", keys: ["about"] },
  { id: "place", keys: ["address_line", "city", "state"] },
  { id: "person", keys: ["director_name", "phone"] },
  { id: "customers", keys: ["customers"] },
  { id: "website", keys: ["website"] },
] as const satisfies ReadonlyArray<{ id: string; keys: ReadonlyArray<Exclude<AnswerKey, "confirmed">> }>;
export type QuestionId = (typeof QUESTIONS)[number]["id"];

/** Whether one question is answered well enough to move on. */
export function answered(id: QuestionId, draft: Draft): boolean {
  const q = QUESTIONS.find((x) => x.id === id);
  if (!q) return false;
  return q.keys.every((key) => Answers.shape[key].safeParse(draft[key]).success);
}

/** The first question still to answer, or null when the application is ready to send. */
export function firstOpen(draft: Draft): QuestionId | null {
  return QUESTIONS.find((q) => !answered(q.id, draft))?.id ?? null;
}

export const PRODUCT_PRICES = ["199.99", "499.99", "999.99", "1999.99"] as const;
/**
 * What approving a business leads to. A ready-made bank goes live free; a built product that is ready and not
 * yet paid is invoiced at its own price; one still being built cannot be approved yet.
 */
export function approvalOutcome(product: { state?: unknown; price_usd?: unknown; paid_at?: unknown } | null | undefined): { kind: "free" } | { kind: "invoice"; amount: string } | { kind: "wait" } {
  if (!product || (typeof product.paid_at === "string" && product.paid_at)) return { kind: "free" };
  const price = PRODUCT_PRICES.find((p) => p === product.price_usd);
  return product.state === "ready" && price ? { kind: "invoice", amount: price } : { kind: "wait" };
}

/** Whole dollars to send by bank transfer so the business's credit covers an invoice. Zero when it already does. */
export function shortfallUsd(amount: unknown, balance: unknown): number {
  const need = Math.round(Number(amount) * 100), have = Math.round(Number(balance) * 100);
  if (!Number.isFinite(need) || need <= 0) return 0;
  // Credit that is owed is added on, so the transfer shown is always enough to pay the invoice.
  const gap = need - (Number.isFinite(have) ? have : 0);
  return gap <= 0 ? 0 : Math.ceil(gap / 100);
}

/** An amount in dollars as an invoice shows it: "$1,999.99". */
export function usd(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "$0.00";
}

export const invoiceFile = (number: string) => `Quarter-Invoice-${number.replace(/[^A-Za-z0-9-]/g, "")}.pdf`;
