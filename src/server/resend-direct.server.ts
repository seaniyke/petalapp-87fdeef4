/**
 * One email, sent now through Resend from one of the app's two verified senders. Used by every path that once
 * handed its email to a queue, so nothing leaves from another service.
 */
import { senderHeader, type MailBrand } from "./mail-sender";

export type DirectMail = { brand: MailBrand; fromName?: string | null; to: string; subject: string; html: string; text: string; replyTo?: string | null; reference: string };
export type DirectResult = { ok: true; id: string } | { ok: false; code: "not_configured" | "unreachable" | "refused"; status: number };

export async function sendDirect(m: DirectMail): Promise<DirectResult> {
  const key = process.env["RESEND_API_KEY"], from = senderHeader(m.brand, m.fromName, process.env);
  if (!key || !from) return { ok: false, code: "not_configured", status: 0 };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": m.reference.slice(0, 256) },
    body: JSON.stringify({ from, to: [m.to.trim().toLowerCase()], subject: m.subject, html: m.html, text: m.text, ...(m.replyTo ? { reply_to: m.replyTo } : {}), tags: [{ name: "system", value: m.brand }] }),
    signal: AbortSignal.timeout(7000),
  }).catch(() => null);
  if (!res) return { ok: false, code: "unreachable", status: 0 };
  const body = (await res.json().catch(() => ({}))) as { id?: unknown };
  if (!res.ok || typeof body.id !== "string") { console.warn("[mail] Resend refused", res.status); return { ok: false, code: "refused", status: res.status }; }
  return { ok: true, id: body.id };
}
