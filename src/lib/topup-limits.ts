/** Adding credit: the amounts offered, and the limits on an amount the business types itself. Shared by the page and the server. */
export const TOPUP_MIN_USD = 5, TOPUP_MAX_USD = 500;
export const TOPUP_PRESETS = [10, 20, 50, 100] as const;

/** The whole dollars a typed amount stands for, or null when it is not a whole number within the limits. */
export function topupAmount(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= TOPUP_MIN_USD && n <= TOPUP_MAX_USD ? n : null;
}
