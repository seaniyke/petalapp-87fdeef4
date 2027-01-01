import { cleanParts, isStartPath, startPathOf, type StartPath } from "@/lib/quarter-plan";
import { ApprovedBrief, VentureNotice, type ApprovedProductBrief } from "@/lib/quarter-venture";

/** One atomic authority for notice delivery and the readable approved-brief endpoint. */
export async function storeBrief(sb: any, partner: string, workspace: string, value: ApprovedProductBrief): Promise<boolean> {
  const { data, error } = await sb.rpc("quarter_store_product_brief", { p_partner: partner, p_workspace: workspace, p_brief_id: value.brief_id, p_version: value.version, p_approved_at: value.approved_at, p_schema: value.schema, p_brief: value.brief });
  if (error) throw new Error("Brief could not be saved");
  return data === true;
}
export async function storedBrief(sb: any, partner: string): Promise<ApprovedProductBrief | null> {
  const { data, error } = await sb.from("rails_product_briefs").select("schema,brief_id,version,approved_at,brief").eq("partner_id", partner).maybeSingle();
  if (error) throw new Error("Brief could not be read");
  if (!data) return null;
  const read = ApprovedBrief.safeParse(data);
  if (!read.success) throw new Error("Stored brief is invalid");
  return read.data;
}
/** Called only after the existing raw-body signature verification. No build or billing is triggered. */
export async function acceptVentureNotice(sb: any, raw: unknown): Promise<{ status: number; body: unknown }> {
  const parsed = VentureNotice.safeParse(raw);
  if (!parsed.success) return { status: 400, body: { error: "invalid_brief" } };
  const n = parsed.data;
  const { data, error } = await sb.from("rails_partners").select("id,start_path,brief,parts,webhook_url,embed_origins").eq("custard_workspace_id", n.workspace_id).eq("id", n.external_id).maybeSingle();
  if (error) return { status: 503, body: { error: "try_again" } };
  if (!data) return { status: 400, body: { error: "workspace_mismatch" } };
  // An approval already in flight when the owner leaves Build is acknowledged but not applied.
  let path; try { path = await ensurePartnerPath(sb, data); } catch { return { status: 503, body: { error: "try_again" } }; }
  if (path !== "build") return { status: 200, body: { ok: true, ignored: true } };
  try { await storeBrief(sb, data.id, n.workspace_id, n); return { status: 200, body: { ok: true } }; }
  catch { return { status: 503, body: { error: "try_again" } }; }
}

/** "Connected" means one thing everywhere: one of the business's keys has been used. A read that fails counts as not yet. */
export async function usedKey(sb: any, partnerId: string): Promise<boolean> {
  const { data } = await sb.from("rails_partner_keys").select("id").eq("partner_id", partnerId).not("last_used_at", "is", null).limit(1);
  return Array.isArray(data) && data.length > 0;
}

/** Persist the same derived path used by the dashboard, without overwriting a concurrent owner's switch. */
export async function ensurePartnerPath(sb: any, p: any): Promise<StartPath> {
  if (isStartPath(p.start_path)) return p.start_path;
  const path = startPathOf({ saved: p.start_path, brief: typeof p.brief === "string" ? p.brief : null, parts: cleanParts(p.parts), connected: await usedKey(sb, p.id) });
  const { data, error } = await sb.from("rails_partners").update({ start_path: path }).eq("id", p.id).is("start_path", null).select("start_path").maybeSingle();
  if (error) throw new Error("Product path could not be saved");
  if (data && isStartPath(data.start_path)) return data.start_path;
  const { data: current, error: readError } = await sb.from("rails_partners").select("start_path").eq("id", p.id).maybeSingle();
  if (readError || !isStartPath(current?.start_path)) throw new Error("Product path could not be read");
  return current.start_path;
}
