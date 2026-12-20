/**
 * Makes Quarter's sign-up and password-reset links itself and sends them through Quarter's Resend sender. The
 * sign-in service is only asked for the one-time proof; it sends nothing.
 */
import * as React from "react";
import { render } from "@react-email/components";
import { QuarterAuthEmail, quarterAuthSubject } from "@/lib/email-templates/quarter-auth";
import { authLink, mayEmail, signUpRefusal, type AuthPage, type SignUpResult } from "./quarter-auth";

/** Whether another sign-in email may go to this address now. An unreadable count sends nothing. */
async function allowed(sb: any, email: string): Promise<boolean> {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  const count = (q: any) => q.eq("kind", "auth").gte("created_at", since);
  const [mine, all] = await Promise.all([
    count(sb.from("quarter_email_messages").select("id", { count: "exact", head: true }).eq("recipient", email)),
    count(sb.from("quarter_email_messages").select("id", { count: "exact", head: true })),
  ]);
  if (mine.error || all.error) return false;
  return mayEmail(mine.count ?? 0, all.count ?? 0);
}

async function mail(type: "recovery" | "signup", to: string, origin: string, page: AuthPage, tokenHash: string): Promise<boolean> {
  const element = React.createElement(QuarterAuthEmail, { type, url: authLink(origin, page, tokenHash) });
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  const { sendQuarterEmail } = await import("./quarter-resend.server");
  const sent = await sendQuarterEmail({ to, subject: quarterAuthSubject(type), html, text, reference: `quarter-${type}-${crypto.randomUUID()}`, kind: "auth" });
  if (!sent.ok) console.error("[quarter-auth] email not sent", type, sent.code);
  return sent.ok;
}

/** Emails a reset link when the address has an account. The caller is told the same thing either way. */
export async function requestReset(sb: any, email: string, origin: string): Promise<void> {
  try {
    if (!(await allowed(sb, email))) return;
    const { data, error } = await sb.auth.admin.generateLink({ type: "recovery", email });
    const hash = data?.properties?.hashed_token;
    if (error || typeof hash !== "string" || !hash) return;
    await mail("recovery", email, origin, "reset-password", hash);
  } catch (e) { console.error("[quarter-auth] reset failed", e instanceof Error ? e.name : "unknown"); }
}

/** Creates the account unconfirmed and emails its confirmation link. */
export async function signUp(sb: any, email: string, password: string, origin: string): Promise<SignUpResult> {
  try {
    if (!(await allowed(sb, email))) return { ok: false, code: "busy" };
    const { data, error } = await sb.auth.admin.generateLink({ type: "signup", email, password });
    if (error) return { ok: false, code: signUpRefusal((error as { code?: unknown }).code, (error as { message?: unknown }).message) };
    const hash = data?.properties?.hashed_token;
    if (typeof hash !== "string" || !hash) return { ok: false, code: "unavailable" };
    return (await mail("signup", email, origin, "confirm-email", hash)) ? { ok: true } : { ok: false, code: "unavailable" };
  } catch (e) {
    console.error("[quarter-auth] sign-up failed", e instanceof Error ? e.name : "unknown");
    return { ok: false, code: "unavailable" };
  }
}
