/**
 * "Tell Quarter": a business owner reports that something is wrong, from their dashboard, and Quarter's owner is
 * emailed straight away. Nothing else happens here: no ticket, no reply thread. A few an hour per business, so a
 * stuck button cannot flood the inbox.
 */
import * as React from "react";
import { QuarterProblemEmail, problemSubject } from "@/lib/email-templates/quarter-golive";
import { lagosDate } from "./credit-alert";
import { deliver } from "./credit-email.server";

const PER_HOUR = 5;
const origin = () => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");

export async function reportProblem(sb: any, partner: { id: string; name: string }, from: string | null, message: string) {
  const words = message.trim().slice(0, 1200);
  if (words.length < 5) return { ok: false as const, code: "too_short", message: "Tell us a little more about what's wrong." };
  const prefix = `quarter-problem-${partner.id}-`;
  const { count, error } = await sb.from("quarter_email_messages").select("id", { count: "exact", head: true }).like("reference", `${prefix}%`).gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  if (error) return { ok: false as const, code: "unavailable", message: "That could not be sent just now. Try again." };
  if ((count ?? 0) >= PER_HOUR) return { ok: false as const, code: "too_many", message: "We have your messages and we're on it. You can send more in a little while." };
  const now = new Date().toISOString();
  const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
  const data = { businessName: partner.name, from: from ?? "The owner", message: words, sentAt: lagosDate(now), url: `${origin()}/dashboard?partner=${partner.id}` };
  let told = false;
  try { told = await deliver(PARTNER_ALERT_RECIPIENT, partner.id, `${prefix}${Date.parse(now)}`, problemSubject(data), React.createElement(QuarterProblemEmail, data), "account"); } catch { told = false; }
  return told ? { ok: true as const } : { ok: false as const, code: "unavailable", message: "That could not be sent just now. Try again." };
}
