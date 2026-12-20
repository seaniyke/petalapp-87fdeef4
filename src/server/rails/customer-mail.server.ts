/**
 * One email to one of a business's customers, under the business's name. The business's own email account is
 * tried first; Quarter's sender is the fallback, so the email goes out either way. What went out is noted
 * (sender, accepted or not, the sender's reference), never a code or the email's text.
 */
import { brandLogo } from "./hosted";
import { replyAddress, senderName } from "./bank";
import { DEFAULT_PUBLIC_ORIGIN, isPrivateHost } from "@/server/public-origin";

export type MailSender = { id: string; name: string; sender_name?: string | null; reply_to_email?: string | null; email_from?: string | null; email_key?: string | null; logo_url?: string | null };
export type CustomerMailKind = "sign_in" | "pin" | "sign_up" | "money_in" | "money_out" | "bill" | "card" | "pin_changed" | "card_spend" | "card_declined" | "money_back" | "dollar" | "crypto" | "identity";
type Mail = { to: string; templateName: string; templateData: Record<string, unknown>; reference: string; kind: CustomerMailKind };

/** Where this app's own email sender is reached when no request address was handed in. */
export async function mailOrigin(): Promise<string> {
  const fallback = (process.env["PETAL_PUBLIC_ORIGIN"] || DEFAULT_PUBLIC_ORIGIN).replace(/\/+$/, "");
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const u = new URL(getRequest().url);
    return isPrivateHost(u.hostname) ? u.origin : fallback;
  } catch { return fallback; }
}

export async function sendCustomerMail(partner: MailSender, mail: Mail, origin: string, sb?: any): Promise<boolean> {
  const internal = process.env["BUILDER_SHARED_SECRET"];
  if (!internal) return false;
  const note = async (sender: "own" | "quarter", accepted: boolean, providerId: string | null) => {
    if (sb) await (await import("./email-log.server")).logEmail(sb, { partner_id: partner.id, recipient: mail.to, kind: mail.kind, sender, accepted, provider_id: providerId, reference: mail.reference });
  };
  const name = senderName(partner.sender_name, partner.name), reply = replyAddress(partner.reply_to_email);
  const templateData = { ...mail.templateData, businessName: name, logoUrl: brandLogo(partner.logo_url) };
  const { hasOwnSender, sendOwn } = await import("./partner-email.server");
  if (hasOwnSender(partner)) {
    try {
      const [{ render }, { TEMPLATES }, React] = await Promise.all([import("@react-email/components"), import("@/lib/email-templates/registry"), import("react")]);
      const t = TEMPLATES[mail.templateName];
      if (t) {
        const el = React.createElement(t.component, templateData);
        const [html, text] = await Promise.all([render(el), render(el, { plainText: true })]);
        const own = await sendOwn(partner, { to: mail.to, subject: typeof t.subject === "function" ? t.subject(templateData) : t.subject, html, text, replyTo: reply, reference: mail.reference });
        if (own.ok) { await note("own", true, own.id); return true; }
      }
    } catch (e) { console.warn("[customer-mail] own sender failed, using Quarter's", e instanceof Error ? e.message : ""); }
  }
  const res = await fetch(`${origin}/lovable/email/transactional/send`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-petal-internal-secret": internal },
    body: JSON.stringify({ templateName: mail.templateName, recipientEmail: mail.to, idempotencyKey: mail.reference, fromName: name, ...(reply ? { replyTo: reply } : {}), templateData }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  // The sender can answer 200 and still hold the email back (an address that asked not to be emailed): that is not sent.
  let messageId: string | null = null, accepted = Boolean(res?.ok);
  if (res?.ok) { try { const b = (await res.json()) as { message_id?: unknown; success?: unknown }; if (b.success === false) accepted = false; if (typeof b.message_id === "string") messageId = b.message_id; } catch { /* no reference */ } }
  await note("quarter", accepted, messageId);
  return accepted;
}
