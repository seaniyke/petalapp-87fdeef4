/**
 * Identity checks and hosted sessions: the one door a partner opens for a customer (`POST /sessions`), the
 * provider's alerts, and what the hosted page reads. The provider's own answer (`GET /session/:id/decision/`)
 * is the only source of an outcome: an alert or a page visit only triggers a fresh read.
 */
import { computeFee, fromUnits, ruleFor, type FeeSchedule } from "./economics";
import { levelState, shownLevel } from "./levels.server";
import { targetMet } from "./levels";
import { brandColor, brandLogo, frameOrigins, onColor, sessionMinutes } from "./hosted";
import { isPooled } from "./pooled";
import { chargeCredit } from "./partner-credit.server";
import { withPricing } from "./pricing.server";
import { didit, diditConfigured, hmacHex, randomToken, safeEqual, sha256Hex } from "./providers.server";
import {
  MAX_CHECKS_PER_DAY, ResolveInput, SessionInput, customerKyc, diditSessionPayload, documentDetails, documentKey, freshTimestamp, hostedState, identityEvent,
  isDecision, mayApply, outcome, publicVerification, type DocumentDetails, type HostedState, type VerificationStatus,
} from "./verification";

type Partner = { id: string; name?: string; fee_schedule: FeeSchedule };
export type VerificationDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: any) => Promise<T | Response>;
  db: () => Promise<any>;
  forward: (partnerId: string, event: unknown) => Promise<boolean>;
  origin: (req: Request) => string;
};

const now = () => new Date().toISOString();
export const latest = async (sb: any, customerId: string) =>
  (await sb.from("rails_verifications").select("*").eq("customer_id", customerId).order("created_at", { ascending: false }).limit(1).maybeSingle()).data as any | null;

/** What the partner owes for a decided check, from its fee rule (dollars). */
async function chargeFor(sb: any, partnerId: string): Promise<string> {
  const { data: p } = await sb.from("rails_partners").select("id, revenue_share_pct, fee_schedule, markups").eq("id", partnerId).maybeSingle();
  const priced = await withPricing(sb, p ?? { fee_schedule: {} });
  return fromUnits(computeFee("0", ruleFor("kyc_verification", priced.fee_schedule)), 2);
}

/**
 * The ID number and picture links of a check, for a business the owner switched `identity_details` on for. Read
 * from the provider each time and never stored; anything that cannot be read, or is not this very check, is null.
 */
async function liveDetails(sb: any, row: any): Promise<DocumentDetails | null> {
  try {
    if (!row?.provider_session_id || row.status === "pending" || row.status === "expired") return null;
    const { data: p } = await sb.from("rails_partners").select("identity_details").eq("id", row.partner_id).maybeSingle();
    if (p?.identity_details !== true) return null;
    const r = await didit("GET", `/session/${encodeURIComponent(row.provider_session_id)}/decision/`);
    if (!r.ok || !r.data || typeof r.data !== "object" || r.data.vendor_data !== row.id) return null;
    return documentDetails(r.data);
  } catch { return null; }
}

/**
 * Tells the partner about a check's outcome once. The delivery is claimed in the database before sending, so two
 * requests handling the same outcome send one alert; a refused delivery releases the claim and is tried again later.
 */
async function notify(sb: any, row: any, forward: VerificationDeps["forward"]): Promise<boolean> {
  if (row.status === "pending" || row.notified_status === row.status) return true;
  const { data: lc } = await sb.from("rails_customers").select("kyc_level").eq("id", row.customer_id).maybeSingle();
  if (!identityEvent(row)) return true;
  const { data: claimed } = await sb.from("rails_verifications").update({ notified_status: row.status }).eq("id", row.id).eq("status", row.status)
    .or(`notified_status.is.null,notified_status.neq.${row.status}`).select("id").maybeSingle();
  if (!claimed) return true; // another request is delivering this outcome
  const event = identityEvent(row, typeof lc?.kyc_level === "number" ? lc.kyc_level : null, await liveDetails(sb, row));
  const delivered = await forward(row.partner_id, event);
  if (!delivered) await sb.from("rails_verifications").update({ notified_status: null }).eq("id", row.id).eq("notified_status", row.status);
  return delivered;
}

/**
 * Saves a new state for a check, moves the customer's identity status with it, and tells the partner. The write
 * applies only while the check is still in the state this request read, so a decision made meanwhile (by the
 * owner or another request) is never overwritten.
 */
