import { CUSTARD_NOTICE_PATH, chatAllowedOn, readNotice, sha256Hex, verifyCustardSignature } from "./custard";

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const MAX_BODY = 64 * 1024;

/**
 * Receives one notice from Custard AI. Nothing is read or stored until the signature over the raw body checks
 * out. A notice about a business's credit is matched to that business by its Custard AI business ID; what the
 * reserve covered is kept so it can be taken from that business's earnings. The answer never carries data.
 */
export async function handleCustardNotice(request: Request, sb: any): Promise<Response> {
  const secret = process.env["QUARTER_CUSTARD_WEBHOOK_SECRET"];
  if (!secret) return json({ error: "not_configured" }, 503);
  const body = await request.text();
  if (body.length > MAX_BODY) return json({ error: "too_large" }, 413);
  if (!(await verifyCustardSignature(request.headers.get("x-custard-signature"), body, secret, Math.floor(Date.now() / 1000)))) return json({ error: "invalid_signature" }, 401);
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return json({ error: "invalid_body" }, 400); }
  const notice = readNotice(raw, await sha256Hex(body));
  if (!notice) return json({ error: "invalid_body" }, 400);

  let partnerId: string | null = null;
  if (notice.workspace_id) {
    const { data } = await sb.from("rails_partners").select("id").eq("custard_workspace_id", notice.workspace_id).maybeSingle();
    partnerId = data?.id ?? null;
  }
  const { error } = await sb.from("quarter_custard_notices").upsert({
    dedupe_key: notice.dedupe_key, event: notice.event, workspace_id: notice.workspace_id, partner_id: partnerId, level: notice.level,
    balance_cents: notice.balance_cents, threshold_cents: notice.threshold_cents, covered_cents: notice.covered_cents, currency: notice.currency,
  }, { onConflict: "dedupe_key", ignoreDuplicates: true });
  // A failed save is answered as a failure so Custard AI sends the notice again.
  if (error) { console.error("custard notice not saved", error.code ?? "unknown"); return json({ error: "not_saved" }, 500); }
  return json({ ok: true }, 200);
}
export { CUSTARD_NOTICE_PATH };

const AGENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Answers kept for ten minutes, so a busy page does not ask Custard AI again for every visitor. */
const known = new Map<string, { ok: boolean; until: number }>();

/**
 * Asks Custard AI whether this assistant's chat may appear on a page at `origin`. When Custard AI adds an
 * address, the assistant appears there by itself. Any doubt (no answer, an odd address) keeps the page's own helper.
 */
export async function assistantMayShow(agent: string, origin: string): Promise<boolean> {
  if (!AGENT.test(agent) || !/^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(origin)) return false;
  const key = `${agent.toLowerCase()} ${origin.toLowerCase()}`, hit = known.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false;
  try {
    const host = new URL(origin).hostname;
    const r = await fetch(`https://custardai.dev/embed/${agent}?host=${encodeURIComponent(host)}`, { method: "GET", redirect: "error", signal: AbortSignal.timeout(4000) });
    ok = r.ok && chatAllowedOn(r.headers.get("content-security-policy"), origin);
    await r.body?.cancel();
  } catch { ok = false; }
  if (known.size > 200) known.clear();
  known.set(key, { ok, until: Date.now() + 600_000 });
  return ok;
}
