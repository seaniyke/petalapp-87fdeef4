/**
 * What a business may be told about the emails sent to its customers: whether one went out and through which
 * sender. Never the code or the email's text. Pure rules only; reading and writing are in email-log.server.ts.
 */
import type { Figures } from "@/lib/guide-bridge";

export type MailRow = { kind: string; sender: "own" | "quarter"; accepted: boolean; provider_id: string | null; created_at: string };
/** The words an email's state is told in. `sent`: handed to the mail service; `waiting`: still queued. */
export type MailState = "sent" | "delivered" | "bounced" | "complained" | "failed" | "waiting";

const KIND: Record<string, string> = { sign_in: "sign-in code", pin: "PIN code", sign_up: "sign-up code", money_in: "money-in alert", money_out: "money-out alert", bill: "bill receipt", card: "card alert", pin_changed: "PIN-changed alert", card_spend: "card payment alert", card_declined: "declined-card alert", money_back: "payment-not-completed alert", dollar: "dollar alert", crypto: "crypto receipt", identity: "identity result" };
/** Quarter's own sender: the newest line of its send record for one email. */
const QUARTER: Record<string, MailState> = { sent: "sent", pending: "waiting", bounced: "bounced", complained: "complained", failed: "failed", dlq: "failed", suppressed: "failed" };
/** A business's own Resend account: the last thing Resend recorded for one email. */
const RESEND: Record<string, MailState> = { delivered: "delivered", bounced: "bounced", complained: "complained", failed: "failed", canceled: "failed", sent: "sent", queued: "waiting", scheduled: "waiting", delivery_delayed: "waiting" };

/** How one email ended. `known` is what its sender last said about it, when that could be read. */
export function mailState(row: Pick<MailRow, "sender" | "accepted">, known: string | null): MailState {
  if (!row.accepted) return "failed";
  // No record to read: the sender accepted it and nothing more is known.
  if (!known) return "sent";
  return (row.sender === "own" ? RESEND : QUARTER)[known] ?? "sent";
}

const stamp = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
/** The latest email to one address. */
export function oneMailFigures(email: string, row: MailRow | null, state: MailState | null): Figures {
  if (!row || !state) return { screen: "email", matches: 0, email, note: "No email to this address is on record." };
  return { screen: "email", matches: 1, email, last_email: KIND[row.kind] ?? row.kind, email_status: state, sent_at: stamp(row.created_at), sender: row.sender };
}

/** Every email in a period. The rate is the share that went out, of all that were tried. */
export function mailTotals(states: readonly MailState[], period: string, sender: "own" | "quarter", more: boolean): Figures {
  const n = (...s: MailState[]) => states.filter((x) => s.includes(x)).length;
  const out = n("sent", "delivered");
  return {
    screen: "email", period, sender, count: states.length, sent: out, failed: n("failed"), bounced: n("bounced", "complained"), waiting: n("waiting"),
    ...(states.length ? { delivery_rate: `${Math.round((out / states.length) * 1000) / 10}%` } : {}), ...(more ? { more: "yes" } : {}),
  };
}
