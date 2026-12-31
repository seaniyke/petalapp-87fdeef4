import { CUSTARD_NOTICE_PATH, chatAllowedOn, namedInHandover, readNotice, sha256Hex, verifyCustardSignature, type CustardNotice } from "./custard";
import { ruleFor } from "./economics";
import { insideFreeAllowance, supportCharge } from "./partner-credit";

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const MAX_BODY = 64 * 1024;

const COVERED = "custard.reserve.covered";

/**
 * Takes what the reserve covered for a business from that business's credit: the covered cost plus the markup in
 * the `support_resolution` fee rule, once per notice, after the month's free notices; nothing once the business
 * spends straight from its Quarter credit (custard-credit.server.ts). False only when it could
 * not be worked out or written, so the notice is asked for again.
 */
async function chargeCovered(sb: any, partnerId: string, notice: CustardNotice, directAt: unknown): Promise<boolean> {
  try {
    const { platformSchedule } = await import("./pricing.server");
    const rule = ruleFor("support_resolution", await platformSchedule(sb));
    const usd = supportCharge(notice.covered_cents, notice.currency, rule);
    if (!usd) return true;
    // The month is the one the notice first arrived in, so a notice sent again is judged the same way.
    const { data: kept, error: readError } = await sb.from("quarter_custard_notices").select("received_at").eq("dedupe_key", notice.dedupe_key).maybeSingle();
    if (readError || !kept?.received_at) return false;
    // A business that spends straight from its Quarter credit already paid for its use: cover after that is never charged again.
    if (typeof directAt === "string" && Date.parse(kept.received_at) >= Date.parse(directAt)) { console.error("custard cover not charged: business spends from its own credit"); return true; }
    const at = new Date(kept.received_at), from = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)), to = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
    const free = Math.max(0, Math.floor(Number(rule.free_per_month ?? 0)));
    let first: string[] = [];
    if (free > 0) {
      const { data, error } = await sb.from("quarter_custard_notices").select("dedupe_key").eq("partner_id", partnerId).eq("event", COVERED)
        .gte("received_at", from.toISOString()).lt("received_at", to.toISOString()).order("received_at", { ascending: true }).order("id", { ascending: true }).limit(free);
      if (error) return false;
      first = (data ?? []).map((r: any) => String(r.dedupe_key));
    }
    if (insideFreeAllowance(first, notice.dedupe_key, rule)) return true;
    const { chargeCreditOnce } = await import("./partner-credit.server");
    const done = await chargeCreditOnce(sb, partnerId, "support", usd, `custard-${notice.dedupe_key}`, { covered_cents: notice.covered_cents, markup_pct: Number(rule.cost_markup_pct ?? 0) });
    return done !== "failed";
  } catch { return false; }
}

/**
 * Receives one notice from Custard AI. Nothing is read or stored until the signature over the raw body checks
 * out. A notice about a business's credit is matched to that business by its Custard AI business ID; what the
 * reserve covered is kept and charged to that business's credit. The answer never carries data.
 */
