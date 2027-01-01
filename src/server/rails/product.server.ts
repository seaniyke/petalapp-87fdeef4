/**
 * A business's built product, with I/O: starting the build in Petal under Quarter's own building account,
 * moving it on each time someone looks (the dashboard or the background check), and telling the owner once it
 * is online. One product per business. Every step is claimed on the product's own row before it runs, so two
 * screens or a screen and the background check never send the same step twice.
 *
 * Nothing is charged to the business while it is built; the go-live price is fixed when the product is ready.
 */
import { wantsThrift } from "@/lib/quarter-thrift";
import { wantsAkawo, wantsSavings } from "@/lib/quarter-savings";
import { wantsRemit } from "@/lib/quarter-remit";
import { wantsNeobank } from "@/lib/quarter-neobank";
import { wantsCrypto } from "@/lib/quarter-crypto";
import { cleanDesign, designFor } from "@/lib/quarter-app-design";
import { archetype } from "@/lib/quarter-archetypes";
import { isProductPrice } from "@/lib/quarter-product-price";
import { cleanParts, ownWords } from "@/lib/quarter-plan";
import { partitionVerificationDefects } from "@/lib/verification-report";
import { AUTO_FIXES, DAILY_BUILDS, MAX_ATTEMPTS, fixableFindings, fixesItself, NO_REVIEW, bankAddress, holdNote, leakedWording, nextStep, priceFor, pricingFor, productColor, productStyle, forbiddenParts, productPrompt, publicProduct, isHeld, needsApproval, polishPrompt, type Step } from "./product";

const BUILDER_EMAIL = "builds@usequarter.com";
const COLS = "id, partner_id, project_id, turn_id, build_id, state, url, brief, credits, price_usd, attempts, note, told_at, created_at, updated_at, paid_at, trial_started_at, live_project_id, live_url, price_fixed";
let builderId: string | null = null;

/** Quarter's own building account. It owns every built product, apart from any other customer of the builder. */
async function builder(sb: any): Promise<string | null> {
  if (builderId) return builderId;
  const set = process.env["QUARTER_BUILDER_USER_ID"];
  if (set) return (builderId = set);
  const made = await sb.auth.admin.createUser({ email: BUILDER_EMAIL, email_confirm: true, user_metadata: { house_account: "quarter" } });
  const id = made.data?.user?.id ?? (await sb.auth.admin.generateLink({ type: "magiclink", email: BUILDER_EMAIL })).data?.user?.id ?? null;
  return (builderId = typeof id === "string" ? id : null);
}

/**
 * Keeps the building account able to build. What building may cost is held by the daily ceiling on new products.
 * The reason must be one the credit history accepts: an unknown one is refused and leaves the account empty.
 */
async function fund(sb: any, userId: string): Promise<void> {
  const { data } = await sb.from("user_wallets").select("topup_credits_remaining").eq("user_id", userId).maybeSingle();
  if (Number(data?.topup_credits_remaining ?? 0) >= 300) return;
  const { error } = await sb.rpc("grant_credits", { _user_id: userId, _amount: 2000, _bucket: "topup", _reason: "admin_grant", _metadata: { house_account: "quarter" } });
  if (error) console.error("quarter product account not funded", String(error.code ?? "unknown"));
}

const internal = (userId: string) => ({ "Content-Type": "application/json", "x-petal-internal-secret": process.env["BUILDER_SHARED_SECRET"] ?? "", "x-petal-internal-user": userId });

/** Hands the writing to the build server, which keeps going after this request ends. True when it was accepted. */
async function send(sb: any, row: { id: string; partner_id: string; project_id: string; brief: string }, userId: string, origin: string): Promise<boolean> {
  const turnId = crypto.randomUUID();
    const { data: business } = await sb.from("rails_partners").select("parts, app_design, brand_color").eq("id", row.partner_id).maybeSingle();
  // The website starts from the look that fits the app's own design, so the two read as one product.
  // The business's own colour is installed as the primary colour, with its text colour measured, so it is never written by hand.
  const designStyle = productStyle(cleanParts(business?.parts), cleanDesign(business?.app_design), row.partner_id, productColor(business));
  const { data: files } = await sb.from("project_files").select("path, content").eq("project_id", row.project_id).order("path");
  try {
    const res = await fetch(new URL("/api/generate", origin), {
      method: "POST", signal: AbortSignal.timeout(25_000), headers: { ...internal(userId), "x-kimble-durable-dispatch": "1" },
      body: JSON.stringify({ projectId: row.project_id, turnId, messages: [{ role: "user", content: row.brief, ts: Date.now() }], currentFiles: files ?? [], autoPlan: false, planFirst: false, designStyle }),
    });
    void res.body?.cancel().catch(() => undefined);
    // 409: a run for this project is already going, which is what was wanted.
    if (res.status === 409) return true;
    if (!res.ok) { console.error("quarter product not started", res.status); return false; }
    await sb.from("quarter_products").update({ turn_id: turnId }).eq("id", row.id);
    return true;
  } catch (e) { console.error("quarter product not started", e instanceof Error ? e.name : "unknown"); return false; }
}

