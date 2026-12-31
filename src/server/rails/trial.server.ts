import * as React from "react";
import { QuarterTrialEmail } from "@/lib/email-templates/quarter-trial";
import { deliver } from "./credit-email.server";
import { ownerAddress } from "./owner-email.server";
import { previewRefusal, trialNotice, trialOf } from "./trial";

/** Public deployment gate: no owner, customer or billing figures leave this endpoint. */
export async function productAccess(sb: any, projectId: string) {
  const { data, error } = await sb.from("quarter_products").select("state, paid_at, trial_started_at").eq("project_id", projectId).maybeSingle();
  if (error) return null;
  if (!data) {
    // The website a product had online before it was built again stays open, on its trial alone, until the new one is ready.
    const { data: old, error: failed } = await sb.from("quarter_products").select("state, paid_at, trial_started_at").eq("live_project_id", projectId).neq("state", "ready").maybeSingle();
    if (failed || !old) return null;
    const kept = trialOf(old);
    return { allowed: kept.state !== "expired", paid: Boolean(old.paid_at), expires_at: kept.expires_at };
  }
  const trial = trialOf(data);
  return { allowed: data.state !== "failed" && trial.state !== "expired", paid: Boolean(data.paid_at), expires_at: trial.expires_at };
}

/** Check before opening a provider account; the database also enforces the cap under a partner row lock. */
export async function customerTrialRefusal(sb: any, partnerId: string) {
  const { data, error } = await sb.from("quarter_products").select("paid_at, trial_started_at").eq("partner_id", partnerId).maybeSingle();
  if (error) return "trial_unavailable";
  if (!data || data.paid_at) return null;
  const { count, error: failed } = await sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", partnerId).neq("account_type", "business");
  if (failed || typeof count !== "number") return "trial_unavailable";
  return previewRefusal(data, count);
}

/** Existing watchdog, a bounded due batch; failed sends move to the back rather than starving other owners. */
export async function sweepTrialNotices(sb: any, now = new Date(), limit = 5) {
  const { data, error } = await sb.from("quarter_products").select("id, partner_id, paid_at, trial_started_at, trial_warning_at, trial_expired_notice_at, trial_notice_after")
    .eq("state", "ready").is("paid_at", null).is("trial_expired_notice_at", null)
    .lte("trial_started_at", new Date(now.getTime() - 12 * 86_400_000).toISOString()).lte("trial_notice_after", now.toISOString())
    .order("trial_notice_after").order("id").limit(limit);
  if (error) return { sent: 0 };
  let sentCount = 0;
  for (const row of data ?? []) {
    const kind = trialNotice(row, now.getTime());
    // Claim a retry window even when only the later expiry message remains due.
    const { data: claimed } = await sb.from("quarter_products").update({ trial_notice_after: new Date(now.getTime() + 3_600_000).toISOString() })
      .eq("id", row.id).eq("trial_notice_after", row.trial_notice_after).is("paid_at", null).select("id").maybeSingle();
    if (!claimed || !kind) continue;
    try {
      const reference = `quarter-trial-${kind}-${row.id}`;
      const { data: prior, error: readError } = await sb.from("quarter_email_messages").select("status").eq("reference", reference).maybeSingle();
      if (readError) continue;
      let told = prior && prior.status !== "failed";
      if (!told) {
        const owner = await ownerAddress(sb, row.partner_id);
        if (!owner) continue;
        // Payment that landed during preparation wins: never send an expiry notice for a paid product.
        const { data: current, error: currentError } = await sb.from("quarter_products").select("paid_at").eq("id", row.id).maybeSingle();
        if (currentError || !current || current.paid_at) continue;
        const origin = (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
        const details = { businessName: owner.name, expired: kind === "expired", url: `${origin}/dashboard`, expires: trialOf(row, now.getTime()).expires_at ?? "" };
        told = await deliver(owner.to, row.partner_id, reference, kind === "expired" ? `${owner.name}: your preview is paused` : `${owner.name}: two days left to try your product`, React.createElement(QuarterTrialEmail, details), "account");
      }
      if (told) {
        await sb.from("quarter_products").update({ [kind === "expired" ? "trial_expired_notice_at" : "trial_warning_at"]: now.toISOString() }).eq("id", row.id);
        sentCount++;
      }
    } catch { console.warn("quarter trial notice not sent"); }
  }
  return { sent: sentCount };
}