async function settle(sb: any, row: any, next: { status: VerificationStatus; reason: string | null; name_match?: boolean | null; result?: unknown; document_hash?: string | null; billable?: boolean }, forward: VerificationDeps["forward"]) {
  const patch: Record<string, unknown> = { status: next.status, reason: next.reason, updated_at: now() };
  if (next.name_match !== undefined) patch["name_match"] = next.name_match;
  if (next.result !== undefined) patch["result"] = next.result;
  if (next.document_hash) patch["document_hash"] = next.document_hash;
  if (next.status !== "pending" && !row.decided_at) patch["decided_at"] = now();
  if (next.billable && row.charge_status === "none") { patch["charge"] = await chargeFor(sb, row.partner_id); patch["charge_status"] = "owed"; }
  const { data: saved, error } = await sb.from("rails_verifications").update(patch).eq("id", row.id).eq("status", row.status).select("*").maybeSingle();
  if (error || !saved) return { row, delivered: true, saved: false };
  // The check is taken from the partner's credit, once; it stays "owed" on the row if that could not be written.
  if (saved.charge_status === "owed" && Number(saved.charge) > 0 && await chargeCredit(sb, row.partner_id, "kyc_verification", Number(saved.charge).toFixed(2), `check-${row.id}`)) {
    await sb.from("rails_verifications").update({ charge_status: "collected" }).eq("id", row.id).eq("charge_status", "owed");
    saved.charge_status = "collected";
  }
  const { data: c } = await sb.from("rails_customers").select("kyc_status").eq("id", row.customer_id).maybeSingle();
  const kyc = customerKyc(c?.kyc_status, row.status, next.status);
  if (kyc && kyc !== c?.kyc_status) {
    await sb.from("rails_customers").update({ kyc_status: kyc, kyc_verified_at: kyc === "verified" ? (saved.decided_at ?? now()) : null }).eq("id", row.customer_id);
  }
  if (saved.status === "verified") await (await import("./identity-vault.server")).confirmDocument(sb, row.id);
  // The customer's level follows the evidence, so it is worked out again before the partner is told.
  await levelState(sb, row.customer_id);
  // The person is told the result alongside the partner; a check still being looked at tells them nothing yet.
  const [delivered] = await Promise.all([notify(sb, saved, forward), saved.status !== row.status ? (await import("./customer-alert.server")).emailIdentityOutcome(sb, saved) : false]);
  return { row: saved, delivered, saved: true };
}

/** Reads the provider's current answer for a check and applies it. Leaves the check untouched when it cannot be read. */
export async function syncVerification(sb: any, row: any, forward: VerificationDeps["forward"]): Promise<{ row: any; delivered: boolean; read: boolean }> {
  if (!row?.provider_session_id) return { row, delivered: true, read: false };
  // Settled by the owner: the provider no longer decides, but an alert the partner missed is still owed.
  if (typeof row.reason === "string" && row.reason.startsWith("owner_")) return { row, delivered: await notify(sb, row, forward), read: true };
  const r = await didit("GET", `/session/${encodeURIComponent(row.provider_session_id)}/decision/`);
  // The answer must be for this very check: the id we handed the provider comes back on it.
  if (!r.ok || !r.data || typeof r.data !== "object" || r.data.vendor_data !== row.id) return { row, delivered: true, read: false };
  const { data: c } = await sb.from("rails_customers").select("first_name, last_name").eq("id", row.customer_id).maybeSingle();
  if (!c) return { row, delivered: true, read: false };
  const out = outcome(c, r.data);
  // Quarter's own record of the document, kept once the provider has decided; the business never receives it from here.
  if (isDecision(r.data.status)) await (await import("./identity-vault.server")).keepDocument(sb, row, documentDetails(r.data), out.result, out.status);
  if (!mayApply(row, out.status)) return { row, delivered: await notify(sb, row, forward), read: true };
  const key = documentKey(r.data);
  if (out.status === row.status && (out.reason ?? null) === (row.reason ?? null)) return { row, delivered: await notify(sb, row, forward), read: true };
  const done = await settle(sb, row, { ...out, document_hash: key ? await sha256Hex(key) : null, billable: isDecision(r.data.status) }, forward);
  return { row: done.row, delivered: done.delivered, read: true };
}

type Began = { v: any | null } | { error: [number, string, string?] };
/**
 * Starts (or picks up) the customer's document check for `target`. An unfinished check is read again first; one
 * the person never touched is replaced so they return to the page that started this one. `callback` is that page.
 */
