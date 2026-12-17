/**
 * Sending through a business's own Resend account. Used first for emails to that business's customers; when it
 * is not set up, or Resend refuses, the caller falls back to Quarter's own sender so a customer is never left
 * without their code.
 */
import { EmailSenderInput, fromHeader, refusalReason } from "./partner-email";
import type { Fail } from "./console.server";

type Mail = { to: string; subject: string; html: string; text: string; replyTo?: string | null; reference: string };
export type OwnSender = { name: string; sender_name?: string | null; email_from?: string | null; email_key?: string | null };

async function post(key: string, from: string, m: Mail): Promise<{ ok: boolean; status: number; body: unknown }> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "Idempotency-Key": m.reference.slice(0, 256) },
    body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text, ...(m.replyTo ? { reply_to: m.replyTo } : {}) }),
  }).catch(() => null);
  if (!res) return { ok: false, status: 0, body: null };
  let body: unknown = null;
  try { body = await res.json(); } catch { /* an empty answer */ }
  return { ok: res.ok, status: res.status, body };
}

/** Whether this business has its own sender set up. */
export const hasOwnSender = (p: OwnSender): boolean => Boolean(p.email_from && p.email_key);

/** Sends one email through the business's own account, and gives Resend's reference for it. Not ok when it has none, or when Resend refused. */
export async function sendOwn(p: OwnSender, m: Mail): Promise<{ ok: boolean; id: string | null }> {
  if (!p.email_from || !p.email_key) return { ok: false, id: null };
  const { decryptSecret } = await import("@/server/secrets/crypto.server");
  const key = decryptSecret(p.email_key);
  if (!key) return { ok: false, id: null };
  const r = await post(key, fromHeader(p.sender_name || p.name, p.email_from), m);
  if (!r.ok) console.warn("[partner-email] own sender refused", r.status);
  const id = (r.body as { id?: unknown } | null)?.id;
  return { ok: r.ok, id: typeof id === "string" ? id.slice(0, 80) : null };
}

/**
 * Saves a business's own sender. The address and key are proven first by sending a test email to the owner; if
 * Resend refuses, nothing is saved.
 */
export async function saveSender(sb: any, partner: { id: string; name: string; sender_name?: string | null }, ownerEmail: string | null, input: unknown): Promise<Fail | { ok: true; from: string; sent_to: string }> {
  const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
  const parsed = EmailSenderInput.safeParse(input);
  if (!parsed.success) return fail("invalid_sender", `Enter ${parsed.error.issues[0]?.message ?? "a valid address and key"}.`);
  if (!ownerEmail) return fail("no_owner_email", "Your sign-in has no email address to send the test to.");
  const { encryptSecret, decryptSecret } = await import("@/server/secrets/crypto.server");
  let key = parsed.data.key ?? null;
  if (!key) {
    const { data: cur } = await sb.from("rails_partners").select("email_key").eq("id", partner.id).maybeSingle();
    key = typeof cur?.email_key === "string" ? decryptSecret(cur.email_key) : null;
    if (!key) return fail("key_needed", "Paste your Resend key.");
  }
  const name = partner.sender_name || partner.name;
  const r = await post(key, fromHeader(name, parsed.data.from), {
    to: ownerEmail, subject: `${name}: your email sender is connected`, reference: `qsender-${partner.id}-${Date.now()}`,
    text: `This is a test from Quarter. Emails to ${name}'s customers will now come from ${parsed.data.from}.`,
    html: `<p>This is a test from Quarter.</p><p>Emails to ${name.replace(/[<>&]/g, "")}'s customers will now come from <strong>${parsed.data.from.replace(/[<>&]/g, "")}</strong>.</p>`,
  });
  if (!r.ok) return fail("sender_refused", r.status === 0 ? "Resend could not be reached. Try again in a moment." : refusalReason(r.status, r.body));
  const { error } = await sb.from("rails_partners").update({ email_from: parsed.data.from, email_key: encryptSecret(key), updated_at: new Date().toISOString() }).eq("id", partner.id);
  if (error) return fail("not_saved", "The sender could not be saved. Try again.");
  return { ok: true, from: parsed.data.from, sent_to: ownerEmail };
}

/** Goes back to Quarter's own sender and forgets the key. */
export async function removeSender(sb: any, partnerId: string): Promise<Fail | { ok: true }> {
  const { error } = await sb.from("rails_partners").update({ email_from: null, email_key: null, updated_at: new Date().toISOString() }).eq("id", partnerId);
  return error ? { ok: false, code: "not_saved", message: "The sender could not be removed. Try again." } : { ok: true };
}