export async function handleCustardNotice(request: Request, sb: any): Promise<Response> {
  const secret = process.env["QUARTER_CUSTARD_WEBHOOK_SECRET"];
  if (!secret) return json({ error: "not_configured" }, 503);
  const body = await request.text();
  if (body.length > MAX_BODY) return json({ error: "too_large" }, 413);
  if (!(await verifyCustardSignature(request.headers.get("x-custard-signature"), body, secret, Math.floor(Date.now() / 1000)))) return json({ error: "invalid_signature" }, 401);
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return json({ error: "invalid_body" }, 400); }
  if (typeof raw === "object" && raw !== null && "event" in raw && raw.event === "custard.venture.brief_approved") {
    const { acceptVentureNotice } = await import("./venture.server");
    const out = await acceptVentureNotice(sb, raw);
    return json(out.body, out.status);
  }
  // An owner said yes to linking their own Custard AI business: the notice only prompts a read of Custard AI's list.
  if (typeof raw === "object" && raw !== null && "event" in raw && raw.event === "custard.partner.linked") {
    const ref = "external_id" in raw && typeof raw.external_id === "string" ? raw.external_id : "";
    const { adoptLink } = await import("./custard-api.server");
    // A link that cannot be read or saved yet is answered as a failure so the notice is sent again.
    // Only a reference shaped like one of Quarter's own businesses is looked up.
    return AGENT.test(ref) && !(await adoptLink(sb, ref, true)) ? json({ error: "not_saved" }, 500) : json({ ok: true }, 200);
  }
  const notice = readNotice(raw, await sha256Hex(body));
  if (!notice) return json({ error: "invalid_body" }, 400);

  let partnerId: string | null = null;
  let directAt: string | null = null;
  if (notice.workspace_id) {
    const { data } = await sb.from("rails_partners").select("id, custard_direct_at").eq("custard_workspace_id", notice.workspace_id).maybeSingle();
    partnerId = data?.id ?? null; directAt = data?.custard_direct_at ?? null;
  }
  // A finished conversation names the customer helper it was with, which names the business.
  if (!partnerId && notice.agent_id) {
    const { data } = await sb.from("rails_partners").select("id").ilike("support_agent_id", notice.agent_id).limit(2);
    if (data?.length === 1) partnerId = data[0].id ?? null;
  }
  const { error } = await sb.from("quarter_custard_notices").upsert({
    dedupe_key: notice.dedupe_key, event: notice.event, workspace_id: notice.workspace_id, partner_id: partnerId, level: notice.level,
    balance_cents: notice.balance_cents, threshold_cents: notice.threshold_cents, covered_cents: notice.covered_cents, currency: notice.currency,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  // A failed save is answered as a failure so Custard AI sends the notice again.
  if (error) { console.error("custard notice not saved", error.code ?? "unknown"); return json({ error: "not_saved" }, 500); }
  // A charge that could not be written is answered as a failure too: the same notice sent again charges once.
  if (notice.event === COVERED && partnerId && !(await chargeCovered(sb, partnerId, notice, directAt))) { console.error("custard cover not charged"); return json({ error: "not_charged" }, 500); }
  return json({ ok: true }, 200);
}
export { CUSTARD_NOTICE_PATH };

const AGENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Answers kept for ten minutes, so a busy page does not ask Custard AI again for every visitor. */
const known = new Map<string, { ok: boolean; until: number }>();

/**
 * Asks Custard AI whether this assistant's chat may appear on a page at `origin`. When Custard AI adds an
 * address, the assistant appears there by itself. Custard AI's answer always decides; when it cannot be reached
 * at all, the addresses its handover names are used and it is asked again within a minute. An odd address keeps
 * the page's own helper.
 */
export async function assistantMayShow(agent: string, origin: string): Promise<boolean> {
  if (!AGENT.test(agent) || !/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) return false;
  const key = `${agent.toLowerCase()} ${origin.toLowerCase()}`, hit = known.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false, answered = false;
  try {
    const host = new URL(origin).hostname;
    const r = await fetch(`https://custardai.dev/embed/${agent}?host=${encodeURIComponent(host)}`, { method: "GET", redirect: "manual", headers: { "user-agent": "Quarter/1.0 (+https://usequarter.com)", accept: "text/html" }, signal: AbortSignal.timeout(4000) });
    // A block on Quarter's server (403), a busy signal or a fault is no answer; any other refusal is Custard AI saying no.
    answered = r.ok || (![403, 429].includes(r.status) && r.status < 500);
    if (r.ok) ok = chatAllowedOn(r.headers.get("content-security-policy"), origin);
    else console.error("custard chat page not read", r.status);
    await r.body?.cancel();
  } catch (e) { console.error("custard chat page not reached", e instanceof Error ? e.name : "unknown"); }
  if (!answered) ok = namedInHandover(agent, origin);
  if (known.size > 200) known.clear();
  known.set(key, { ok, until: Date.now() + (answered ? 600_000 : 60_000) });
  return ok;
}
