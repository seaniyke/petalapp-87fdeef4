/**
 * Going live: what a business pays to put its bank on its own web address, and how many customer accounts its
 * bank may open while it is still only a preview on Quarter's own address. Pure rules, no I/O.
 *
 * The ready-made bank on Quarter's own address goes live without a charge once Quarter approves the business.
 * Putting it on the business's own address costs credit, and the domain's own price is always separate — never
 * one flat price that quietly includes the domain.
 */
import { PRICE_STEPS } from "./product";

/**
 * What Quarter charges, in credit, to put a ready-made bank on the business's own domain name: the starting
 * price, the same as a built product's first step (owner, 22 Dec 2026, replacing $39.99). The database's
 * `settle_quarter_launch` holds the same figure and refuses any other.
 */
export const LAUNCH_FEE_USD: string = PRICE_STEPS[0];

/**
 * What going live costs this business: the ready-made bank pays the own-address fee, and a business whose own
 * product was built pays that product's price step instead (fixed when it became ready), never both.
 */
export function launchFeeFor(product: { state?: unknown; price_usd?: unknown } | null | undefined): string | null {
  if (!product) return LAUNCH_FEE_USD;
  return product.state === "ready" && PRICE_STEPS.some((price) => price === product.price_usd) ? String(product.price_usd) : null;
}

/** Customer accounts a business's bank may open while it is still a preview on Quarter's own address. */
export const PREVIEW_CUSTOMER_LIMIT = 10;

/** A business still in test mode is a preview: its bank sits on Quarter's own address and has no real money behind it. */
export const isPreview = (status: unknown): boolean => status === "testing";

/** How many more customer accounts a preview bank may open. Null when the business is live and has no cap. */
export function previewSlots(status: unknown, customers: unknown, limit = PREVIEW_CUSTOMER_LIMIT): number | null {
  if (!isPreview(status)) return null;
  const have = typeof customers === "number" && Number.isFinite(customers) ? Math.max(0, Math.floor(customers)) : 0;
  return Math.max(0, limit - have);
}

/** Whether a preview bank may open one more customer account. A live business always may. */
export function mayOpenCustomer(status: unknown, customers: unknown, limit = PREVIEW_CUSTOMER_LIMIT): boolean {
  const slots = previewSlots(status, customers, limit);
  return slots === null || slots > 0;
}

/** The launch charge's identity: one per business, ever. */
export const launchRef = (partnerId: string) => `launch:${partnerId}`;

/** Whether a business has paid to put its bank on its own web address. */
export const launchPaid = (partner: { launch_paid_at?: unknown }): boolean =>
  typeof partner.launch_paid_at === "string" && partner.launch_paid_at.length > 0;

/** The launch fee as the business sees it: the credit it costs, with the domain's own price named as separate. */
export function launchFeeWords(fee = LAUNCH_FEE_USD): string {
  return `$${fee} in credit, plus the domain's own price`;
}
