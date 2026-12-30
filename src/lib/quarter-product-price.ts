/**
 * What a built product pays to go live (owner, 30 Dec 2026, replacing the four fixed steps of 21 Dec). Pure
 * rules, no I/O. The price starts at the floor and rises with the work the build took, a little at a time,
 * up to the cap; it always ends in 9.99. The database's `quarter_product_price_ok` accepts the same shape.
 */

/** The starting price: every product whose build took no more than `INCLUDED_WORK`. The phone app is included. */
export const PRICE_FLOOR = "199.99";
/** The most any product pays to go live, however much was built. */
export const PRICE_CAP = "2999.99";
/** Build work, in build credits, covered by the starting price. */
export const INCLUDED_WORK = 40;
/** Dollars added for each build credit of work beyond what the starting price covers. */
export const USD_PER_WORK = 3;

const FLOOR_TENS = 20, CAP_TENS = 300;

/** The go-live price for this much build work, or null when the work is not a real figure. */
export function productPrice(credits: unknown): string | null {
  const work = typeof credits === "number" ? credits : typeof credits === "string" && credits.trim() !== "" ? Number(credits) : Number.NaN;
  if (!Number.isFinite(work) || work < 0) return null;
  // Whole cents, so 40.01 never becomes 200.02999 and a ten is never crossed by rounding noise.
  const cents = FLOOR_TENS * 1000 + Math.round(Math.max(0, work - INCLUDED_WORK) * USD_PER_WORK * 100);
  const tens = Math.min(CAP_TENS, Math.max(FLOOR_TENS, Math.ceil(cents / 1000)));
  return (tens * 10 - 0.01).toFixed(2);
}

/** True for a price this rule can produce: text ending in 9.99, from the floor to the cap. */
export function isProductPrice(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{2,3}9\.99$/.test(v)) return false;
  const n = Number(v);
  return n >= Number(PRICE_FLOOR) && n <= Number(PRICE_CAP);
}
