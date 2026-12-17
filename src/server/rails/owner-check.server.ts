/**
 * A business owner confirming their own name with an ID and a selfie, for when the code texted for a BVN check
 * cannot be received. The provider's own answer for this very check is the only source of the outcome; only the
 * first and last name on the document are kept, once, as the name a personal payout account must carry.
 */
import { ownerCheckView, verifiedOwnerName, type OwnerCheckView } from "./console";
import { chargeCredit } from "./partner-credit.server";
import { didit, diditConfigured } from "./providers.server";
import { decisionResult, diditSessionPayload, isDecision, providerStatus } from "./verification";

/** Runaway guard, not a price: ID checks one business may start in a day. */
export const OWNER_CHECKS_PER_DAY = 3;
/** How long an unfinished check's link is handed back instead of starting a new one. */
const REUSE_MS = 30 * 60_000;

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
const now = () => new Date().toISOString();
const latest = async (sb: any, partnerId: string) =>
  (await sb.from("rails_owner_checks").select("*").eq("partner_id", partnerId).order("created_at", { ascending: false }).limit(1).maybeSingle()).data as any | null;

/** Starts the owner's ID check and returns the provider's page for it. `callback` is where the owner lands afterwards. */
export async function ownerIdStart(sb: any, partner: { id: string; owner_name?: string | null }, admin: boolean, callback: string): Promise<{ ok: true; url: string } | Fail> {
  if (partner.owner_name && !admin) return fail("already_confirmed", "Your name is already confirmed. Ask Quarter if it needs to change.");
  if (!diditConfigured()) return fail("not_available", "ID checks are not available right now. Ask Quarter to register your account for you.");
  const open = await latest(sb, partner.id);
  if (open?.status === "pending" && typeof open.provider_url === "string" && Date.parse(open.created_at) > Date.now() - REUSE_MS) return { ok: true, url: open.provider_url };
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count, error: countError } = await sb.from("rails_owner_checks").select("id", { count: "exact", head: true }).eq("partner_id", partner.id).gte("created_at", since);
  if (countError) return fail("not_started", "The check could not be started. Try again.");
  if ((count ?? 0) >= OWNER_CHECKS_PER_DAY) return fail("too_many", "You have started this check too many times today. Try again tomorrow, or ask Quarter to register your account.");
  const { data: row, error } = await sb.from("rails_owner_checks").insert({ partner_id: partner.id }).select("*").single();
  if (error || !row) return fail("not_started", "The check could not be started. Try again.");
  const r = await didit("POST", "/session/", diditSessionPayload(row.id, {}, process.env["DIDIT_WORKFLOW_ID"] ?? "", callback));
  const sid = r.data?.session_id, link = r.data?.url;
  if (!r.ok || typeof sid !== "string" || typeof link !== "string" || !link.startsWith("https://")) {
    await sb.from("rails_owner_checks").update({ status: "expired", decided_at: now() }).eq("id", row.id);
    return fail("not_started", "The check could not be started just now. Try again shortly.");
  }
  const { error: saveError } = await sb.from("rails_owner_checks").update({ provider_session_id: sid, provider_url: link }).eq("id", row.id);
  if (saveError) return fail("not_started", "The check could not be started. Try again.");
  return { ok: true, url: link };
}

/** What one decided check costs the business, from its `kyc_verification` fee rule (dollars). */
async function checkPrice(sb: any, partnerId: string): Promise<string> {
  const { computeFee, fromUnits, ruleFor } = await import("./economics");
  const { withPricing } = await import("./pricing.server");
  const { data: p } = await sb.from("rails_partners").select("id, revenue_share_pct, fee_schedule, markups").eq("id", partnerId).maybeSingle();
  const priced = await withPricing(sb, p ?? { fee_schedule: {} });
  return fromUnits(computeFee("0", ruleFor("kyc_verification", priced.fee_schedule)), 2);
}

/** Reads the provider's answer for a waiting check and applies it once. Leaves the check alone when it cannot be read. */
export async function syncOwnerCheck(sb: any, row: any): Promise<any> {
  if (!row || row.status !== "pending" || !row.provider_session_id) return row;
  const r = await didit("GET", `/session/${encodeURIComponent(row.provider_session_id)}/decision/`);
  // The answer must be for this very check: the id we handed the provider comes back on it.
  if (!r.ok || !r.data || typeof r.data !== "object" || r.data.vendor_data !== row.id) return row;
  let status = providerStatus(r.data.status);
  if (status === "pending") return row;
  const result = decisionResult(r.data);
  const name = status === "verified" ? verifiedOwnerName(result.first_name, result.last_name) : null;
  // Approved with no readable first and last name: Quarter looks at it by hand.
  if (status === "verified" && !name) status = "in_review";
  const { data: saved } = await sb.from("rails_owner_checks").update({ status, decided_at: now() }).eq("id", row.id).eq("status", "pending").select("*").maybeSingle();
  const next = saved ?? (await sb.from("rails_owner_checks").select("*").eq("id", row.id).maybeSingle()).data ?? row;
  // An owner's name is set once; a name already confirmed another way is never replaced here.
  if (saved && status === "verified" && name) {
    await sb.from("rails_partners").update({ owner_verified_name: name, owner_verified_at: now(), owner_identity_id: null, updated_at: now() }).eq("id", row.partner_id).is("owner_verified_name", null);
  }
  // The provider bills a check once it reaches a decision, so it is taken from the business's credit once.
  if (isDecision(r.data.status) && next.charge_status === "none") {
    const price = await checkPrice(sb, row.partner_id);
    if (Number(price) > 0) await chargeCredit(sb, row.partner_id, "kyc_verification", price, `owner-check-${row.id}`);
    await sb.from("rails_owner_checks").update({ charge_status: "collected" }).eq("id", row.id).eq("charge_status", "none");
  }
  return next;
}

/** Where the owner's ID check stands, reading the provider again while it is still waiting. */
export async function ownerIdState(sb: any, partnerId: string): Promise<{ ok: true } & OwnerCheckView> {
  const row = await syncOwnerCheck(sb, await latest(sb, partnerId));
  const { data: p } = await sb.from("rails_partners").select("owner_verified_name").eq("id", partnerId).maybeSingle();
  return { ok: true, ...ownerCheckView(row?.status, p?.owner_verified_name) };
}

/** A provider alert for a session that is an owner's check. True when it was one of ours and has been read. */
export async function ownerCheckAlert(sb: any, sessionId: string): Promise<"none" | "read" | "unread"> {
  const { data: row } = await sb.from("rails_owner_checks").select("*").eq("provider_session_id", sessionId).maybeSingle();
  if (!row) return "none";
  if (row.status !== "pending") return "read";
  return (await syncOwnerCheck(sb, row)).status === "pending" ? "unread" : "read";
}