type PartnerWorkflows = { identity_workflow_id?: unknown; identity_address_workflow_id?: unknown };
const cleanWorkflowId = (v: unknown): string | null => typeof v === "string" && /^[a-zA-Z0-9_-]{1,160}$/.test(v.trim()) ? v.trim() : null;
/** A business's own white-labelled workflows win; the shared defaults never overwrite them. */
function workflowSelection(partner: PartnerWorkflows | null | undefined) {
  const shared = cleanWorkflowId(process.env["DIDIT_IDENTITY_WORKFLOW_ID"]) ?? cleanWorkflowId(process.env["DIDIT_WORKFLOW_ID"]);
  return {
    id: cleanWorkflowId(partner?.identity_workflow_id) ?? shared,
    address: cleanWorkflowId(partner?.identity_address_workflow_id) ?? cleanWorkflowId(process.env["DIDIT_ADDRESS_WORKFLOW_ID"]),
  };
}

export async function beginCheck(sb: any, partnerId: string, c: any, target: 2 | 3, callback: string, forward: VerificationDeps["forward"]): Promise<Began> {
  const { data: partner } = await sb.from("rails_partners").select("identity_workflow_id, identity_address_workflow_id").eq("id", partnerId).maybeSingle();
  const workflows = workflowSelection(partner);
  const workflow = target === 3 ? workflows.address : workflows.id;
  if (!workflow) return { error: [503, "identity_not_configured", "Identity checks are not switched on yet."] };
  let v: any | null = null;
  const open = await latest(sb, c.id);
  if (open && (open.status === "pending" || open.status === "in_review")) {
    v = (await syncVerification(sb, open, forward)).row;
    // Still untouched: this session gets its own check so the person returns to this session's page.
    if (v.status === "pending") {
      await sb.from("rails_verifications").update({ status: "expired", reason: "superseded", updated_at: now() }).eq("id", v.id).eq("status", "pending");
      v = null;
    }
  }
  if (!v || v.status === "declined" || v.status === "expired") {
    if (!diditConfigured()) return { error: [503, "identity_not_configured", "Identity checks are not switched on yet."] };
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const { count } = await sb.from("rails_verifications").select("id", { count: "exact", head: true }).eq("customer_id", c.id).gte("created_at", since);
    if ((count ?? 0) >= MAX_CHECKS_PER_DAY) return { error: [429, "too_many_attempts", "This customer has started too many identity checks today."] };
    const { data: row, error } = await sb.from("rails_verifications").insert({ partner_id: partnerId, customer_id: c.id, target_level: target }).select("*").single();
    if (error || !row) return { error: [error?.code === "23505" ? 409 : 503, error?.code === "23505" ? "identity_check_in_progress" : "identity_store_unavailable"] };
    const r = await didit("POST", "/session/", diditSessionPayload(row.id, c, workflow, callback));
    const sid = r.data?.session_id, link = r.data?.url;
    if (!r.ok || typeof sid !== "string" || typeof link !== "string" || !link.startsWith("https://")) {
      await sb.from("rails_verifications").update({ status: "expired", reason: "provider_failed", updated_at: now() }).eq("id", row.id);
      return { error: [r.status === 503 ? 503 : 502, "identity_provider_failed", "The identity check could not be started. Try again shortly."] };
    }
    v = (await sb.from("rails_verifications").update({ provider_session_id: sid, provider_url: link, updated_at: now() }).eq("id", row.id).select("*").maybeSingle()).data ?? { ...row, provider_session_id: sid, provider_url: link };
    // A customer verified at level 2 stays verified while their level 3 check runs.
    if (c.kyc_status !== "pending" && c.kyc_status !== "verified") await sb.from("rails_customers").update({ kyc_status: "pending" }).eq("id", c.id);
  }
  return { v };
}

