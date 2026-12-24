import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { fromHeader } from "./partner-email";
import { quarterUnsubscribeToken, replaceableBy } from "./quarter-email";

export type QuarterEmailKind = "auth" | "onboarding" | "marketing" | "billing" | "account";
export type QuarterEmailResult = { ok: true; id: string } | { ok: false; code: string; message: string };

type Send = {
  to: string;
  subject: string;
  html: string;
  text: string;
  reference: string;
  kind: QuarterEmailKind;
  partnerId?: string;
  campaignId?: string;
  /** Files sent with the email, each as base64. */
  attachments?: { filename: string; content: string }[];
};

function configuredSender(): string | null {
  const value = process.env["QUARTER_RESEND_FROM_ADDRESS"]?.trim() ?? "";
  return value || null;
}

function bareAddress(value: string): string {
  return value.match(/<([^>]+)>/)?.[1] ?? value;
}

export function quarterUnsubscribeLink(email: string): string {
  const secret = process.env["QUARTER_EMAIL_TOKEN_SECRET"];
  if (!secret) throw new Error("Quarter email signing is not configured");
  const origin = (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
  return `${origin}/quarter-unsubscribe?token=${encodeURIComponent(quarterUnsubscribeToken(email, secret))}`;
}

async function note(input: {
  recipient: string; kind: QuarterEmailKind; reference: string; status: "accepted" | "failed" | "suppressed";
  providerId?: string | null; error?: string | null; partnerId?: string; campaignId?: string;
}) {
  try {
    const { error } = await supabaseAdmin.from("quarter_email_messages").upsert({
      recipient: input.recipient.trim().toLowerCase(), kind: input.kind, reference: input.reference, status: input.status,
      provider_id: input.providerId ?? null, error_message: input.error?.slice(0, 500) ?? null,
      partner_id: input.partnerId ?? null, campaign_id: input.campaignId ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: "reference" });
    if (error) console.warn("[quarter-email] send record not saved", error.code ?? "unknown");
  } catch {
    // The provider's answer is authoritative: a logging fault must never trigger a second send.
    console.warn("[quarter-email] send record not saved");
  }
}

/** Sends Quarter's own mail through Resend. Marketing is refused unless suppression can be checked. */
export async function sendQuarterEmail(input: Send): Promise<QuarterEmailResult> {
  const recipient = input.to.trim().toLowerCase();
  const key = process.env["RESEND_API_KEY"], sender = configuredSender();
  if (!key || !sender) return { ok: false, code: "not_configured", message: "Quarter's Resend sender is not configured." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return { ok: false, code: "invalid_recipient", message: "The recipient address is not valid." };

  let headers: Record<string, string> | undefined;
  if (input.kind === "marketing") {
    const { data: blocked, error } = await supabaseAdmin.from("quarter_email_suppressions").select("email").eq("email", recipient).maybeSingle();
    if (error) return { ok: false, code: "suppression_unavailable", message: "Email preferences could not be checked. Nothing was sent." };
    if (blocked) {
      await note({ ...input, recipient, status: "suppressed" });
      return { ok: false, code: "suppressed", message: "This address has opted out of Quarter product updates." };
    }
    try {
      const link = quarterUnsubscribeLink(recipient);
      headers = { "List-Unsubscribe": `<${link}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
    } catch { return { ok: false, code: "not_configured", message: "The unsubscribe link could not be created. Nothing was sent." }; }
  }

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": input.reference.slice(0, 256) },
    body: JSON.stringify({
      from: fromHeader("Quarter", bareAddress(sender)), to: [recipient], subject: input.subject, html: input.html, text: input.text,
      reply_to: "hello@usequarter.com", ...(headers ? { headers } : {}), ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      tags: [{ name: "system", value: "quarter" }, { name: "kind", value: input.kind }],
    }),
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);

  if (!response) {
    await note({ ...input, recipient, status: "failed", error: "Resend could not be reached" });
    return { ok: false, code: "unreachable", message: "Resend could not be reached. Try again." };
  }
  const body = await response.json().catch(() => ({})) as { id?: unknown; message?: unknown; name?: unknown };
  if (!response.ok || typeof body.id !== "string") {
    const detail = typeof body.message === "string" ? body.message : typeof body.name === "string" ? body.name : `Resend ${response.status}`;
    await note({ ...input, recipient, status: "failed", error: detail });
    const senderDomain = bareAddress(sender).split("@")[1] || "the configured sender";
    const message = response.status === 403
      ? `Resend has not verified ${senderDomain} for this API key. Check the sender and Resend account, then try again.`
      : "Resend refused this email. Check the sender settings and try again.";
    return { ok: false, code: "provider_refused", message };
  }
  await note({ ...input, recipient, status: "accepted", providerId: body.id });
  return { ok: true, id: body.id };
}

/** Applies a verified Resend delivery event to Quarter's own send record and marketing suppression list. */
export async function recordQuarterEmailEvent(providerId: string, type: string, reason?: string): Promise<boolean> {
  const { data: message, error } = await supabaseAdmin.from("quarter_email_messages").select("id, recipient").eq("provider_id", providerId).maybeSingle();
  if (error || !message) return false;
  const status = type === "email.delivered" ? "delivered" : type === "email.bounced" ? "bounced" : type === "email.complained" ? "complained" : type === "email.sent" ? "accepted" : null;
  if (status) {
    const from = replaceableBy(status);
    const change = supabaseAdmin.from("quarter_email_messages").update({ status, error_message: reason?.slice(0, 500) ?? null, updated_at: new Date().toISOString() }).eq("id", message.id);
    // Checked in the database, in the same step as the write, so two events landing together cannot undo each other.
    const { error: saveError } = await (from ? change.in("status", from) : change);
    if (saveError) console.warn("[quarter-email] delivery state not saved", saveError.code ?? "unknown");
  }
  if (type === "email.bounced" || type === "email.complained") {
    const email = String(message.recipient).toLowerCase();
    await supabaseAdmin.from("quarter_email_suppressions").upsert({ email, reason: type === "email.bounced" ? "bounce" : "complaint" }, { onConflict: "email" });
    await supabaseAdmin.from("rails_partners").update({ marketing_opt_in: false, marketing_opted_at: null, updated_at: new Date().toISOString() }).eq("marketing_email", email);
  }
  return true;
}
