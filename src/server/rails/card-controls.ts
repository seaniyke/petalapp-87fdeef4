/**
 * Pure rules for what a naira card's holder or business can do with a card after it is made: where it works and
 * how much it may spend, why a payment was refused, reporting a payment, and closing the card for good.
 * Quarter never chooses a category or a limit for anyone: every value here is the caller's own.
 */
import { z } from "zod";
import { declineReason, explainDecline, merchantOf, purchaseOf, words } from "./card-events";

export const CONTROL_INTERVALS = ["per_authorization", "daily", "weekly", "monthly", "yearly", "all_time"] as const;
/** The largest limit a caller may write, in whole naira. A sanity bound, not a spending rule. */
export const MAX_LIMIT_NGN = 10_000_000;
const CHANNELS = ["atm", "pos", "web", "mobile"] as const;
type Channel = (typeof CHANNELS)[number];

const Mcc = z.string().regex(/^\d{4}$/, "a 4-digit merchant category code");
const Whole = z.string().regex(/^\d{1,8}(\.0{1,2})?$/, 'whole naira, e.g. "50000"').refine((v) => Number(v) > 0 && Number(v) <= MAX_LIMIT_NGN, `between 1 and ${MAX_LIMIT_NGN}`);
const Limit = z.object({ amount: Whole, interval: z.enum(CONTROL_INTERVALS), categories: z.array(Mcc).max(200).optional() }).strict();
const limitKey = (l: { interval: string; categories?: string[] | undefined }) => `${l.interval}:${[...(l.categories ?? [])].sort().join(",")}`;

/** A change to a card's controls. Only the parts given are replaced; the rest stay as they are on the card. */
export const CardControlsInput = z.object({
  channels: z.object({ atm: z.boolean(), pos: z.boolean(), web: z.boolean(), mobile: z.boolean() }).partial().strict().optional(),
  limits: z.array(Limit).max(12).optional(),
  allowed_categories: z.array(Mcc).max(1500).optional(),
  blocked_categories: z.array(Mcc).max(1500).optional(),
}).strict()
  .refine((b) => b.channels !== undefined || b.limits !== undefined || b.allowed_categories !== undefined || b.blocked_categories !== undefined, "Give at least one of channels, limits, allowed_categories or blocked_categories.")
  .refine((b) => !b.limits || new Set(b.limits.map(limitKey)).size === b.limits.length, { message: "Only one limit for each interval and category list.", path: ["limits"] });
export type CardControlsChange = z.infer<typeof CardControlsInput>;

export type CardControls = {
  channels: Record<Channel, boolean>;
  limits: { amount: string; interval: string; categories: string[] }[];
  allowed_categories: string[];
  blocked_categories: string[];
  /** False while the card has never been given controls and runs on the card maker's standard limits. */
  custom: boolean;
};

const codes = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^\d{4}$/.test(x)))] : []);

/** The controls a card has now, from the card maker's own card record. A card with none works everywhere. */
export function readControls(card: any): CardControls {
  const sc = card?.spendingControls, ch = sc?.channels ?? {};
  const limits = (Array.isArray(sc?.spendingLimits) ? sc.spendingLimits : [])
    .filter((l: any) => Number.isFinite(Number(l?.amount)) && Number(l.amount) > 0 && typeof l?.interval === "string")
    .map((l: any) => ({ amount: Number(l.amount).toFixed(2), interval: String(l.interval), categories: codes(l.categories) }));
  return {
    channels: { atm: ch.atm !== false, pos: ch.pos !== false, web: ch.web !== false, mobile: ch.mobile !== false },
    limits, allowed_categories: codes(sc?.allowedCategories), blocked_categories: codes(sc?.blockedCategories),
    custom: Boolean(sc && typeof sc === "object"),
  };
}

/** The card's controls after a change. An allow-list and a block-list together are refused: an allow-list already blocks everything else. */
export function mergeControls(now: CardControls, change: CardControlsChange): CardControls | { error: string } {
  const next: CardControls = {
    channels: { ...now.channels, ...Object.fromEntries(Object.entries(change.channels ?? {}).filter(([, v]) => typeof v === "boolean")) } as Record<Channel, boolean>,
    limits: change.limits ? change.limits.map((l) => ({ amount: Number(l.amount).toFixed(2), interval: l.interval, categories: l.categories ?? [] })) : now.limits,
    allowed_categories: change.allowed_categories ?? now.allowed_categories,
    blocked_categories: change.blocked_categories ?? now.blocked_categories,
    custom: true,
  };
  if (next.allowed_categories.length && next.blocked_categories.length) return { error: "A card has either allowed_categories or blocked_categories, not both. Send the other one as an empty list." };
  return next;
}