/** Starts putting the written product online. The trigger gives the same run back for the same code. */
async function ship(sb: any, row: { id: string; project_id: string }, userId: string, origin: string): Promise<void> {
  try {
    const { data: project } = await sb.from("projects").select("revision").eq("id", row.project_id).maybeSingle();
    const res = await fetch(new URL("/api/builds/trigger", origin), {
      method: "POST", signal: AbortSignal.timeout(25_000), headers: internal(userId),
      body: JSON.stringify({ projectId: row.project_id, ...(project?.revision != null ? { revision: Number(project.revision) } : {}) }),
    });
    const out = (await res.json().catch(() => null)) as { buildId?: unknown } | null;
    if (!res.ok || typeof out?.buildId !== "string") { console.error("quarter product not put online", res.status); return; }
    await sb.from("quarter_products").update({ build_id: out.buildId, state: "shipping" }).eq("id", row.id);
  } catch (e) { console.error("quarter product not put online", e instanceof Error ? e.name : "unknown"); }
}

/** The latest facts about a product's project, and what they mean should happen next. */
async function look(sb: any, row: any): Promise<Step> {
  const [{ data: turn }, { data: build }] = await Promise.all([
    sb.from("turns").select("status, committed_revision, ended_at").eq("project_id", row.project_id).order("started_at", { ascending: false }).limit(1).maybeSingle(),
    row.build_id ? sb.from("project_builds").select("status, dist_path, project_revision, verification, ready_at").eq("id", row.build_id).eq("project_id", row.project_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const { data: current } = await sb.from("projects").select("revision").eq("id", row.project_id).maybeSingle();
  if (build?.status === "ready" && current?.revision == null) return { do: "wait" };
  // A correction is still writing against the old ready build: nextStep must see it to ship the new revision.
  if (row.state === "shipping" && build?.status === "ready" && Number(current?.revision) !== Number(build.project_revision)) return row.attempts < MAX_ATTEMPTS ? { do: "ship" } : { do: "fail", note: "current_revision_not_shipped" };
  const url = typeof build?.dist_path === "string" && /^https:\/\//.test(build.dist_path) ? build.dist_path : null;
  // Only what the live check proved about how the website looks is sent back; advice and noise are not.
  const checked = build?.verification as { defects?: unknown; craftChecked?: unknown } | null;
  const findings = partitionVerificationDefects(checked?.defects).visual;
  // The design review is saved after the website goes online: until it says it ran, there is no verdict.
  const reviewed = typeof checked?.craftChecked === "boolean";
  if (checked?.craftChecked === false) findings.push(NO_REVIEW);
  if (row.state === "shipping" && build?.status === "ready") {
    const { data: files, error } = await sb.from("project_files").select("path, content").eq("project_id", row.project_id).like("path", "src/%");
    if (error || !files?.length) findings.push("design review: website wording could not be checked.");
    findings.push(...leakedWording(files ?? []), ...forbiddenParts(files ?? []));
  }
  const rev = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return nextStep(row, turn ? { status: String(turn.status), committed: turn.committed_revision != null, ended_at: turn.ended_at ?? null, revision: rev(turn.committed_revision) } : null, build ? { status: String(build.status), url, revision: rev(build.project_revision), findings, reviewed, ready_at: typeof build.ready_at === "string" ? build.ready_at : null } : null);
}

const AUTO_FIX = "product_auto_repair";
/**
 * How many times Quarter has already corrected this website by itself. Counted for the website as it stands
 * now (its project), so one built again starts with its corrections unused. Unknown counts as used up.
 */
async function fixesDone(sb: any, row: { partner_id: string; project_id: string }): Promise<number> {
  const { count, error } = await sb.from("quarter_owner_actions").select("id", { count: "exact", head: true }).eq("partner_id", row.partner_id).eq("action", AUTO_FIX).eq("detail->>project_id", row.project_id);
  return error || typeof count !== "number" ? AUTO_FIXES : count;
}

/** Writes down one correction Quarter made by itself. False when it could not be written, so it must not be sent. */
async function counted(sb: any, userId: string, row: any, findings: string[]): Promise<boolean> {
  const { error } = await sb.from("quarter_owner_actions").insert({ actor_user_id: userId, partner_id: row.partner_id, action: AUTO_FIX, detail: { product_id: row.id, project_id: row.project_id, build_id: row.build_id, findings } });
  if (error) console.error("quarter product correction not counted", String(error.code ?? "unknown"));
  return !error;
}
/** Puts a website back on hold for Quarter's owner when its correction could not be counted. */
async function holdUncounted(sb: any, row: any, findings: string[]): Promise<void> {
  await sb.from("quarter_products").update({ state: "failed", note: holdNote([...findings, "repair: this correction could not be recorded, so it was not sent."]), updated_at: new Date().toISOString() }).eq("id", row.id).eq("state", "building");
  await (await import("./owner-notice.server")).emailProductStuck(sb, row.partner_id, "website held for your review");
}

/** Moves one product on by at most one step. Safe to call from anywhere, as often as wanted. */
export async function advance(sb: any, row: any, origin: string): Promise<void> {
  const step = await look(sb, row);
  if (step.do === "wait") return;
  // One mover at a time: the row is claimed as it was read, so a second caller finds it already moved.
  // Every send after the first, and every second try at putting it online, counts towards the limit.
  const retry = step.do === "send" || (step.do === "ship" && row.build_id !== null);
  let pricing: { credits: number; price_usd: string } | null = null;
  // The price is fixed by the first finished build; a later correction never raises it.
  if (step.do === "ready" || step.do === "hold") {
    // Aggregate every writing run in the database; an unread or absent bill must not become a zero-cost build.
    const { data: work, error } = await sb.rpc("quarter_product_work", { p_project: row.project_id });
    if (error || work === null || work === undefined) return;
    pricing = pricingFor(row, work);
    if (pricing === null) return;
  }
  // A held website is corrected by Quarter itself first; only what it cannot fix reaches Quarter's owner.
  const mend = step.do === "hold" && fixesItself(step.findings, await fixesDone(sb, row)) ? polishPrompt(fixableFindings(step.findings)) : null;
  const change = mend && step.do === "hold" ? { state: "building", url: step.url, brief: mend, attempts: 0, note: null, ...pricing } : step.do === "ready" ? { state: "ready", url: step.url, live_project_id: null, live_url: null, ...pricing } : step.do === "hold" ? { state: "failed", url: step.url, note: holdNote(step.findings), ...pricing } : step.do === "fail" ? { state: "failed", note: step.note } : retry ? { attempts: row.attempts + 1 } : {};
  const { data: mine } = await sb.from("quarter_products").update({ ...change, updated_at: new Date().toISOString() }).eq("id", row.id).eq("updated_at", row.updated_at).select("id").maybeSingle();
  if (!mine) return;
  if (step.do === "ready") {
    // The website's assistant is allowed on the new address before its owner is told it is ready.
    await (await import("./custard-api.server")).syncProductAddress(sb, row.partner_id, row.url, step.url);
    const notice = await import("./owner-notice.server");
    if (await notice.emailProductReady(sb, row.partner_id, step.url)) await sb.from("quarter_products").update({ told_at: new Date().toISOString() }).eq("id", row.id);
    return;
  }
  if (mend && step.do === "hold") {
    const userId = await builder(sb);
    if (!userId) return;
    // The correction is counted before it is sent: one that cannot be counted is held, never sent uncounted.
    if (!(await counted(sb, userId, row, step.findings))) { await holdUncounted(sb, row, step.findings); return; }
    await fund(sb, userId);
    await send(sb, { ...row, brief: mend }, userId, origin);
    return;
  }
  if (step.do === "fail" || step.do === "hold") { await (await import("./owner-notice.server")).emailProductStuck(sb, row.partner_id, step.do === "hold" ? "website held for your review" : step.note); return; }
  const userId = await builder(sb);
  if (!userId) return;
  if (step.do === "send") { await fund(sb, userId); await send(sb, row, userId, origin); } else await ship(sb, row, userId, origin);
}

/** What a business's owner sees of their product, moved on first when it is still being built. */
export async function productFacts(sb: any, partnerId: string, origin: string | null) {
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  let { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  if (row && origin && (row.state === "building" || row.state === "shipping")) {
    try { await advance(sb, row, origin); ({ data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle()); } catch { console.error("quarter product not moved on"); }
  }
  return { product: publicProduct(row ?? null), can_build: durableAgentEnabled() };
}

/** True within the hour after a build began, the only time "it has started" is still news. */
export const startedLately = (createdAt: unknown, now = Date.now()) => { const at = Date.parse(String(createdAt ?? "")); return Number.isFinite(at) && now - at >= 0 && now - at < 3_600_000; };

type Started = { ok: true; product: ReturnType<typeof publicProduct> } | { ok: false; code: string; message: string };
/** Starts building a business's product from what its owner said. One per business; a second ask returns the first. */
/**
 * What the builder is told for this business: its kind (from the founder's words, or the kind it already is when
 * `keep` says a product is being built again), the switches that kind needs, the app's own design, and the brief.
 */
/** The kinds of product Quarter builds an app around. */
const BUILT_KINDS = ["thrift", "remittance", "crypto", "akawo", "savings", "wallet"];
async function promptFor(p: any, brief: string, bank: string, keep: boolean): Promise<{ prompt: string; settle: (sb: any) => Promise<void> }> {
  // The kind a business already chose (or switched on under Services) stands: the founder's words only name a kind when none is saved.
  const saved = typeof p.product_type === "string" && p.product_type ? String(p.product_type) : null;
  const set = saved && (keep || BUILT_KINDS.includes(saved)) ? saved : null;
  const said = `${String(p.name)} ${brief}`;
  // A founder who describes a thrift product gets thrift groups in the app their website opens, which then opens on their groups.
  const thrift = set ? set === "thrift" : wantsThrift(said);
  // A founder who describes money sent home from abroad gets an app that opens on its links. Thrift, when both are named, leads.
  const remit = set ? set === "remittance" : !thrift && wantsRemit(said);
  // A founder who describes a crypto exchange gets an app that opens on the wallet, with crypto switched on: it is the product, not an add-on.
  const crypto = set ? set === "crypto" : !thrift && !remit && wantsCrypto(said);
  // A founder who describes Akawo, a set amount saved every day with one day kept, gets an app that opens on the saver's card.
  const akawo = set ? set === "akawo" : !thrift && !remit && !crypto && wantsAkawo(said);
  // A founder who describes saving towards a goal gets an app that opens on its customers' goals, with savings switched on.
  const savings = set ? set === "savings" : !thrift && !remit && !crypto && !akawo && wantsSavings(said);
  const wallet = set ? set === "wallet" : !thrift && !remit && !crypto && !akawo && !savings && wantsNeobank(said);
  // What this kind switches on. Nothing is written here: the business is changed only once its build is really under way.
  const switches: Record<string, unknown> = {};
  if (thrift) switches["thrift"] = true;
  if (akawo) switches["akawo"] = true;
  if (savings) switches["savings"] = true;
  let parts = cleanParts(p.parts);
  if (crypto && parts && !parts.includes("crypto")) { parts = cleanParts([...parts, "crypto"]); switches["parts"] = parts ?? ["cards", "crypto", "dollars"]; }
  const named = thrift ? "thrift" : remit ? "remittance" : crypto ? "crypto" : akawo ? "akawo" : savings ? "savings" : wallet ? "wallet" : null;
  // The app gets a design of its own, from the business and the founder's words about how it should feel. One the owner already has stands.
  const kind = named ?? saved;
  const had = cleanDesign(p.app_design);
  const design = had ?? designFor(String(p.id), brief, kind);
  const settle = async (sb: any) => {
    if (Object.keys(switches).length) await sb.from("rails_partners").update(switches).eq("id", p.id);
    // Every kind names the product only when it has no kind yet; a saved one is never replaced.
    if (named && !saved) await sb.from("rails_partners").update({ product_type: named }).eq("id", p.id).is("product_type", null);
    if (!had) await sb.from("rails_partners").update({ app_design: design }).eq("id", p.id).is("app_design", null);
  };
  return { prompt: productPrompt({ name: String(p.name), brief, parts, bank, thrift, remit, wallet, crypto, savings, akawo, design, color: productColor({ brand_color: p.brand_color, app_design: design }) }), settle };
}

export async function startProduct(sb: any, partnerId: string, origin: string): Promise<Started> {
  const no = (code: string, message: string) => ({ ok: false as const, code, message });
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  const existing = async () => publicProduct((await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle()).data ?? null);
  const have = await existing();
  if (have) return { ok: true, product: have };
  if (!durableAgentEnabled() || !process.env["BUILDER_SHARED_SECRET"]) return no("not_here", "Building runs on Quarter's live site. Open your dashboard at usequarter.com and start it there.");
  const { data: p } = await sb.from("rails_partners").select("id, name, status, brief, parts, site_slug, site_host, site_host_status, product_type, app_design, brand_color").eq("id", partnerId).maybeSingle();
  if (!p || (p.status !== "testing" && p.status !== "active")) return no("unavailable", "This business cannot build just now.");
  const { readProductBrief } = await import("./custard-api.server");
  const { buildBrief } = await import("@/lib/quarter-venture");
  let facts;
  try { facts = await readProductBrief(sb, partnerId); } catch { return no("brief_unavailable", "Your approved brief could not be checked. Try again."); }
  // A brief being shaped must be approved first. When no conversation ever began (the business intelligence could
  // not be reached), the founder's own words are enough, as they are for every other business.
  if (needsApproval(facts)) return no("approval_needed", "Read and approve your product brief with your business intelligence first.");
  const brief = facts.approved ? buildBrief(facts.approved) : ownWords(p.brief) ?? "";
  if (brief.length < 12) return no("say_more", "Say what you are building first, in a sentence or two.");
  const bank = bankAddress(p, process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com");
  if (!bank) return no("no_bank", "Your financial services are still being set up. Try again in a moment.");
  const { count } = await sb.from("quarter_products").select("id", { count: "exact", head: true }).gt("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if (typeof count !== "number" || count >= DAILY_BUILDS) return no("busy", "Quarter is building as many products as it can today. Try again tomorrow.");
  const userId = await builder(sb);
  if (!userId) return no("unavailable", "Building could not start just now. Try again in a moment.");
  await fund(sb, userId);
  const { data: project, error: failed } = await sb.from("projects").insert({ owner_id: userId, title: String(p.name).slice(0, 120), slug: "", external_user_id: `quarter:${p.id}` }).select("id").single();
  if (failed || !project) return no("unavailable", "Building could not start just now. Try again in a moment.");
  const { prompt, settle } = await promptFor(p, brief, bank, false);
  const { data: row, error: taken } = await sb.from("quarter_products").insert({ partner_id: p.id, project_id: project.id, brief: prompt }).select(COLS).single();
  if (taken || !row) {
    // Someone else started it a moment ago: theirs stands and this project is not needed.
    await sb.from("projects").delete().eq("id", project.id);
    const theirs = await existing();
    return theirs ? { ok: true, product: theirs } : no("unavailable", "Building could not start just now. Try again in a moment.");
  }
  // The build is this business's now, so its kind, switches and design are saved: a start that lost never touched it.
  await settle(sb);
  // A send that is not accepted is sent again by the next look; the owner still sees it as being built.
  await send(sb, row, userId, origin);
  // The owner is told it has started and that a second email follows when it is ready; a miss never stops the build.
  await (await import("./owner-notice.server")).emailProductStarted(sb, p.id);
  return { ok: true, product: publicProduct(row) };
}

/** Sends one held website back to be corrected, without anyone asking, when the rules allow it. */
async function mendHeld(sb: any, row: any, origin: string): Promise<void> {
  if (!isHeld(row)) return;
  const findings = String(row.note).slice("Held for your review: ".length).split(" | ");
  if (!fixesItself(findings, await fixesDone(sb, row))) return;
  // Only the website that was reviewed is corrected: one that changed since must be checked again first.
  const { data: project } = await sb.from("projects").select("revision").eq("id", row.project_id).maybeSingle();
  const { data: build } = await sb.from("project_builds").select("project_revision, status").eq("id", row.build_id).eq("project_id", row.project_id).maybeSingle();
  if (!project || build?.status !== "ready" || Number(project.revision) !== Number(build.project_revision)) return;
  const userId = await builder(sb);
  if (!userId) return;
  const brief = polishPrompt(fixableFindings(findings));
  const { data: mine } = await sb.from("quarter_products").update({ state: "building", brief, attempts: 0, note: null, updated_at: new Date().toISOString() }).eq("id", row.id).eq("updated_at", row.updated_at).eq("state", "failed").select("id").maybeSingle();
  if (!mine) return;
  if (!(await counted(sb, userId, row, findings))) { await holdUncounted(sb, row, findings); return; }
  await fund(sb, userId);
  await send(sb, { ...row, brief }, userId, origin);
}

/** The background check: moves on products nobody is watching, least recently looked at first. */
export async function sweepProducts(sb: any, origin: string, limit = 5): Promise<{ looked: number }> {
  const { data } = await sb.from("quarter_products").select(COLS).in("state", ["building", "shipping"]).order("updated_at", { ascending: true }).limit(limit);
  for (const row of data ?? []) { try { await advance(sb, row, origin); } catch { console.error("quarter product not moved on"); } }
  // A build whose owner was never told it started (the mail service was down) is told now; once each, by its key.
  // Only a build begun within the hour: a correction to an older product is not a new start.
  for (const row of data ?? []) if (startedLately(row.created_at)) await (await import("./owner-notice.server")).emailProductStarted(sb, row.partner_id);
  // A website held before Quarter corrected them itself (or while the count could not be read) is corrected now.
  const { data: held } = await sb.from("quarter_products").select(COLS).eq("state", "failed").like("note", "Held for your review:%").order("updated_at", { ascending: false }).limit(limit);
  for (const row of held ?? []) { try { await mendHeld(sb, row, origin); } catch { console.error("quarter product not corrected"); } }
  // A ready product whose owner was never told (the mail service was down) is told now.
  const { data: untold } = await sb.from("quarter_products").select("id, partner_id, url").eq("state", "ready").is("told_at", null).limit(limit);
  for (const row of untold ?? []) {
    const notice = await import("./owner-notice.server");
    if (typeof row.url === "string" && (await notice.emailProductReady(sb, row.partner_id, row.url))) await sb.from("quarter_products").update({ told_at: new Date().toISOString() }).eq("id", row.id);
  }
  return { looked: (data ?? []).length };
}

/** Explicit platform-owner decision; callers must authorize with consoleAccess first. */
export async function reviewProduct(sb: any, actor: string, partnerId: string, action: "deliver" | "repair", origin: string) {
  const { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  if (!row || !isHeld(row)) return { ok: false as const, message: "This website is not waiting for review. Refresh and try again." };
  const { data: project } = await sb.from("projects").select("revision, owner_id").eq("id", row.project_id).maybeSingle();
  const { data: build } = await sb.from("project_builds").select("project_revision, status").eq("id", row.build_id).eq("project_id", row.project_id).maybeSingle();
  if (!project || build?.status !== "ready" || Number(project.revision) !== Number(build.project_revision)) return { ok: false as const, message: "The website changed after this review. It must be checked again." };
  if (action === "deliver" && !(row.price_fixed === true && isProductPrice(row.price_usd)) && priceFor(row.credits) !== row.price_usd) return { ok: false as const, message: "The price has not been confirmed yet." };
  const findings = String(row.note).slice("Held for your review: ".length).split(" | ");
  const patch = action === "deliver" ? { state: "ready", note: null, live_project_id: null, live_url: null } : { state: "building", brief: polishPrompt(findings), attempts: 0, note: null };
  const { data: claimed, error } = await sb.from("quarter_products").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id).eq("updated_at", row.updated_at).eq("state", "failed").select("id").maybeSingle();
  if (error || !claimed) return { ok: false as const, message: "This review changed a moment ago. Refresh and try again." };
  await sb.from("quarter_owner_actions").insert({ actor_user_id: actor, partner_id: partnerId, action: `product_${action}`, detail: { product_id: row.id, build_id: row.build_id, findings } });
  if (action === "deliver") {
    await (await import("./custard-api.server")).syncProductAddress(sb, partnerId, row.live_url ?? null, row.url);
    if (await (await import("./owner-notice.server")).emailProductReady(sb, partnerId, row.url)) await sb.from("quarter_products").update({ told_at: new Date().toISOString() }).eq("id", row.id);
  } else {
    await fund(sb, project.owner_id);
    await send(sb, { ...row, brief: patch.brief }, project.owner_id, origin);
  }
  return { ok: true as const, message: action === "deliver" ? "Website delivered." : "Website sent back with the review findings." };
}

/**
 * Builds a business's product again from nothing, as the kind of product it now is and with the builder's current
 * instructions: Quarter's owner asks for it when a product was built before its kind or the design work existed.
 * The website already online stays up until the new one is ready, the app gets a design of its own when it has
 * none, and the price and trial the first build fixed are kept. Callers must authorize with consoleAccess first.
 */
export async function rebuildProduct(sb: any, actor: string, partnerId: string, origin: string) {
  const no = (message: string) => ({ ok: false as const, message });
  const { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  if (!row) return no("This business has no built product yet.");
  // The website that is online now, kept reachable while the new one is written: a ready product's own, or the one
  // an earlier rebuild that did not finish was already keeping. A held website was never delivered, so it keeps none.
  const online = row.state === "ready" && typeof row.url === "string" ? { live_project_id: row.project_id, live_url: row.url }
    : row.state === "failed" && row.live_project_id ? { live_project_id: row.live_project_id, live_url: row.live_url } : null;
  if (!online && !isHeld(row)) return no("This product is still being built. Wait until it has finished.");
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  if (!durableAgentEnabled() || !process.env["BUILDER_SHARED_SECRET"]) return no("Building runs on Quarter's live site. Open the dashboard at usequarter.com and start it there.");
  const { data: p } = await sb.from("rails_partners").select("id, name, status, brief, parts, site_slug, site_host, site_host_status, product_type, app_design, brand_color").eq("id", partnerId).maybeSingle();
  if (!p || (p.status !== "testing" && p.status !== "active")) return no("This business cannot build just now.");
  let facts;
  try { facts = await (await import("./custard-api.server")).readProductBrief(sb, partnerId); } catch { return no("Its approved brief could not be checked. Try again."); }
  const { buildBrief } = await import("@/lib/quarter-venture");
  // The founder's approved brief, else their own words, else what its kind of product is: never an invented idea.
  const kind = archetype(p.product_type);
  const brief = facts.approved ? buildBrief(facts.approved) : ownWords(p.brief) ?? (kind ? `${kind.name}. ${kind.core}` : "");
  if (brief.length < 12) return no("This business has not said what it is building.");
  const bank = bankAddress(p, process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com");
  if (!bank) return no("Its financial services are still being set up.");
  const userId = await builder(sb);
  if (!userId) return no("Building could not start just now. Try again in a moment.");
  const { prompt, settle } = await promptFor(p, brief, bank, true);
  const { data: project, error: failed } = await sb.from("projects").insert({ owner_id: userId, title: String(p.name).slice(0, 120), slug: "", external_user_id: `quarter:${p.id}` }).select("id").single();
  if (failed || !project) return no("Building could not start just now. Try again in a moment.");
  // One mover at a time: the row is claimed as it was read. The address stays, so the old website is still what is online.
  const { data: mine, error } = await sb.from("quarter_products").update({ project_id: project.id, brief: prompt, state: "building", turn_id: null, build_id: null, attempts: 0, note: null, ...(online ?? {}), ...(isProductPrice(row.price_usd) ? { price_fixed: true } : {}), updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("updated_at", row.updated_at).select(COLS).maybeSingle();
  if (error || !mine) {
    await sb.from("projects").delete().eq("id", project.id);
    return no("This product changed a moment ago. Refresh and try again.");
  }
  await settle(sb);
  await sb.from("quarter_owner_actions").insert({ actor_user_id: actor, partner_id: partnerId, action: "product_rebuild", detail: { product_id: row.id, from_project: row.project_id, to_project: project.id } });
  await fund(sb, userId);
  // A send that is not accepted is sent again by the next look.
  await send(sb, mine, userId, origin);
  return { ok: true as const, message: "The product is being built again." };
}
