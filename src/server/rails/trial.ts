/** One clock for unpaid built products. Existing standalone banks are not trials. */
export const TRIAL_DAYS = 14;
export const TRIAL_CUSTOMERS = 10;
export type TrialRow = { paid_at?: string | null; trial_started_at?: string | null };
export function trialOf(row: TrialRow | null, now = Date.now()) {
  if (!row || row.paid_at) return { state: "paid" as const, expires_at: null, days_left: null };
  const start = Date.parse(row.trial_started_at ?? "");
  if (!Number.isFinite(start)) return { state: "waiting" as const, expires_at: null, days_left: null };
  const end = start + TRIAL_DAYS * 86_400_000;
  return { state: now >= end ? "expired" as const : "active" as const, expires_at: new Date(end).toISOString(), days_left: Math.max(0, Math.ceil((end - now) / 86_400_000)) };
}
export function trialNotice(row: TrialRow & { trial_warning_at?: string | null; trial_expired_notice_at?: string | null }, now = Date.now()): "warning" | "expired" | null {
  const trial = trialOf(row, now);
  if (trial.state === "expired") return row.trial_expired_notice_at ? null : "expired";
  return trial.state === "active" && trial.days_left !== null && trial.days_left <= 2 && !row.trial_warning_at ? "warning" : null;
}
export function previewRefusal(row: TrialRow | null, count: number, now = Date.now()): "trial_expired" | "preview_full" | null {
  if (!row || row.paid_at) return null;
  if (trialOf(row, now).state === "expired") return "trial_expired";
  return count >= TRIAL_CUSTOMERS ? "preview_full" : null;
}
