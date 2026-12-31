/**
 * Quarter's calls to Custard AI (its reply of 18 Dec 2026), all in one place: a business's own co-founder, what its
 * customers' helper has been doing, and telling Custard AI a bank's own web address. Quarter's key stays here and is
 * never logged or returned. A business Custard AI has not linked to Quarter has no co-founder; nothing is made up.
 */
import { chiefUrl, cofounderName, helperActivity, linkRequestBody, linkedPartner, openingRequest, readLinkAsk, readOpening, OPENING_RETRY_MINUTES, OPENING_WAIT_HOURS, type HelperActivity } from "./custard";
import { GUIDANCE_VERSION, actionsBody, guidanceBody, knowledgeMatches, receptionBody } from "./custard-guidance";
import { PATH_WORDS, cleanParts, ownWords, programGuide, programOf, startPathOf } from "@/lib/quarter-plan";
import { archetypeOf } from "@/lib/quarter-archetypes";

const BASE = "https://custardai.dev/api/public/v1";
// Redirects are never followed: "manual", not "error", which the live server refuses outright and so reached nothing.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function call(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, waitMs = 8000): Promise<{ status: number; data: any } | null> {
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

/** Custard AI's list of every linked business, for the platform owner's own screen. */
export const linkedBusinesses = (): Promise<unknown> => linked();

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
  if (!workspace) return { ok: false, code: "not_linked", message: "Your business intelligence is not set up for this business yet." };
  const r = await call("POST", `/partners/${workspace}/executive-session`, email ? { owner: { email } } : {});
  const url = r?.status === 200 && r.data?.ok === true ? chiefUrl(r.data.url) : null;
  if (!url) {
    if (r) console.error("custard co-founder not opened", r.status, typeof r.data?.error === "string" ? r.data.error.slice(0, 40) : "unknown");
    return r?.status === 404 ? { ok: false, code: "not_linked", message: "Your business intelligence is not set up for this business yet." } : { ok: false, code: "unavailable", message: "Your business intelligence could not be reached just now. Try again in a moment." };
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

/**
 * Tells Custard AI where a business's built website lives, so its assistant may greet visitors there, and takes
 * the last build's own address off. True when every address was accepted. Never stops a delivery: a miss is
 * logged and the next build of the website asks again.
 */
export async function syncProductAddress(sb: any, partnerId: string, before: unknown, after: unknown): Promise<boolean> {
  try {
    const { productHosts, receptionStaff } = await import("./product");
    const now = productHosts(after);
    if (!now.length) return false;
    const { data } = await sb.from("rails_partners").select("custard_workspace_id, support_agent_id, assistant_enabled").eq("id", partnerId).maybeSingle();
    const workspace = typeof data?.custard_workspace_id === "string" && UUID.test(data.custard_workspace_id) ? data.custard_workspace_id : null;
    const staff = receptionStaff(data);
    if (!workspace || !staff) return false;
    const gone = productHosts(before).filter((h) => !now.includes(h));
    const [added] = await Promise.all([
      Promise.all(now.map((host) => call("POST", `/partners/${workspace}/websites`, { host, staff_id: staff }, 4000))),
      ...gone.map((host) => call("DELETE", `/partners/${workspace}/websites`, { host }, 4000)),
    ]);
    const ok = added.every((r) => r !== null && r.status < 400);
    if (!ok) console.error("custard product address not added", added.map((r) => r?.status ?? "unreached").join(","));
    return ok;
  } catch { console.error("custard product address not synced"); return false; }
}

/**
 * Sends a linked business's co-founder Quarter's guidance and its dashboard actions, once per version. The business
 * is claimed before Custard AI is asked, so two open screens send once; a miss gives the claim back and is tried
 * again the next time the dashboard opens. Never fails the owner's page.
 */
export async function sendGuidance(sb: any, partnerId: string, workspace: string, sent: unknown): Promise<void> {
  if (!UUID.test(workspace) || (typeof sent === "number" && sent >= GUIDANCE_VERSION)) return;
  let claimed = false, confirmed = false;
  try {
    const { data: row } = await sb.from("rails_partners").update({ custard_guidance_version: GUIDANCE_VERSION }).eq("id", partnerId)
      .or(`custard_guidance_version.is.null,custard_guidance_version.lt.${GUIDANCE_VERSION}`).select("id").maybeSingle();
    if (!row) return;
    claimed = true;
    const [kn, ea] = await Promise.all([call("GET", `/partners/${workspace}/knowledge`), call("GET", `/partners/${workspace}/executive-actions`)]);
    const words = kn?.status === 200 ? guidanceBody(kn.data) : null, actions = ea?.status === 200 ? actionsBody(ea.data) : null;
    const [a, b] = await Promise.all([
      words ? call("PUT", `/partners/${workspace}/knowledge`, words) : null,
      actions ? call("PUT", `/partners/${workspace}/executive-actions`, actions) : null,
    ]);
    if (words && a?.status === 200 && a.data?.ok === true && b?.status === 200 && b.data?.ok === true) {
      const saved = await call("GET", `/partners/${workspace}/knowledge`);
      if (saved?.status === 200 && knowledgeMatches(saved.data, words)) { confirmed = true; return; }
      console.error("custard guidance readback incomplete");
    }
    console.error("custard guidance not sent", words ? a?.status ?? "unreached" : "unread", actions ? b?.status ?? "unreached" : "unread");
  } catch (e) { console.error("custard guidance not sent", e instanceof Error ? e.name : "unknown"); }
  finally {
    if (claimed && !confirmed) {
      try { await sb.from("rails_partners").update({ custard_guidance_version: typeof sent === "number" ? sent : null }).eq("id", partnerId).eq("custard_guidance_version", GUIDANCE_VERSION); }
      catch { console.error("custard guidance retry claim not released"); }
    }
  }
}

/**
 * Saves what Quarter's own receptionist knows (the public pages' chat) in Quarter's own Custard AI workspace. The
 * save replaces the list, so entries Quarter does not own are sent back as read, and it counts only when every
 * entry reads back intact. Run by `scripts/send-quarter-reception.ts` after the words change.
 */
export async function sendReception(): Promise<{ ok: true; entries: number; kept: number } | { ok: false; reason: string }> {
  const now = await call("GET", "/knowledge");
  const words = now?.status === 200 ? receptionBody(now.data) : null;
  if (!words) return { ok: false, reason: now ? `unread_${now.status}` : "unreached" };
  const put = await call("PUT", "/knowledge", words, 15_000);
  if (put?.status !== 200 || put.data?.ok !== true) return { ok: false, reason: put ? `refused_${put.status}` : "unreached" };
  const saved = await call("GET", "/knowledge");
  if (saved?.status !== 200 || !knowledgeMatches(saved.data, words)) return { ok: false, reason: "readback_incomplete" };
  const own = words.items.filter((i) => i["internal"] === false && i["category"] === "service").length;
  return { ok: true, entries: words.items.length, kept: words.items.length - own };
}

export type CofounderSetup = { state: "linked" | "connecting" | "waiting" | "none" };
/**
 * Opens a new founder's own business in Custard AI (its letter of 21 Dec 2026): their own co-founder and their
 * customers' helper, in one request that is safe to repeat (Quarter's business id names it). It runs once the
 * owner has said what they are building, only for an email the sign-in service confirmed, and at most once per
 * wait per business however many screens ask. Opening costs nothing; nothing here ever fails the owner's page.
 */
export async function openBusiness(sb: any, partnerId: string, refresh = false): Promise<CofounderSetup> {
  try {
    const { data: p } = await sb.from("rails_partners").select("id, name, status, brief, start_path, webhook_url, embed_origins, parts, card_funding, owner_user_id, custard_workspace_id, support_agent_id, custard_link_state, custard_guidance_version, custard_mode").eq("id", partnerId).maybeSingle();
    if (!p) return { state: "none" };
    const { ensurePartnerPath } = await import("./venture.server");
    const path = await ensurePartnerPath(sb, p);
    const mode = path === "build" && p.status === "testing" ? "venture" : "default";
    if (p.custard_workspace_id && (p.custard_mode === mode || (mode === "default" && p.custard_mode !== "venture")) && !refresh) { await sendGuidance(sb, p.id, p.custard_workspace_id, p.custard_guidance_version); return { state: "linked" }; }
    const held: CofounderSetup = { state: p.custard_link_state === "owner_has_account" ? "connecting" : "waiting" };
    if (!p.owner_user_id || (p.status !== "testing" && p.status !== "active")) return { state: "none" };
    // An owner who was asked to link their own Custard AI business may have said yes since the last look.
    if (!p.custard_workspace_id && p.custard_link_state === "owner_has_account" && await adoptLink(sb, p.id)) return { state: "linked" };
    const { data: account } = await sb.auth.admin.getUserById(p.owner_user_id);
    const user = account?.user, meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const parts = cleanParts(p.parts);
    // The owner's own words when there are any. Launch and Embed need none, so their path's description stands in;
    // a business building something new waits until it has said what.
    const lead = ownWords(p.brief) ?? (path === "build" ? null : PATH_WORDS[path].idea);
    // A business building its own product is named by what it builds, never by a service: its kind when its words
    // name one, otherwise the conversation settles it.
    const kind = path === "build" && lead ? archetypeOf(lead) : null;
    const brief = !lead ? null : path === "build"
      ? `${lead.slice(0, 600)}\nProduct type: ${kind ? `${kind.name}. Find out: ${kind.ask}` : "not settled yet, ask what it does"}. Every product includes sign-in, identity checks, accounts, transfers, bills and support; ask which of cards, crypto, dollars and rewards its customers need. Business approval, identity checks and payment security remain required.`
      : `${lead.slice(0, 600)}\nSelected program: ${programOf(parts) ?? "custom"}. ${programGuide(parts, p.card_funding === "float")} Only use the services selected in Quarter. No new website is required to connect an existing app. Business approval, identity checks and payment security remain required.`;
    const body = openingRequest({ id: p.id, name: p.name, brief, email: user?.email, emailConfirmed: Boolean(user?.email_confirmed_at), ownerName: meta["full_name"] ?? meta["name"], ...(path === "build" || p.custard_workspace_id ? { mode } : {}) });
    if (!body) return { state: "none" };
    if (p.custard_workspace_id) {
      const r = await call("POST", "/partners", body);
      const answer = readOpening(r?.status ?? null, r?.data, p.id);
      // A business its owner linked from an account of their own keeps the mode it has there: Quarter cannot change it.
      if (answer.kind === "has_account") { await sendGuidance(sb, p.id, p.custard_workspace_id, p.custard_guidance_version); return { state: "linked" }; }
      if (answer.kind !== "opened" || answer.workspace !== p.custard_workspace_id || (answer.mode !== mode && !(mode === "default" && !answer.mode))) return { state: "waiting" };
      const { error } = await sb.from("rails_partners").update({ custard_mode: mode }).eq("id", p.id).eq("custard_workspace_id", answer.workspace);
      if (error) return { state: "waiting" };
      listed = null; await sendGuidance(sb, p.id, answer.workspace, p.custard_guidance_version);
      return { state: "linked" };
    }
    // One asker at a time: the row is claimed before Custard AI is called, so two open screens send one request.
    const wait = p.custard_link_state === "owner_has_account" ? OPENING_WAIT_HOURS * 60 : OPENING_RETRY_MINUTES;
    const now = Date.now(), before = new Date(now - wait * 60_000).toISOString();
    const { data: claimed } = await sb.from("rails_partners").update({ custard_link_checked_at: new Date(now).toISOString() }).eq("id", p.id).is("custard_workspace_id", null)
      .or(`custard_link_checked_at.is.null,custard_link_checked_at.lt.${before}`).select("id").maybeSingle();
    if (!claimed) return held;
    const r = await call("POST", "/partners", body, 12_000);
    const answer = readOpening(r?.status ?? null, r?.data, p.id);
    if (answer.kind === "has_account") {
      await sb.from("rails_partners").update({ custard_link_state: "owner_has_account" }).eq("id", p.id).is("custard_workspace_id", null);
      // The owner is asked, in their own Custard AI, to link the business they already have. Asking links nothing;
      // their yes does, and Quarter then reads the link from Custard AI's list (adoptLink).
      const asked = await askLink(p.id, user?.email, Boolean(user?.email_confirmed_at));
      if (asked === "linked" && await adoptLink(sb, p.id, true)) return { state: "linked" };
      await (await import("./owner-notice.server")).emailCustardAccount(sb, p.id);
      return { state: "connecting" };
    }
    if (answer.kind === "later") { console.error("custard business not opened", answer.code); return held; }
    const { data: saved, error } = await sb.from("rails_partners").update({
      custard_workspace_id: answer.workspace, custard_mode: answer.mode ?? null, custard_link_state: null, updated_at: new Date().toISOString(),
      ...(answer.staff && !p.support_agent_id ? { support_agent_id: answer.staff } : {}),
    }).eq("id", p.id).is("custard_workspace_id", null).select("id").maybeSingle();
    if (error) { console.error("custard business not saved", String(error.code ?? "unknown")); return held; }
    if (saved) { listed = null; await sendGuidance(sb, p.id, answer.workspace, null); }
    return { state: "linked" };
  } catch (e) { console.error("custard business not opened", e instanceof Error ? e.name : "unknown"); return { state: "none" }; }
}

/**
 * Asks the owner of an existing Custard AI account to link their business to this Quarter business. Safe to
 * repeat: Custard AI keeps one open request per owner and answers the same one again.
 */
export async function askLink(partnerId: string, email: unknown, emailConfirmed: boolean): Promise<"asked" | "linked" | "later"> {
  const body = linkRequestBody({ id: partnerId, email, emailConfirmed });
  if (!body) return "later";
  const r = await call("POST", "/partners/link-requests", body, 12_000);
  const answer = readLinkAsk(r?.status ?? null, r?.data);
  if (answer.kind === "later") console.error("custard link not asked", answer.code);
  return answer.kind;
}

/**
 * Saves the Custard AI business its owner linked to this Quarter business. The link is read from Custard AI's
 * own list and counted only when it names this very business; a notice or a page only prompts the read. A
 * business that already has a workspace is never changed. True when the business is linked afterwards.
 */
export async function adoptLink(sb: any, partnerId: string, fresh = false): Promise<boolean> {
  try {
    if (!UUID.test(partnerId)) return false;
    if (fresh) listed = null;
    const found = linkedPartner(await linked(), partnerId);
    if (!found) return false;
    const { data: p } = await sb.from("rails_partners").select("id, custard_workspace_id, support_agent_id").eq("id", partnerId).maybeSingle();
    if (!p) return false;
    if (p.custard_workspace_id) return String(p.custard_workspace_id).toLowerCase() === found.workspace;
    const { data: saved, error } = await sb.from("rails_partners").update({
      custard_workspace_id: found.workspace, custard_mode: found.mode, custard_link_state: null, updated_at: new Date().toISOString(),
      // Its own helper replaces nothing but an empty or unusable entry.
      ...(found.staff && !UUID.test(String(p.support_agent_id ?? "")) ? { support_agent_id: found.staff } : {}),
    }).eq("id", partnerId).is("custard_workspace_id", null).select("id").maybeSingle();
    if (error) { console.error("custard link not saved", String(error.code ?? "unknown")); return false; }
    if (saved) await sendGuidance(sb, partnerId, found.workspace, null);
    return true;
  } catch (e) { console.error("custard link not saved", e instanceof Error ? e.name : "unknown"); return false; }
}

/** Reads only the approved brief from this partner's already-bound workspace. */
export async function readProductBrief(sb: any, partnerId: string) {
  const { storedBrief, storeBrief, ensurePartnerPath } = await import("./venture.server");
  const { ApprovedBrief } = await import("@/lib/quarter-venture");
  const { data: p, error } = await sb.from("rails_partners").select("id,custard_workspace_id,start_path,custard_mode,brief,parts,webhook_url,embed_origins").eq("id", partnerId).maybeSingle();
  if (error) throw new Error("Business could not be read");
  if (!p || await ensurePartnerPath(sb, p) !== "build") return { approved: null, status: "not_started" as const, revising: false, available: false, venture: false };
  let approved = await storedBrief(sb, partnerId);
  const venture = p.custard_mode === "venture";
  if (!p.custard_workspace_id) return { approved, status: approved ? "approved" as const : "not_started" as const, revising: false, available: false, venture };
  const r = await call("GET", `/partners/${p.custard_workspace_id}/brief`, undefined, 3000);
  const d = r?.data;
  const valid = r?.status === 200 && d && ["not_started", "drafting", "approved"].includes(d.status) && typeof d.revising === "boolean" && ["default", "venture"].includes(d.mode);
  if (!valid) return { approved, status: approved ? "approved" as const : "not_started" as const, revising: false, available: false, venture };
  if (d.status === "approved") {
    const parsed = ApprovedBrief.safeParse(d);
    if (!parsed.success) throw new Error("Approved brief is invalid");
    if (!await storeBrief(sb, partnerId, p.custard_workspace_id, parsed.data)) throw new Error("Brief workspace changed");
    approved = await storedBrief(sb, partnerId);
  } else if (d.brief !== null) throw new Error("Unapproved brief refused");
  return { approved, status: approved ? "approved" as const : d.status as "drafting" | "not_started", revising: d.revising, available: true, venture };
}