/** What the card maker is sent: the whole set, because it replaces the card's controls as one. */
export function sudoControlsPayload(c: CardControls) {
  return {
    channels: { ...c.channels }, allowedCategories: c.allowed_categories, blockedCategories: c.blocked_categories,
    spendingLimits: c.limits.map((l) => ({ amount: Math.round(Number(l.amount)), interval: l.interval, categories: l.categories })),
  };
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
export const idOf = (v: any): string | null => str(v) ?? str(v?._id);

/**
 * One request to pay with a card, approved or not: an allow-listed projection with the shop's amount only.
 * What an approved payment cost in fees is on the card's transactions, never here.
 */
export function cardAuthorization(o: any, card: { id: string; customer_id: string }) {
  const currency = (str(o?.currency) ?? "NGN").toLowerCase(), amount = purchaseOf(o), state = String(o?.status ?? "").toLowerCase();
  const status = o?.approved === true ? (state === "reversed" ? "reversed" : "approved") : state === "pending" ? "pending" : "declined";
  const reason = status === "declined" ? declineReason(o) : null;
  const method = str(o?.authorizationMethod);
  return {
    id: str(o?._id), card_id: card.id, customer_id: card.customer_id, status,
    amount: amount.toFixed(2), currency, merchant: merchantOf(o), channel: str(o?.transactionMetadata?.channel),
    method: method && /^[a-z_]{2,24}$/i.test(method) ? method.toLowerCase() : null,
    reason,
    explanation: reason ? explainDecline(amount, currency, reason) : status === "pending" ? `A payment of ${words(amount, currency)} is waiting for an answer.` : status === "reversed" ? `A payment of ${words(amount, currency)} was reversed.` : `A payment of ${words(amount, currency)} was approved.`,
    created_at: str(o?.createdAt),
  };
}

export const DISPUTE_REASONS = ["not_received", "fraudulent", "duplicate", "product_not_as_described", "service_not_as_described", "canceled", "other"] as const;
const Explanation = z.string().trim().min(10, "Say what went wrong in a sentence or two.").max(1000);
export const CardDisputeInput = z.object({ transaction_id: z.string().regex(/^[a-f0-9]{24}$/i, "the id of a card transaction"), reason: z.enum(DISPUTE_REASONS), explanation: Explanation }).strict();
export const CardDisputeUpdate = z.object({ reason: z.enum(DISPUTE_REASONS), explanation: Explanation }).strict();

/** Our own states while a report is on its way to the card maker. */
export const DISPUTE_UNSETTLED = ["sending", "unconfirmed"] as const;
/** The card maker's word for where a dispute stands, kept only when it is a plain word; otherwise "submitted". */
export function disputeStatus(v: unknown): string {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/[\s-]+/g, "_") : "";
  return /^[a-z_]{2,30}$/.test(s) && !(DISPUTE_UNSETTLED as readonly string[]).includes(s) ? s : "submitted";
}

/** A dispute as a business or customer sees it: never the card maker's own reference. */
export function publicDispute(row: any) {
  const unsettled = (DISPUTE_UNSETTLED as readonly string[]).includes(String(row?.status));
  return {
    id: row.id, card_id: row.card_id, customer_id: row.customer_id, transaction_id: row.sudo_transaction_id,
    reason: row.reason, explanation: row.explanation, status: unsettled ? "being_submitted" : String(row.status),
    created_at: row.created_at, updated_at: row.updated_at,
  };
}

/** The card maker said no outright, so nothing was filed or changed. A timeout, a busy answer or a fault is not a no. */
export function plainRefusal(r: { ok: boolean; status: number; data?: any }): boolean {
  const body = typeof r.data?.statusCode === "number" ? r.data.statusCode : null;
  const st = r.ok ? body : r.status;
  return st !== null && st >= 400 && st < 500 && st !== 408 && st !== 409 && st !== 429;
}

/** Card disputes must reach the card maker within a day of the payment. */
export const DISPUTE_WINDOW_HOURS = 24;
export function withinDisputeWindow(createdAt: unknown, now: number = Date.now()): boolean {
  const t = typeof createdAt === "string" ? Date.parse(createdAt) : NaN;
  return Number.isFinite(t) && now - t <= DISPUTE_WINDOW_HOURS * 3_600_000 && now - t >= -300_000;
}

/** The card maker closes a card only as lost or stolen, and a closed card never comes back. */
export const CardCloseInput = z.object({ reason: z.enum(["lost", "stolen"]) }).strict();
export const cardClosed = (status: unknown): boolean => ["canceled", "cancelled", "terminated"].includes(String(status ?? "").toLowerCase());