/** POST /sessions: opens the hosted session for a customer and, when they are not verified yet, their identity check. */
export async function startSession(req: Request, p: Partner, d: VerificationDeps): Promise<Response> {
  const b = await d.body<any>(req, SessionInput);
  if (b instanceof Response) return b;
  const sb = await d.db();
  const { data: c } = await sb.from("rails_customers").select("*").eq("partner_id", p.id).eq("id", b.customer_id).maybeSingle();
  if (!c) return d.err(404, "customer_not_found");
  if (isPooled(c)) return d.err(403, "not_available_for_pooled_account");
  if ((c.account_type ?? "individual") !== "individual") return d.err(422, "individuals_only", "Hosted identity checks are for individual customers.");

  const before = await levelState(sb, c.id, c);
  const ev = before?.evidence ?? { identity: false, address: false };
  // Proof of address follows a bank account: a verified wallet's next step is the bank, so nothing more is asked here.
  const target: 2 | 3 = b.level ?? (ev.identity && before?.tier !== "verified_wallet" ? 3 : 2);
  // Levels are taken in order: proof of address is only asked of someone whose ID is already verified.
  if (target === 3 && !ev.identity) return d.err(422, "previous_level_required", "Level 3 follows level 2: verify the customer's ID first.");
  const needsDocuments = target === 2 ? !ev.identity : !ev.address;

  const token = randomToken("qs_", 40);
  const url = `${d.origin(req)}/embed/${token}`;
  let v: any | null = null;
  if (b.capabilities.includes("identity") && needsDocuments) {
    const began = await beginCheck(sb, p.id, c, target, url, d.forward);
    if ("error" in began) return d.err(began.error[0], began.error[1], began.error[2]);
    v = began.v;
  }
  const expires_at = new Date(Date.now() + sessionMinutes(b.capabilities, b.expires_in_minutes) * 60_000).toISOString();
  const { data: s, error } = await sb.from("rails_sessions").insert({
    partner_id: p.id, customer_id: c.id, token_hash: await sha256Hex(token), capabilities: b.capabilities, return_url: b.return_url ?? null, expires_at, target_level: target,
  }).select("id, capabilities, return_url, expires_at, created_at").single();
  if (error || !s) return d.err(503, "session_store_unavailable");
  const after = await levelState(sb, c.id);
  const fresh = after?.customer ?? c;
  // The websites that may show this page inside their own: an integrator sees at once why a frame stays blank.
  const { data: look } = await sb.from("rails_partners").select("embed_origins").eq("id", p.id).maybeSingle();
  return d.json({
    session: { ...s, url, level: target, frame_origins: frameOrigins(look?.embed_origins) },
    customer: { id: c.id, identity: { status: fresh.kyc_status ?? "unverified", verified_at: fresh.kyc_verified_at ?? null }, level: after ? await shownLevel(sb, after) : null },
    verification: publicVerification(v),
  }, 201);
}

/** GET /customers/:id/verification: the customer's identity status and their latest check. */
export async function readVerification(c: any, d: VerificationDeps): Promise<Response> {
  if ((c.account_type ?? "individual") !== "individual") return d.err(422, "individuals_only", "Hosted identity checks are for individual customers.");
  const sb = await d.db();
  let v = await latest(sb, c.id);
  if (v && (v.status === "pending" || v.status === "in_review")) v = (await syncVerification(sb, v, d.forward)).row;
  else if (v) await notify(sb, v, d.forward); // an outcome the partner did not accept earlier
  const state = await levelState(sb, c.id);
  const fresh = state?.customer ?? c;
  const details = v ? await liveDetails(sb, v) : null;
  return d.json({ customer_id: c.id, identity: { status: fresh.kyc_status ?? "unverified", verified_at: fresh.kyc_verified_at ?? null }, level: state ? await shownLevel(sb, state) : null, verification: publicVerification(v), ...(details ? { document_details: details } : {}) });
}

/** Didit alerts: signed over the exact body; the alert's own contents are never trusted, the decision is read again. */
export async function handleDiditWebhook(req: Request, raw: string, d: VerificationDeps): Promise<Response> {
  const secret = process.env["DIDIT_WEBHOOK_SECRET"] ?? "";
  const sig = (req.headers.get("x-signature") ?? "").trim().toLowerCase();
  if (secret.length < 16 || !sig || !freshTimestamp(req.headers.get("x-timestamp"), Date.now()) || !safeEqual(await hmacHex(secret, raw), sig)) return d.err(401, "bad_signature");
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return d.err(400, "invalid_json"); }
  // The header can be rewritten on a replay; the signed body carries its own time.
  if (!freshTimestamp(String(payload?.timestamp ?? ""), Date.now())) return d.err(401, "stale_alert");
  const sid = payload?.session_id;
  if (payload?.webhook_type !== "status.updated" || typeof sid !== "string" || !sid) return d.json({ ok: true, ignored: true });
  const sb = await d.db();
  const { data: row } = await sb.from("rails_verifications").select("*").eq("provider", "didit").eq("provider_session_id", sid).maybeSingle();
  if (!row) {
    // A business owner's own ID check, or a check another product on the same Didit account started.
    const { ownerCheckAlert } = await import("./owner-check.server");
    const own = await ownerCheckAlert(sb, sid);
    return own === "unread" ? d.err(503, "decision_unavailable") : d.json({ ok: true, ignored: own === "none" });
  }
  const done = await syncVerification(sb, row, d.forward);
  if (!done.read) return d.err(503, "decision_unavailable"); // the provider re-sends
  return done.delivered ? d.json({ ok: true }) : d.err(502, "partner_delivery_failed");
}

