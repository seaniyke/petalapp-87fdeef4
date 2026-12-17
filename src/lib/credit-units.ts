/**
 * Credits: the unit a business sees. Credit is bought in dollars and kept in dollars; one dollar is shown as
 * CREDITS_PER_USD credits. Shared by the pages and the server so both always show the same number.
 */
export const CREDITS_PER_USD = 10;

/** Dollars as credits, to two places ("0.66"). Always positive: the caller says whether it was added, used or owed. */
export function creditsFromUsd(usd: unknown): string {
  const n = Math.abs(Number(usd ?? 0));
  return Number.isFinite(n) ? (Math.round(n * CREDITS_PER_USD * 100 + 1e-7) / 100).toFixed(2) : "0.00";
}

/** Whole credits a whole-dollar purchase delivers. */
export const creditsForPurchase = (usd: number): number => Math.round(usd * CREDITS_PER_USD);

/** "1,250" or "211.80": credits with thousands separators, dropping ".00". */
export function showCredits(credits: unknown): string {
  const n = Number(credits ?? 0);
  if (!Number.isFinite(n)) return "0";
  const [whole = "0", part = "00"] = Math.abs(n).toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return part === "00" ? grouped : `${grouped}.${part}`;
}
