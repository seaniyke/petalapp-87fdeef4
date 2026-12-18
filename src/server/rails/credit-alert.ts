/**
 * Credit emails — pure rules, no I/O. A business owner gets one receipt per paid top-up, and one notice each
 * time the balance dips: "low" under CREDIT_LOW_USD, "out" at zero or below. A dip is named by the last line
 * that added credit, so buying credit re-arms the notices and nothing is sent twice for the same dip.
 */
import { creditsFromUsd, showCredits } from "@/lib/credit-units";

/** Dollars of credit under which the "running low" notice goes out (10 credits). */
export const CREDIT_LOW_USD = 1;
export type CreditLevel = "low" | "out";

export function creditLevel(balanceUsd: unknown): CreditLevel | null {
  const n = Number(balanceUsd);
  if (balanceUsd == null || balanceUsd === "" || !Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  if (cents <= 0) return "out";
  return cents < CREDIT_LOW_USD * 100 ? "low" : null;
}

/** Whether this level's notice is still due in this dip. "Out" replaces "low": once it went, "low" is not sent after it. */
export function noticeDue(level: CreditLevel, sent: { low: boolean; out: boolean }): boolean {
  return level === "out" ? !sent.out : !sent.low && !sent.out;
}

export const creditNoticeKey = (level: CreditLevel, partnerId: string, dipId: string) => `quarter-credit-${level}-${partnerId}-${dipId}`;
export const creditReceiptKey = (topupId: string) => `quarter-credit-topup-${topupId}`;

/** The figures the notice shows, in credits: what is left (never below zero) and what is owed. */
export function noticeFigures(balanceUsd: unknown) {
  const n = Number(balanceUsd ?? 0), cents = Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
  return { left: showCredits(cents > 0 ? creditsFromUsd(cents) : 0), owed: showCredits(cents < 0 ? creditsFromUsd(cents) : 0) };
}

/** "₦76,400.00" */
export function nairaText(value: unknown): string {
  const n = Number(value ?? 0);
  const [whole = "0", part = "00"] = (Number.isFinite(n) ? Math.abs(n) : 0).toFixed(2).split(".");
  return `₦${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${part}`;
}

/** "18 Dec 2026, 13:31 (Lagos time)" */
export function lagosDate(iso: unknown): string {
  const d = new Date(typeof iso === "string" ? iso : Date.now());
  const at = Number.isNaN(d.getTime()) ? new Date() : d;
  const text = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  return `${text} (Lagos time)`;
}

/** A short reference the owner can quote, from the top-up's own id. */
export const receiptReference = (topupId: string) => `QTR-${topupId.replace(/-/g, "").slice(0, 10).toUpperCase()}`;