/** Owner tools: list checks waiting for review, and settle one by hand. */
export async function handleVerificationAdmin(req: Request, m: string, seg: string[], d: VerificationDeps): Promise<Response | null> {
  if (seg[1] !== "verifications") return null;
  const sb = await d.db();
  if (m === "GET" && seg.length === 2) {
    const status = new URL(req.url).searchParams.get("status") ?? "in_review";
    const { data } = await sb.from("rails_verifications").select("id, partner_id, customer_id, status, reason, name_match, result, charge, charge_currency, charge_status, created_at, decided_at")
      .eq("status", status).order("created_at", { ascending: false }).limit(200);
    return d.json({ data: data ?? [] });
  }
  if (m === "PATCH" && seg.length === 3) {
    const b = await d.body<any>(req, ResolveInput);
    if (b instanceof Response) return b;
    const { data: row } = await sb.from("rails_verifications").select("*").eq("id", seg[2]).maybeSingle();
    if (!row) return d.err(404, "not_found");
    // The same decision sent again only re-sends the partner's alert; it never reopens the check or its charge.
    if (row.status === b.status && row.reason === `owner_${b.status === "verified" ? "approved" : "declined"}`) return d.json({ verification: publicVerification(row), partner_notified: await notify(sb, row, d.forward) });
    if (row.status !== "in_review") return d.err(409, "not_in_review", "Only a check waiting for review can be settled by hand.");
    const done = await settle(sb, row, { status: b.status, reason: b.status === "verified" ? "owner_approved" : "owner_declined" }, d.forward);
    if (!done.saved) return d.err(409, "not_in_review", "This check was decided a moment ago; read it again.");
    return d.json({ verification: publicVerification(done.row), partner_notified: done.delivered });
  }
  return null;
}

export type HostedView = {
  state: HostedState; partner: string | null; first_name: string | null; verify_url: string | null; return_url: string | null;
  /** The business's own mark and colour; Quarter is only the small footer on the page. */
  brand: { color: string | null; on_color: string | null; logo: string | null } | null;
  /** The level this link takes the person to, and what the check will ask them for. */
  level: 2 | 3; asks: "id" | "address" | "both";
};
const NONE: HostedView = { state: "expired", partner: null, brand: null, first_name: null, verify_url: null, return_url: null, level: 2, asks: "id" };

export async function liveSession(token: string, sb: any) {
  if (!/^qs_[A-Za-z0-9]{40}$/.test(token)) return null;
  const { data: s } = await sb.from("rails_sessions").select("id, partner_id, customer_id, return_url, expires_at, target_level, capabilities, opened_by, assistant_calls").eq("token_hash", await sha256Hex(token)).maybeSingle();
  return s && Date.parse(s.expires_at) > Date.now() ? s : null;
}

/** What the hosted page shows for a session link. The link's secret is the only credential; nothing private is returned. */
export async function hostedSession(token: string, sb: any, forward: VerificationDeps["forward"]): Promise<HostedView> {
  const s = await liveSession(token, sb);
  if (!s) return NONE;
  void sb.from("rails_sessions").update({ last_seen_at: now() }).eq("id", s.id).then(() => undefined, () => undefined);
  const { data: partner } = await sb.from("rails_partners").select("name, brand_color, logo_url, identity_workflow_id, identity_address_workflow_id").eq("id", s.partner_id).maybeSingle();
  const workflows = workflowSelection(partner);
  let v = await latest(sb, s.customer_id);
  if (v && (v.status === "pending" || v.status === "in_review")) v = (await syncVerification(sb, v, forward)).row;
  const held = await levelState(sb, s.customer_id);
  const target: 2 | 3 = s.target_level === 3 ? 3 : 2;
  const c = held?.customer ?? {};
  const done = Boolean(held) && targetMet(target, held!.evidence);
  const state = hostedState(s, done, v, Date.now());
  const color = brandColor(partner?.brand_color);
  return {
    state, partner: partner?.name ?? null,
    brand: partner ? { color, on_color: color ? onColor(color) : null, logo: brandLogo(partner.logo_url) } : null,
    first_name: c.first_name ?? null, verify_url: state === "verify" ? v.provider_url : null, return_url: s.return_url ?? null,
    level: target, asks: target === 2 ? "id" : workflows.address ? "address" : "both",
  };
}

