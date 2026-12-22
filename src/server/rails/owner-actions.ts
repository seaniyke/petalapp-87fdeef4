/**
 * What Quarter's owner may change across businesses and customers, as pure rules: which requests a customer on
 * hold may not make, and how a business moves between live, test mode and switched off. No I/O.
 */
import { z } from "zod";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const HELD_REFUSAL = "This customer's account is on hold. Nothing was sent.";

/**
 * A customer on hold can still be looked at and can still receive money. Anything that changes something for
 * them, and anything that shows a card's full details, is refused.
 */
export function holdApplies(method: string, seg: readonly string[]): boolean {
  // A customer on hold can still write to the business's team: a message moves nothing.
  if (seg[0] === "customers" && seg[2] === "support") return false;
  if (method !== "GET") return true;
  return seg[0] === "cards" && seg.length === 3 && (seg[2] === "secure" || seg[2] === "token");
}

/** The customer a request acts for: named in the address, or as `customer_id` in what was sent. Never the receiver. */
export function actingCustomer(seg: readonly string[], sent: unknown): string | null {
  const named = seg[0] === "customers" ? seg[1] : (sent as { customer_id?: unknown } | null)?.customer_id;
  return typeof named === "string" && UUID.test(named) ? named : null;
}

/** The card a request names, whose customer must be looked up. */
export function actingCard(seg: readonly string[]): string | null {
  const id = seg[0] === "cards" ? seg[1] : null;
  return typeof id === "string" && UUID.test(id) ? id : null;
}

export const BUSINESS_STATUSES = ["active", "testing", "suspended"] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];
export const BusinessChange = z.object({
  status: z.enum(BUSINESS_STATUSES).optional(),
  revenue_share_pct: z.number().min(0).max(100).optional(),
}).strict();

export type BusinessMove = { ok: true; patch: { status?: BusinessStatus; revenue_share_pct?: number }; wentLive: boolean } | { ok: false; code: string; message: string };
/**
 * What a change does to a business. A business leaving test mode for real money must be given its share in the
 * same step; asking for what it already has changes nothing.
 */
export function businessMove(now: { status: string; revenue_share_pct: number }, input: unknown): BusinessMove {
  const parsed = BusinessChange.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid", message: "Enter a share from 0 to 100." };
  const want = parsed.data, patch: { status?: BusinessStatus; revenue_share_pct?: number } = {};
  if (want.status && want.status !== now.status) patch.status = want.status;
  if (want.revenue_share_pct !== undefined && want.revenue_share_pct !== now.revenue_share_pct) patch.revenue_share_pct = want.revenue_share_pct;
  const wentLive = patch.status === "active" && now.status === "testing";
  if (wentLive && want.revenue_share_pct === undefined) return { ok: false, code: "share_needed", message: "Enter the share of fees this business keeps before it goes live." };
  if (!patch.status && patch.revenue_share_pct === undefined) return { ok: false, code: "no_change", message: "Nothing to change." };
  return { ok: true, patch, wentLive };
}
