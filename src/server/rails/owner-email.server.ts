/**
 * Quarter's own emails to a business owner (welcome, approved). Resend is Quarter's sender; while its domain is
 * unavailable the existing managed sender is the fallback so onboarding never blocks. Each stage uses one stable
 * idempotency key, and a failed email never fails the sign-up or approval it follows.
 */
import * as React from "react";
import { render } from "@react-email/components";
import { template as welcomeTemplate } from "@/lib/email-templates/quarter-business-welcome";
import { sendQuarterEmail } from "./quarter-resend.server";

export type OwnerEmailStage = "welcome" | "live";

/** The key that makes one stage of one business a single email. */
export const ownerEmailKey = (stage: OwnerEmailStage, partnerId: string) => `quarter-business-${stage}-${partnerId}`;

/** Where a business's owner is reached: their sign-in address, else the address Quarter invited. Null when there is none. */
export async function ownerAddress(sb: any, partnerId: string): Promise<{ to: string; name: string } | null> {
  const { data: p } = await sb.from("rails_partners").select("id, name, owner_user_id, owner_email").eq("id", partnerId).maybeSingle();
  if (!p) return null;
  let to: string | null = null;
  if (p.owner_user_id) {
    const { data } = await sb.auth.admin.getUserById(String(p.owner_user_id));
    to = data?.user?.email ?? null;
  }
  // A business added by Quarter whose owner has not signed in yet is reached at the invited address.
  if (!to && typeof p.owner_email === "string" && p.owner_email.includes("@")) to = p.owner_email;
  return to ? { to, name: String(p.name ?? "Your business") } : null;
}

export async function emailOwner(sb: any, partnerId: string, stage: OwnerEmailStage, origin: string): Promise<boolean> {
  try {
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return false;
    const to = owner.to, p = { id: partnerId, name: owner.name };
    const base = origin.replace(/\/+$/, "");
    const templateData = { businessName: String(p.name ?? "Your business"), stage, dashboardUrl: `${base}/dashboard` };
    const subject = typeof welcomeTemplate.subject === "function" ? welcomeTemplate.subject(templateData) : welcomeTemplate.subject;

    try {
      const element = React.createElement(welcomeTemplate.component, templateData);
      const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
      const sent = await sendQuarterEmail({ to, subject, html, text, reference: ownerEmailKey(stage, String(p.id)), kind: "onboarding", partnerId: String(p.id) });
      if (sent.ok) return true;
      console.warn("quarter Resend owner email not sent", stage, sent.code);
    } catch (e) { console.warn("quarter Resend owner email failed", e instanceof Error ? e.name : "unknown"); }

    // Safe fallback during sender verification or a Resend outage.
    const secret = process.env["BUILDER_SHARED_SECRET"];
    if (!secret) return false;
    const res = await fetch(`${base}/lovable/email/transactional/send`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-petal-internal-secret": secret },
      body: JSON.stringify({ templateName: "quarter-business-welcome", recipientEmail: to, idempotencyKey: ownerEmailKey(stage, String(p.id)), fromName: "Quarter", templateData }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("quarter owner email fallback not sent", stage, res.status);
    return res.ok;
  } catch (e) { console.error("quarter owner email not sent", stage, e instanceof Error ? e.name : "unknown"); return false; }
}
