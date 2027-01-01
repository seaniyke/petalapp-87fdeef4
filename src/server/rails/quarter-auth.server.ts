/**
 * Makes Quarter's sign-up and password-reset links itself and sends them through Quarter's Resend sender. The
 * sign-in service is only asked for the one-time proof; it sends nothing.
 */
import * as React from "react";
import { render } from "@react-email/components";
import { QuarterAuthEmail, quarterAuthSubject } from "@/lib/email-templates/quarter-auth";
import { IDEA_MAX } from "@/lib/quarter-idea";
import { planFromBrief } from "@/lib/quarter-plan";
import { SETUP_PLACE, SETUP_START } from "@/lib/saved-progress";
import { AUTH_ALL_HOUR, AUTH_PER_ADDRESS_HOUR, AUTH_PER_VISITOR_HOUR, authLink, signUpRefusal, type AuthPage, type SignUpResult } from "./quarter-auth";

/** Takes this email's place under the hourly limits, or says no. A count that cannot be read sends nothing. */
async function reserve(sb: any, email: string, visitor: string | null, reference: string): Promise<boolean> {
  const { data, error } = await sb.rpc("quarter_auth_mail_reserve", {
    p_email: email, p_asked_by: visitor, p_reference: reference,
    p_per_address: AUTH_PER_ADDRESS_HOUR, p_per_visitor: AUTH_PER_VISITOR_HOUR, p_all: AUTH_ALL_HOUR,
  });
  return !error && data === true;
}

async function mail(type: "recovery" | "signup", to: string, origin: string, page: AuthPage, tokenHash: string, reference: string): Promise<boolean> {
  const element = React.createElement(QuarterAuthEmail, { type, url: authLink(origin, page, tokenHash) });
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  const { sendQuarterEmail } = await import("./quarter-resend.server");
  const sent = await sendQuarterEmail({ to, subject: quarterAuthSubject(type), html, text, reference, kind: "auth" });
  if (!sent.ok) console.error("[quarter-auth] email not sent", type, sent.code);
  return sent.ok;
}

/** Emails a reset link when the address has an account. The caller is told the same thing either way. */
export async function requestReset(sb: any, email: string, origin: string, visitor: string | null): Promise<void> {
  try {
    const reference = `quarter-recovery-${crypto.randomUUID()}`;
    if (!(await reserve(sb, email, visitor, reference))) return;
    const { data, error } = await sb.auth.admin.generateLink({ type: "recovery", email });
    const hash = data?.properties?.hashed_token;
    if (error || typeof hash !== "string" || !hash) return;
    await mail("recovery", email, origin, "reset-password", hash, reference);
  } catch (e) { console.error("[quarter-auth] reset failed", e instanceof Error ? e.name : "unknown"); }
}

/**
 * Keeps what a visitor typed on the front page against their new account, so it is waiting on whichever device
 * opens the confirmation email. Only ever for an account nobody has confirmed, and never a reason to fail a sign-up.
 */
async function keepIdea(sb: any, userId: string, idea: string): Promise<void> {
  try {
    const data = { ...SETUP_START, idea, path: planFromBrief(idea).kind === "existing" ? "embed" : "build" };
    await sb.from("quarter_saved_progress").upsert({ user_id: userId, place: SETUP_PLACE, data, updated_at: new Date().toISOString() }, { onConflict: "user_id,place" });
  } catch (e) { console.error("[quarter-auth] idea not kept", e instanceof Error ? e.name : "unknown"); }
}

/** Creates the account unconfirmed and emails its confirmation link. */
export async function signUp(sb: any, email: string, password: string, origin: string, visitor: string | null, idea: string | null = null): Promise<SignUpResult> {
  try {
    const reference = `quarter-signup-${crypto.randomUUID()}`;
    if (!(await reserve(sb, email, visitor, reference))) return { ok: false, code: "busy" };
    const { data, error } = await sb.auth.admin.generateLink({ type: "signup", email, password });
    if (error) return { ok: false, code: signUpRefusal((error as { code?: unknown }).code, (error as { message?: unknown }).message) };
    let hash = data?.properties?.hashed_token;
    if (typeof hash !== "string" || !hash) return { ok: false, code: "unavailable" };
    // A repeated signup must replace an unconfirmed account's old password. Issue the emailed proof LAST,
    // since setting the password invalidates the first proof (including on a newly created account).
    const user = data?.user;
    if (user?.id && !user.email_confirmed_at) {
      const { error: notSet } = await sb.auth.admin.updateUserById(user.id, { password });
      if (notSet) return { ok: false, code: signUpRefusal((notSet as { code?: unknown }).code, (notSet as { message?: unknown }).message) === "password" ? "password" : "unavailable" };
      const { data: final, error: notIssued } = await sb.auth.admin.generateLink({ type: "signup", email, password });
      hash = final?.properties?.hashed_token;
      if (notIssued || typeof hash !== "string" || !hash) return { ok: false, code: "unavailable" };
      const said = (idea ?? "").trim().slice(0, IDEA_MAX);
      if (said.length > 1) await keepIdea(sb, user.id, said);
    }
    return (await mail("signup", email, origin, "confirm-email", hash, reference)) ? { ok: true } : { ok: false, code: "unavailable" };
  } catch (e) {
    console.error("[quarter-auth] sign-up failed", e instanceof Error ? e.name : "unknown");
    return { ok: false, code: "unavailable" };
  }
}
