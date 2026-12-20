/**
 * Quarter's calls to Custard AI (its reply of 18 Dec 2026), all in one place: a business's own co-founder, what its
 * customers' helper has been doing, and telling Custard AI a bank's own web address. Quarter's key stays here and is
 * never logged or returned. A business Custard AI has not linked to Quarter has no co-founder; nothing is made up.
 */
import { chiefUrl, cofounderName, helperActivity, type HelperActivity } from "./custard";

const BASE = "https://custardai.dev/api/public/v1";
// Redirects are never followed: "manual", not "error", which the live server refuses outright and so reached nothing.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call(method: "GET" | "POST" | "DELETE", path: string, body?: unknown, waitMs = 8000): Promise<{ status: number; data: any } | null> {
  const key = process.env["QUARTER_CUSTARD_API_KEY"];
  if (!key) return null;
  try {
    const r = await fetch(`${BASE}${path}`, {
      method, redirect: "manual", signal: AbortSignal.timeout(waitMs),
      headers: { authorization: `Bearer ${key}`, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data: any = null;
    try { data = await r.json(); } catch { /* not an answer Quarter can read */ }
    return { status: r.status, data };
  } catch (e) { console.error("custard api not reached", method, path.split("/").slice(0, 2).join("/"), e instanceof Error ? e.name : "unknown"); return null; }
}

/** The Custard AI business this Quarter business is linked to, and its customer helper. */
async function linkOf(sb: any, partnerId: string): Promise<{ workspace: string | null; staff: string | null }> {
  const { data } = await sb.from("rails_partners").select("custard_workspace_id, support_agent_id").eq("id", partnerId).maybeSingle();
  const ws = typeof data?.custard_workspace_id === "string" && UUID.test(data.custard_workspace_id) ? data.custard_workspace_id : null;
  return { workspace: ws, staff: typeof data?.support_agent_id === "string" && UUID.test(data.support_agent_id) ? data.support_agent_id : null };
}

/** Custard AI's list of linked businesses, kept for two minutes so opening the studio does not ask again each time. */
let listed: { at: number; data: unknown } | null = null;
async function linked(): Promise<unknown> {
  if (listed && Date.now() - listed.at < 120_000) return listed.data;
  const r = await call("GET", "/partners");
  if (!r || r.status !== 200) return listed?.data ?? null;
  listed = { at: Date.now(), data: r.data };
  return r.data;
}

export type CofounderFacts = { linked: false } | { linked: true; name: string; activity: HelperActivity | null };
/** Whether this business has its own co-founder, what he is called, and what its customers' helper did lately. */
export async function cofounderFacts(sb: any, partnerId: string): Promise<CofounderFacts> {
  const { workspace } = await linkOf(sb, partnerId);
  if (!workspace) return { linked: false };
  const list = await linked();
  return { linked: true, name: cofounderName(list, workspace), activity: helperActivity(list, workspace) };
}

/**
 * Opens this business's own co-founder for its signed-in owner: a one-time address for Custard AI's own screen,
 * good for a few minutes. It reaches only this business's Custard AI workspace, never another's.
 */
export async function cofounderOpen(sb: any, partnerId: string, email: string | null): Promise<{ ok: true; url: string } | { ok: false; code: string; message: string }> {
  const { workspace } = await linkOf(sb, partnerId);
  if (!workspace) return { ok: false, code: "not_linked", message: "Your co-founder is not set up for this business yet." };
  const r = await call("POST", `/partners/${workspace}/executive-session`, email ? { owner: { email } } : {});
  const url = r?.status === 200 && r.data?.ok === true ? chiefUrl(r.data.url) : null;
  if (!url) {
    if (r) console.error("custard co-founder not opened", r.status, typeof r.data?.error === "string" ? r.data.error.slice(0, 40) : "unknown");
    return r?.status === 404 ? { ok: false, code: "not_linked", message: "Your co-founder is not set up for this business yet." } : { ok: false, code: "unavailable", message: "Your co-founder could not be reached just now. Try again in a moment." };
  }
  return { ok: true, url };
}

/**
 * Tells Custard AI a bank's own web address, so its customer helper may appear there, and takes the old one off.
 * Never stops the address being saved: a miss is logged and the address still works without the helper.
 */
export async function syncBankAddress(sb: any, partnerId: string, before: string | null, after: string | null): Promise<void> {
  if (before === after) return;
  try {
    const { workspace, staff } = await linkOf(sb, partnerId);
    if (!workspace) return;
    // Both at once and briefly: the owner is waiting on the save's answer, which is already written.
    await Promise.all([
      before ? call("DELETE", `/partners/${workspace}/websites`, { host: before }, 3000).then((r) => { if (!r || r.status >= 400) console.error("custard address not removed", r?.status ?? "unreached"); }) : null,
      after ? call("POST", `/partners/${workspace}/websites`, { host: after, ...(staff ? { staff_id: staff } : {}) }, 3000).then((r) => { if (!r || r.status >= 400) console.error("custard address not added", r?.status ?? "unreached"); }) : null,
    ]);
  } catch { console.error("custard address not synced"); }
}
