/** How old a signed alert may be before it is treated as a replay of something captured earlier. */
export const ALERT_MAX_AGE_SECONDS = 600;

/**
 * Whether the time inside a signed alert is recent. The time is part of what was signed, so it cannot be changed
 * without breaking the signature; an alert that is too old (or dated in the future) is refused even when its
 * signature is right. Accepts seconds or milliseconds.
 */
export function freshStamp(stamp: unknown, nowMs: number, maxAgeSeconds = ALERT_MAX_AGE_SECONDS): boolean {
  if (typeof stamp !== "string" || !/^\d{9,16}$/.test(stamp)) return false;
  const n = Number(stamp), seconds = n > 1e11 ? n / 1000 : n;
  return Math.abs(nowMs / 1000 - seconds) <= maxAgeSeconds;
}
