/** Adding credit: the amounts offered, and the limits on an amount the business types itself. Shared by the page and the server. */
export const TOPUP_MIN_USD = 20, TOPUP_MAX_USD = 5000;
export const TOPUP_PRESETS = [20, 50, 100, 200] as const;

/** The whole dollars a typed amount stands for, or null when it is not a whole number within the limits. */
export function topupAmount(text: string): number | null {
  const t = text.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= TOPUP_MIN_USD && n <= TOPUP_MAX_USD ? n : null;
}

/** A naira amount as a banking app takes it when pasted: digits only, kobo kept only when there are any. */
export function amountToPaste(naira: string): string {
  const [whole = "0", kobo = ""] = naira.replace(/[^\d.]/g, "").split(".");
  const k = kobo.padEnd(2, "0").slice(0, 2);
  return k === "00" ? String(Number(whole)) : `${String(Number(whole))}.${k}`;
}

/** Time left on the payment account as m:ss ("0:00" once it has closed, "" when the closing time is unknown). */
export function timeLeft(expiresAt: string | null, now: number): string {
  const end = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(end)) return "";
  const s = Math.max(0, Math.floor((end - now) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** How often the bank is asked about a payment: quickly for three minutes after the owner says it was sent, steadily otherwise. */
export const TOPUP_POLL_MS = 5000, TOPUP_POLL_SENT_MS = 2500, TOPUP_POLL_SENT_FOR_MS = 180_000;
export function topupPollMs(sentAt: number | null, now: number): number {
  return sentAt !== null && now - sentAt < TOPUP_POLL_SENT_FOR_MS ? TOPUP_POLL_SENT_MS : TOPUP_POLL_MS;
}
