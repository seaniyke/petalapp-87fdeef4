import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** Quarter auth is recognised by the dashboard/recovery return address, never by the recipient. */
export function isQuarterAuthUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  try {
    const confirmation = new URL(raw);
    const redirected = confirmation.searchParams.get("redirect_to");
    if (!redirected) return false;
    const target = new URL(redirected);
    const path = target.pathname.replace(/\/+$/, "") || "/";
    return path === "/dashboard" || path === "/reset-password";
  } catch {
    return false;
  }
}

const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,24}$/i;
function cleanEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  return email.length <= 200 && EMAIL.test(email) ? email : null;
}

/** A signed, non-expiring marketing opt-out link. The address is not secret; the signature prevents forgery. */
export function quarterUnsubscribeToken(email: string, secret: string): string {
  const clean = cleanEmail(email);
  if (!clean || !secret) throw new Error("A valid email and signing secret are required");
  const payload = Buffer.from(clean, "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

/** Returns the signed address, or null for a changed, malformed or wrongly signed link. */
export function quarterUnsubscribeEmail(token: string, secret: string): string | null {
  if (!secret || token.length > 1000) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let actual: Buffer;
  try { actual = Buffer.from(signature, "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try { return cleanEmail(Buffer.from(payload, "base64url").toString("utf8")); } catch { return null; }
}

export function campaignUrl(value: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) return null;
    return url.toString();
  } catch { return null; }
}

export const CampaignInput = z.object({
  subject: z.string().trim().min(3, "Enter a subject").max(140, "Keep the subject under 140 characters"),
  body_text: z.string().trim().min(10, "Write the update first").max(5000, "Keep the update under 5,000 characters"),
  link_url: z.string().trim().max(500).default(""),
  link_label: z.string().trim().max(40).default(""),
}).superRefine((value, ctx) => {
  if (value.link_url && !campaignUrl(value.link_url)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["link_url"], message: "Use a full https address" });
  if (value.link_url && value.link_label.length < 2) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["link_label"], message: "Name the button" });
});

/** One recipient per address; suppressed addresses are counted and never sent to. */
export function campaignAudience<T extends { id: string; marketing_email: string | null }>(
  rows: readonly T[],
  suppressed: ReadonlySet<string>,
): { recipients: (T & { marketing_email: string })[]; suppressed: number } {
  const seen = new Set<string>();
  const recipients: (T & { marketing_email: string })[] = [];
  let blocked = 0;
  for (const row of rows) {
    const email = cleanEmail(row.marketing_email ?? "");
    if (!email || seen.has(email)) continue;
    seen.add(email);
    if (suppressed.has(email)) { blocked += 1; continue; }
    recipients.push({ ...row, marketing_email: email });
  }
  return { recipients, suppressed: blocked };
}

/**
 * The states a delivery event may replace. Events arrive in any order, so a record only moves forward:
 * "sent" never undoes delivered, bounced or complained, and "delivered" never undoes a bounce or a complaint.
 */
export function replaceableBy(status: "accepted" | "delivered" | "bounced" | "complained"): string[] | null {
  if (status === "accepted") return ["accepted", "failed"];
  if (status === "delivered") return ["accepted", "failed", "delivered"];
  return null;
}
