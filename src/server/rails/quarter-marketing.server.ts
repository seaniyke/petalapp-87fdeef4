import * as React from "react";
import { render } from "@react-email/components";
import { QuarterProductUpdateEmail } from "@/lib/email-templates/quarter-product-update";
import { consoleAccess, type Fail } from "./console.server";
import { inviteEmail } from "./console";
import { campaignAudience, CampaignInput, campaignUrl } from "./quarter-email";
import { quarterUnsubscribeLink, sendQuarterEmail } from "./quarter-resend.server";

const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

/** A partner changes its own product-update consent; an administrator cannot consent on their behalf. */
export async function setQuarterMarketing(sb: any, userId: string, partnerId: string, enabled: boolean) {
  const { data: partner } = await sb.from("rails_partners").select("id, owner_user_id").eq("id", partnerId).eq("owner_user_id", userId).maybeSingle();
  if (!partner) return fail("no_access", "Only the business owner can change this email preference.");
  const { data: me } = await sb.auth.admin.getUserById(userId);
  const email = enabled ? inviteEmail(me?.user?.email) : null;
  if (enabled && !email) return fail("no_email", "Your sign-in has no confirmed email address.");
  if (enabled && email) {
    const { error: clearError } = await sb.from("quarter_email_suppressions").delete().eq("email", email);
    if (clearError) return fail("not_saved", "The old opt-out could not be cleared. Try again; nothing was changed.");
  }
  const { error } = await sb.from("rails_partners").update({
    marketing_opt_in: enabled, marketing_email: enabled ? email : null, marketing_opted_at: enabled ? new Date().toISOString() : null, updated_at: new Date().toISOString(),
  }).eq("id", partnerId).eq("owner_user_id", userId);
  if (error) return fail("not_saved", "The email preference could not be saved. Try again.");
  return { ok: true as const, enabled };
}

async function allOptedIn(sb: any): Promise<{ id: string; name: string; marketing_email: string | null }[]> {
  const rows: { id: string; name: string; marketing_email: string | null }[] = [];
  for (let from = 0; from < 100_000; from += 500) {
    const { data, error } = await sb.from("rails_partners").select("id, name, marketing_email").eq("marketing_opt_in", true).not("marketing_email", "is", null).order("id", { ascending: true }).range(from, from + 499);
    if (error) throw new Error("audience_unavailable");
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 500) break;
  }
  return rows;
}

async function suppressionSet(sb: any, emails: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (let i = 0; i < emails.length; i += 200) {
    const { data, error } = await sb.from("quarter_email_suppressions").select("email").in("email", emails.slice(i, i + 200));
    if (error) throw new Error("suppression_unavailable");
    for (const row of data ?? []) out.add(String(row.email).toLowerCase());
  }
  return out;
}

export async function listQuarterCampaigns(sb: any, userId: string) {
  const access = await consoleAccess(sb, userId);
  if (!access.admin) return { ok: false as const, rows: [], opted_in: 0 };
  const [{ data: rows }, { count }] = await Promise.all([
    sb.from("quarter_email_campaigns").select("id, subject, status, recipient_count, accepted_count, failed_count, suppressed_count, created_at").order("created_at", { ascending: false }).limit(10),
    sb.from("rails_partners").select("id", { count: "exact", head: true }).eq("marketing_opt_in", true).not("marketing_email", "is", null),
  ]);
  return { ok: true as const, rows: (rows ?? []).map((r: any) => ({
    id: String(r.id), subject: String(r.subject), status: String(r.status), recipient_count: Number(r.recipient_count ?? 0),
    accepted_count: Number(r.accepted_count ?? 0), failed_count: Number(r.failed_count ?? 0), suppressed_count: Number(r.suppressed_count ?? 0), created_at: String(r.created_at),
  })), opted_in: count ?? 0 };
}

/** Owner-only, one campaign per invocation; sends sequentially so every send has its own idempotency key. */
export async function sendQuarterCampaign(sb: any, userId: string, input: unknown) {
  const access = await consoleAccess(sb, userId);
  if (!access.admin) return fail("no_access", "Only Quarter's owner can send a partner update.");
  const parsed = CampaignInput.safeParse(input);
  if (!parsed.success) return fail("invalid_campaign", parsed.error.issues[0]?.message ?? "Check the update and try again.");
  let audience: ReturnType<typeof campaignAudience<{ id: string; name: string; marketing_email: string | null }>>;
  try {
    const rows = await allOptedIn(sb);
    audience = campaignAudience(rows, await suppressionSet(sb, rows.map((r) => String(r.marketing_email ?? "").toLowerCase()).filter(Boolean)));
  } catch { return fail("audience_unavailable", "The opted-in audience could not be checked. Nothing was sent."); }

  const linkUrl = parsed.data.link_url ? campaignUrl(parsed.data.link_url) : null;
  const linkLabel = parsed.data.link_label || null;
  const { data: campaign, error } = await sb.from("quarter_email_campaigns").insert({
    created_by: userId, subject: parsed.data.subject, body_text: parsed.data.body_text,
    link_url: linkUrl, link_label: linkLabel,
    recipient_count: audience.recipients.length, suppressed_count: audience.suppressed,
  }).select("id").single();
  if (error || !campaign) return fail("not_saved", "The campaign could not be started. Nothing was sent.");

  let accepted = 0, failed = 0;
  for (const recipient of audience.recipients) {
    try {
      const unsubscribeUrl = quarterUnsubscribeLink(recipient.marketing_email);
      const element = React.createElement(QuarterProductUpdateEmail, {
        businessName: recipient.name, subject: parsed.data.subject, bodyText: parsed.data.body_text,
        ...(linkUrl ? { linkUrl, linkLabel: linkLabel ?? "Open" } : {}), unsubscribeUrl,
      });
      const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
      const sent = await sendQuarterEmail({
        to: recipient.marketing_email, subject: parsed.data.subject, html, text,
        reference: `quarter-campaign-${campaign.id}-${recipient.id}`, kind: "marketing", partnerId: recipient.id, campaignId: String(campaign.id),
      });
      if (sent.ok) accepted += 1; else failed += 1;
    } catch { failed += 1; }
  }
  await sb.from("quarter_email_campaigns").update({
    status: "completed", accepted_count: accepted, failed_count: failed, completed_at: new Date().toISOString(),
  }).eq("id", campaign.id);
  return { ok: true as const, id: String(campaign.id), accepted, failed, suppressed: audience.suppressed, total: audience.recipients.length };
}
