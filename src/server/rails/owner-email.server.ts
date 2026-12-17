/**
 * Quarter's own emails to a business owner (welcome, approved). Each is sent once per business: the same key is
 * used on every attempt, so a repeat is dropped by the email service. A failed email never fails the sign-up or
 * the approval it follows.
 */
export type OwnerEmailStage = "welcome" | "live";

/** The key that makes one stage of one business a single email. */
export const ownerEmailKey = (stage: OwnerEmailStage, partnerId: string) => `quarter-business-${stage}-${partnerId}`;

export async function emailOwner(sb: any, partnerId: string, stage: OwnerEmailStage, origin: string): Promise<boolean> {
  try {
    const secret = process.env["BUILDER_SHARED_SECRET"];
    if (!secret) return false;
    const { data: p } = await sb.from("rails_partners").select("id, name, owner_user_id, owner_email").eq("id", partnerId).maybeSingle();
    if (!p) return false;
    let to: string | null = null;
    if (p.owner_user_id) {
      const { data } = await sb.auth.admin.getUserById(String(p.owner_user_id));
      to = data?.user?.email ?? null;
    }
    // A business added by Quarter whose owner has not signed in yet is reached at the invited address.
    if (!to && typeof p.owner_email === "string" && p.owner_email.includes("@")) to = p.owner_email;
    if (!to) return false;
    const base = origin.replace(/\/+$/, "");
    const res = await fetch(`${base}/lovable/email/transactional/send`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-petal-internal-secret": secret },
      body: JSON.stringify({
        templateName: "quarter-business-welcome", recipientEmail: to, idempotencyKey: ownerEmailKey(stage, String(p.id)), fromName: "Quarter",
        templateData: { businessName: String(p.name ?? "Your business"), stage, dashboardUrl: `${base}/dashboard` },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.error("quarter owner email not sent", stage, res.status);
    return res.ok;
  } catch (e) { console.error("quarter owner email not sent", stage, e instanceof Error ? e.name : "unknown"); return false; }
}
