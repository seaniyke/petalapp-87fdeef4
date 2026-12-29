/**
 * Quarter's account emails to a business owner — pure rules, no I/O: own address is live, a cash-out was sent,
 * a key was created or switched off, and the monthly statement. Each event is one email, named by a key built
 * from the event itself, so a second path seeing the same event sends nothing.
 */
import { nairaText } from "./credit-alert";

export const addressLiveKey = (partnerId: string, host: string) => `quarter-address-live-${partnerId}-${host.toLowerCase()}`;
/** A business asking to go live: one email per business, however many times its owner taps the button. */
export const goLiveKey = (partnerId: string) => `quarter-go-live-${partnerId}`;
/** A founder who already has a Custard AI account: Quarter's owner is told once per business, to pass it on. */
export const custardAccountKey = (partnerId: string) => `quarter-custard-account-${partnerId}`;
/** A rewards pool that ran low: one email per dip (a dip ends when money is added). */
export const rewardsLowKey = (partnerId: string, dip: string) => `quarter-rewards-low-${partnerId}-${dip}`;
export const cashOutKey = (payoutId: string) => `quarter-cashout-${payoutId}`;
export const cashOutFailedKey = (payoutId: string) => `quarter-cashout-failed-${payoutId}`;
/** Why a cash-out was not sent, in the owner's words, and what to do about it. Never the bank's own wording. */
export function cashOutFailure(details: unknown): { why: string; next: string } {
  const d = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
  if (d["reason"] === "account_lookup_failed") return { why: "The bank could not confirm your payout account.", next: "Check the account on your dashboard, then try again." };
  if (d["reason"] === "account_name_changed") return { why: "The name on your payout account no longer matches the one you registered.", next: "Save your payout account again on your dashboard, then try again." };
  if (d["reason"] === "bank_refused") return { why: "The bank refused the transfer.", next: "Try again in a little while. If it keeps happening, reply to this email." };
  return { why: "The bank did not complete the transfer.", next: "You can try again from your dashboard." };
}
export const keyChangeKey = (change: "created" | "off", keyId: string) => `quarter-key-${change}-${keyId}`;
export const statementKey = (partnerId: string, month: string) => `quarter-statement-${partnerId}-${month}`;

/** Lagos keeps one clock all year: an hour ahead of UTC. */
const LAGOS_MS = 3_600_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The month a statement sent at `now` covers: the Lagos calendar month that just ended. */
export function statementMonth(now: Date): { key: string; label: string; from: string; to: string } {
  const local = new Date(now.getTime() + LAGOS_MS);
  const y = local.getUTCFullYear(), m = local.getUTCMonth();
  const from = new Date(Date.UTC(y, m - 1, 1) - LAGOS_MS), to = new Date(Date.UTC(y, m, 1) - LAGOS_MS);
  const start = new Date(Date.UTC(y, m - 1, 1));
  return { key: `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}`, label: `${MONTHS[start.getUTCMonth()] ?? ""} ${start.getUTCFullYear()}`, from: from.toISOString(), to: to.toISOString() };
}

/** Statements go out in the first three Lagos days of a month, so a missed day is caught up and a late start sends nothing stale. */
export function statementDue(now: Date): boolean {
  return new Date(now.getTime() + LAGOS_MS).getUTCDate() <= 3;
}

type Line = { kind: string; currency: string; count: number; volume: string; earned: string };
/**
 * What the statement shows, from the month's naira lines; null when nothing went through, so no empty statement
 * is sent. The earned figure is the same sum the cash-out balance uses.
 */
export function statementFigures(lines: readonly Line[], label: (kind: string) => string) {
  const naira = lines.filter((l) => l.currency === "ngn" && l.count > 0);
  const count = naira.reduce((n, l) => n + l.count, 0);
  if (!count) return null;
  const kobo = (v: string) => Math.round(Number(v) * 100);
  const earned = naira.reduce((n, l) => n + kobo(l.earned), 0), volume = naira.reduce((n, l) => n + kobo(l.volume), 0);
  const top = [...naira].filter((l) => kobo(l.earned) > 0).sort((a, b) => kobo(b.earned) - kobo(a.earned)).slice(0, 4);
  return {
    earned: nairaText(earned / 100), volume: nairaText(volume / 100), payments: `${count.toLocaleString("en-NG")} ${count === 1 ? "payment" : "payments"}`,
    lines: top.map((l) => [label(l.kind), nairaText(l.earned)] as const),
  };
}
