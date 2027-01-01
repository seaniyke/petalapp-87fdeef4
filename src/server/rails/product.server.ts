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
import { isProductPrice, modulesOn, standardPrice } from "@/lib/quarter-product-price";
import { cleanParts, ownWords } from "@/lib/quarter-plan";
import { partitionVerificationDefects } from "@/lib/verification-report";
import { offersOf, type Offers } from "@/lib/quarter-app-catalogue";
import { projectAuthoredFiles } from "@/server/scaffold-ownership.server";
import { AUTO_FIXES, DAILY_BUILDS, DAILY_CHANGES, MAX_ATTEMPTS, changeFixPrompt, changeNote, changeWorking, cleanAsk, editPrompt, fixedAddress, nextChangeStep, publicChange, undoable, CHANGE_NOTES, type ChangeNote, fixableFindings, fixesItself, NO_REVIEW, bankAddress, holdNote, leakedWording, nextStep, pricingFor, productColor, productStyle, forbiddenParts, appFindings, NO_SIGN_IN, productPrompt, publicProduct, isHeld, needsApproval, polishPrompt, type Step } from "./product";

const BUILDER_EMAIL = "builds@usequarter.com";
const COLS = "id, partner_id, project_id, turn_id, build_id, state, url, brief, credits, price_usd, attempts, note, told_at, created_at, updated_at, paid_at, trial_started_at, live_project_id, live_url, price_fixed, app";
/** A change a business asked for on its finished website. It runs beside the product's own row, never on it. */
const CHANGES = "quarter_product_changes";
const CHANGE_COLS = "id, partner_id, product_id, project_id, words, brief, state, turn_id, build_id, attempts, from_build_id, from_url, work_before, to_url, note, created_at, updated_at, finished_at";
const WORKING = ["building", "shipping"];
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
async function send(sb: any, row: { id: string; partner_id: string; project_id: string; brief: string }, userId: string, origin: string, table = "quarter_products"): Promise<boolean> {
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
    await sb.from(table).update({ turn_id: turnId }).eq("id", row.id);
    return true;
  } catch (e) { console.error("quarter product not started", e instanceof Error ? e.name : "unknown"); return false; }
}

/** Starts putting the written product online. The trigger gives the same run back for the same code. */
async function ship(sb: any, row: { id: string; project_id: string }, userId: string, origin: string, table = "quarter_products"): Promise<void> {
  try {
    const { data: project } = await sb.from("projects").select("revision").eq("id", row.project_id).maybeSingle();
    const res = await fetch(new URL("/api/builds/trigger", origin), {
      method: "POST", signal: AbortSignal.timeout(25_000), headers: internal(userId),
      body: JSON.stringify({ projectId: row.project_id, ...(project?.revision != null ? { revision: Number(project.revision) } : {}) }),
    });
    const out = (await res.json().catch(() => null)) as { buildId?: unknown } | null;
    if (!res.ok || typeof out?.buildId !== "string") { console.error("quarter product not put online", res.status); return; }
    await sb.from(table).update({ build_id: out.buildId, state: "shipping" }).eq("id", row.id);
  } catch (e) { console.error("quarter product not put online", e instanceof Error ? e.name : "unknown"); }
}

/**
 * The latest facts about a product's project, and what they mean should happen next. For a change (`since`, when
 * it was asked for) only writing begun after that moment counts: an older run belongs to an earlier version.
 */
/** What a product built with its customers' app may use: what its business has switched on now. Null for a product built without one. */
async function appOf(sb: any, row: { partner_id: string; app?: unknown; product_id?: unknown }): Promise<Offers | null> {
  // A change carries its product's id, not the mark itself.
  const app = typeof row.product_id === "string" ? (await sb.from("quarter_products").select("app").eq("id", row.product_id).maybeSingle()).data?.app : row.app;
  return app === true ? (await import("./app-door.server")).offersOfPartner(sb, row.partner_id) : null;
}

async function look(sb: any, row: any, since?: string): Promise<Step> {
  let turns = sb.from("turns").select("status, committed_revision, ended_at").eq("project_id", row.project_id);
  if (since) turns = turns.gte("started_at", since);
  const [{ data: turn }, { data: build }] = await Promise.all([
    turns.order("started_at", { ascending: false }).limit(1).maybeSingle(),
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
    // Only what the builder wrote is read: the starter parts every project ships with (unused examples, a demo
    // banner block) are Quarter's own files, are not on any page and can never be corrected by the builder.
    const written = projectAuthoredFiles((files ?? []) as Array<{ path: string; content: string }>);
    findings.push(...leakedWording(written), ...forbiddenParts(written));
    // A product built with its customers' app: what its own code reads, asks for and keeps is checked against the catalogue.
    const offers = await appOf(sb, row);
    if (offers && files?.length) findings.push(...appFindings(written, offers));
    // The check opened pages but none of them signed in (a build server that does not know the practice sign-in yet
    // says nothing about it): nobody has looked at the app's own screens, so it is held, never delivered.
    const opened = Array.isArray((checked as { routes?: unknown } | null)?.routes) ? ((checked as { routes: Array<{ authed?: unknown }> }).routes) : [];
    if (offers && opened.length > 0 && !opened.some((r) => r?.authed === true) && !findings.some((f) => f.startsWith(NO_SIGN_IN))) findings.push(`${NO_SIGN_IN} the check did not open the app's signed-in screens.`);
  }
  const rev = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return (since ? nextChangeStep : nextStep)(row, turn ? { status: String(turn.status), committed: turn.committed_revision != null, ended_at: turn.ended_at ?? null, revision: rev(turn.committed_revision) } : null, build ? { status: String(build.status), url, revision: rev(build.project_revision), findings, reviewed, ready_at: typeof build.ready_at === "string" ? build.ready_at : null } : null);
}

const AUTO_FIX = "product_auto_repair";
/**
 * How many times Quarter has already corrected this website by itself. Counted for the website as it stands
 * now (its project), so one built again starts with its corrections unused. Unknown counts as used up.
 */
async function fixesDone(sb: any, row: { partner_id: string; project_id: string }, changeId?: string): Promise<number> {
  // A change has its own corrections, counted apart from the build's: neither uses up the other's.
  const q = sb.from("quarter_owner_actions").select("id", { count: "exact", head: true }).eq("partner_id", row.partner_id).eq("action", AUTO_FIX);
  const { count, error } = await (changeId ? q.eq("detail->>change_id", changeId) : q.eq("detail->>project_id", row.project_id).is("detail->>change_id", null));
  return error || typeof count !== "number" ? AUTO_FIXES : count;
}

/** Writes down one correction Quarter made by itself. False when it could not be written, so it must not be sent. */
async function counted(sb: any, userId: string, row: any, findings: string[], changeId?: string): Promise<boolean> {
  const { error } = await sb.from("quarter_owner_actions").insert({ actor_user_id: userId, partner_id: row.partner_id, action: AUTO_FIX, detail: { product_id: changeId ? row.product_id : row.id, project_id: row.project_id, build_id: row.build_id, findings, ...(changeId ? { change_id: changeId } : {}) } });
  if (error) console.error("quarter product correction not counted", String(error.code ?? "unknown"));
  return !error;
}
/** Puts a website back on hold for Quarter's owner when its correction could not be counted. */
async function holdUncounted(sb: any, row: any, findings: string[]): Promise<void> {
  await sb.from("quarter_products").update({ state: "failed", note: holdNote([...findings, "repair: this correction could not be recorded, so it was not sent."]), updated_at: new Date().toISOString() }).eq("id", row.id).eq("state", "building");
  await (await import("./owner-notice.server")).emailProductStuck(sb, row.partner_id, "website held for your review");
}

/** What going live costs this business now: the standard price for the services it has switched on. Null when unread. */
async function standardPriceOf(sb: any, partnerId: string): Promise<string | null> {
  const [{ data: p, error }, on] = await Promise.all([sb.from("rails_partners").select("parts, product_type").eq("id", partnerId).maybeSingle(), rewardsOn(sb, partnerId)]);
  return error || !p ? null : standardPrice(modulesOn({ parts: p.parts, rewards: on }), p.product_type);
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
    pricing = pricingFor(row, work, await standardPriceOf(sb, row.partner_id));
    if (pricing === null) return;
  }
  // A held website is corrected by Quarter itself first; only what it cannot fix reaches Quarter's owner.
  const mend = step.do === "hold" && fixesItself(step.findings, await fixesDone(sb, row)) ? polishPrompt(fixableFindings(step.findings), await appOf(sb, row)) : null;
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

/** What a project's writing has cost so far, in build credits. Null when it could not be read. */
async function workOf(sb: any, projectId: string): Promise<number | null> {
  const { data, error } = await sb.rpc("quarter_product_work", { p_project: projectId });
  const n = Number(data);
  return error || data === null || data === undefined || !Number.isFinite(n) ? null : n;
}

/** Puts a website's files back as they were saved. True only when the saved copy was written. */
async function restoreFiles(sb: any, projectId: string, files: unknown): Promise<boolean> {
  if (!Array.isArray(files) || files.length === 0) return false;
  const { error } = await sb.rpc("replace_project_files", { _project_id: projectId, _files: files });
  if (error) console.error("quarter product files not restored", String(error.code ?? "unknown"));
  return !error;
}

/** Saved copies are kept only where they can still be used: the named changes. The rest are let go. */
async function letGo(sb: any, partnerId: string, keep: string[]): Promise<void> {
  let q = sb.from(CHANGES).update({ before_files: null }).eq("partner_id", partnerId).not("before_files", "is", null);
  for (const id of keep) q = q.neq("id", id);
  await q;
}

/**
 * A change the check would not pass, or that could not be made: the website's files go back to how they were and
 * the owner is told why in plain words. The product's own row was never touched, so the live website never moved.
 */
async function keepOld(sb: any, ch: any, note: ChangeNote, findings: string[]): Promise<void> {
  const { data: saved } = await sb.from(CHANGES).select("before_files").eq("id", ch.id).maybeSingle();
  // Not restored means not finished: the next look tries again rather than leaving half a change in the files.
  if (!(await restoreFiles(sb, ch.project_id, saved?.before_files))) return;
  const work = await workOf(sb, ch.project_id);
  const { data: mine } = await sb.from(CHANGES).update({ state: "kept", note, findings, before_files: null, credits: work === null ? null : Math.max(0, work - Number(ch.work_before)), finished_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", ch.id).in("state", WORKING).select("id").maybeSingle();
  if (!mine) return;
  await (await import("./owner-notice.server")).emailProductChange(sb, ch.partner_id, ch.id, ch.words, false, CHANGE_NOTES[note]);
}

/** A change that passed the check goes online: the product now points at the new version's own address. */
async function finishChange(sb: any, ch: any, url: string): Promise<void> {
  const now = new Date().toISOString();
  const { data: mine } = await sb.from(CHANGES).update({ state: "done", to_url: url, finished_at: now, updated_at: now }).eq("id", ch.id).eq("updated_at", ch.updated_at).in("state", WORKING).select("id").maybeSingle();
  if (!mine) return;
  // Only the version this change started from is replaced: a product that moved meanwhile keeps what it has.
  const { data: moved } = await sb.from("quarter_products").update({ url, build_id: ch.build_id, updated_at: now }).eq("id", ch.product_id).eq("state", "ready").eq("project_id", ch.project_id).eq("build_id", ch.from_build_id).select("id").maybeSingle();
  if (!moved) {
    const { data: saved } = await sb.from(CHANGES).select("before_files").eq("id", ch.id).maybeSingle();
    await restoreFiles(sb, ch.project_id, saved?.before_files);
    await sb.from(CHANGES).update({ state: "kept", note: "later", to_url: null }).eq("id", ch.id);
    await (await import("./owner-notice.server")).emailProductChange(sb, ch.partner_id, ch.id, ch.words, false, CHANGE_NOTES.later);
    return;
  }
  const work = await workOf(sb, ch.project_id);
  if (work !== null) await sb.from(CHANGES).update({ credits: Math.max(0, work - Number(ch.work_before)) }).eq("id", ch.id);
  await letGo(sb, ch.partner_id, [ch.id]);
  await (await import("./custard-api.server")).syncProductAddress(sb, ch.partner_id, ch.from_url, url);
  await (await import("./owner-notice.server")).emailProductChange(sb, ch.partner_id, ch.id, ch.words, true, null);
}

/** Moves one change on by at most one step. Safe to call from anywhere, as often as wanted. */
export async function advanceChange(sb: any, ch: any, origin: string): Promise<void> {
  const step = await look(sb, ch, ch.created_at);
  if (step.do === "wait") return;
  if (step.do === "ready") return finishChange(sb, ch, step.url);
  if (step.do === "fail") return keepOld(sb, ch, "later", [step.note]);
  const claim = async (patch: Record<string, unknown>) => Boolean((await sb.from(CHANGES).update({ ...patch, updated_at: new Date().toISOString() }).eq("id", ch.id).eq("updated_at", ch.updated_at).in("state", WORKING).select("id").maybeSingle()).data);
  if (step.do === "hold") {
    // Quarter corrects what its own check found, as it does for a build; what it cannot correct leaves the website as it was.
    const fix = fixesItself(step.findings, await fixesDone(sb, ch, ch.id)) ? changeFixPrompt(fixableFindings(step.findings), await appOf(sb, ch)) : null;
    if (!fix) return keepOld(sb, ch, changeNote(step), step.findings);
    const userId = await builder(sb);
    if (!userId || !(await claim({ state: "building", brief: fix, attempts: 0 }))) return;
    if (!(await counted(sb, userId, ch, step.findings, ch.id))) return keepOld(sb, ch, "later", step.findings);
    await fund(sb, userId);
    await send(sb, { ...ch, brief: fix }, userId, origin, CHANGES);
    return;
  }
  // Every send after the first, and every second try at putting it online, counts towards the limit.
  const retry = step.do === "send" || (step.do === "ship" && ch.build_id !== ch.from_build_id);
  const userId = await builder(sb);
  if (!userId || !(await claim(retry ? { attempts: ch.attempts + 1 } : {}))) return;
  if (step.do === "send") { await fund(sb, userId); await send(sb, ch, userId, origin, CHANGES); } else await ship(sb, ch, userId, origin, CHANGES);
}

type Asked = { ok: true } | { ok: false; message: string };
/**
 * A business's owner asks for a change to their finished website. The change is written and checked beside the
 * live version, which stays online until the changed one passes. Free to the business; ten a day.
 */
export async function changeProduct(sb: any, partnerId: string, actor: string, words: unknown, origin: string): Promise<Asked> {
  const no = (message: string) => ({ ok: false as const, message });
  const said = cleanAsk(words);
  if (!said) return no("Say what you'd like changed, in a sentence or two.");
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  if (!durableAgentEnabled() || !process.env["BUILDER_SHARED_SECRET"]) return no("Changes are made on Quarter's live site. Open your dashboard at usequarter.com and ask there.");
  const { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  if (!row || row.state !== "ready" || !row.build_id) return no("Your product isn't ready for changes yet.");
  const { data: build } = await sb.from("project_builds").select("status, dist_path").eq("id", row.build_id).eq("project_id", row.project_id).maybeSingle();
  // The version online must sit at its own fixed address, or the new build would replace it before it is checked.
  const from = fixedAddress(row.url) ? row.url : build?.status === "ready" && fixedAddress(build.dist_path) ? build.dist_path : null;
  if (!from) {
    await (await import("./owner-notice.server")).emailProductStuck(sb, partnerId, "changes cannot open: this website has no fixed address, build it again");
    return no("Changes aren't open for this website yet. Quarter has been told and will open them for you.");
  }
  if (from !== row.url) {
    const { data: healed } = await sb.from("quarter_products").update({ url: from, updated_at: new Date().toISOString() }).eq("id", row.id).eq("updated_at", row.updated_at).select("id").maybeSingle();
    if (!healed) return no("Your product changed a moment ago. Try again.");
  }
  const { data: going } = await sb.from(CHANGES).select("id").eq("partner_id", partnerId).in("state", WORKING).limit(1);
  if (going?.length) return no("A change is already being made. It won't be long.");
  const { count } = await sb.from(CHANGES).select("id", { count: "exact", head: true }).eq("partner_id", partnerId).gt("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if (typeof count !== "number") return no("That could not be started just now. Try again in a moment.");
  if (count >= DAILY_CHANGES) return no("That's ten changes today. You can ask for more tomorrow.");
  const { data: p } = await sb.from("rails_partners").select("id, name, status, site_slug, site_host, site_host_status").eq("id", partnerId).maybeSingle();
  if (!p || (p.status !== "testing" && p.status !== "active")) return no("This business cannot make changes just now.");
  const bank = bankAddress(p, process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com");
  if (!bank) return no("Your financial services are still being set up. Try again in a moment.");
  // The files as they are now are saved with the change: they are what undo, or a change that does not pass, returns to.
  const [{ data: files, error: unread }, work, userId] = await Promise.all([sb.from("project_files").select("path, content").eq("project_id", row.project_id).order("path"), workOf(sb, row.project_id), builder(sb)]);
  if (unread || !files?.length || work === null || !userId) return no("That could not be started just now. Try again in a moment.");
  const brief = editPrompt({ name: String(p.name), words: said, bank, offers: await appOf(sb, row) });
  const { data: ch, error } = await sb.from(CHANGES).insert({ partner_id: partnerId, product_id: row.id, project_id: row.project_id, words: said, brief, build_id: row.build_id, from_build_id: row.build_id, from_url: from, before_files: files, work_before: work, asked_by: actor }).select(CHANGE_COLS).single();
  if (error || !ch) return no(String(error?.code) === "23505" ? "A change is already being made. It won't be long." : "That could not be started just now. Try again in a moment.");
  // Only the copies that can still be used are kept: this one, and the one behind the version online now.
  const { data: online } = await sb.from(CHANGES).select("id").eq("partner_id", partnerId).eq("state", "done").eq("build_id", row.build_id).limit(1);
  await letGo(sb, partnerId, [ch.id, ...(online ?? []).map((o: { id: string }) => o.id)]);
  await fund(sb, userId);
  // A send that is not accepted is sent again by the next look.
  await send(sb, ch, userId, origin, CHANGES);
  return { ok: true };
}

/** Returns a business's website to the version before its last change. At once: that version is still online at its own address. */
export async function undoChange(sb: any, partnerId: string): Promise<Asked> {
  const no = (message: string) => ({ ok: false as const, message });
  const { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  const { data: going } = await sb.from(CHANGES).select("id").eq("partner_id", partnerId).in("state", WORKING).limit(1);
  if (!row || going?.length) return no("A change is being made. Undo opens again when it has finished.");
  const { data: ch } = await sb.from(CHANGES).select(`${CHANGE_COLS}, before_files`).eq("partner_id", partnerId).eq("state", "done").eq("build_id", row.build_id).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!undoable(ch, row) || !Array.isArray(ch.before_files)) return no("There is nothing to undo.");
  if (!(await restoreFiles(sb, ch.project_id, ch.before_files))) return no("That could not be undone just now. Try again in a moment.");
  const now = new Date().toISOString();
  const { data: moved } = await sb.from("quarter_products").update({ url: ch.from_url, build_id: ch.from_build_id, updated_at: now }).eq("id", row.id).eq("updated_at", row.updated_at).eq("state", "ready").eq("build_id", ch.build_id).select("id").maybeSingle();
  if (!moved) return no("Your product changed a moment ago. Try again.");
  await sb.from(CHANGES).update({ state: "undone", before_files: null, finished_at: now, updated_at: now }).eq("id", ch.id);
  await (await import("./custard-api.server")).syncProductAddress(sb, partnerId, ch.to_url ?? null, ch.from_url);
  return { ok: true };
}

/** What the owner sees of their changes: the latest one, whether the version online can be undone, how many are left today. */
async function changeFacts(sb: any, partnerId: string, row: any) {
  const [{ data: latest }, { count }] = await Promise.all([
    sb.from(CHANGES).select(CHANGE_COLS).eq("partner_id", partnerId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    sb.from(CHANGES).select("id", { count: "exact", head: true }).eq("partner_id", partnerId).gt("created_at", new Date(Date.now() - 86_400_000).toISOString()),
  ]);
  const online = row?.build_id && latest ? (latest.state === "done" && latest.build_id === row.build_id ? latest
    : (await sb.from(CHANGES).select(CHANGE_COLS).eq("partner_id", partnerId).eq("state", "done").eq("build_id", row.build_id).order("created_at", { ascending: false }).limit(1).maybeSingle()).data ?? null) : null;
  // Unread counts as none left, so a limit that cannot be checked is never passed.
  return { raw: latest ?? null, shown: publicChange(latest ?? null, online, row ?? null, typeof count === "number" ? count : DAILY_CHANGES) };
}

/** What a business's owner sees of their product, moved on first when it is still being built. */
export async function productFacts(sb: any, partnerId: string, origin: string | null) {
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  let { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  if (row && origin && (row.state === "building" || row.state === "shipping")) {
    try { await advance(sb, row, origin); ({ data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle()); } catch { console.error("quarter product not moved on"); }
  }
  let change = await changeFacts(sb, partnerId, row);
  if (origin && changeWorking(change.raw)) {
    try { await advanceChange(sb, change.raw, origin); ({ data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle()); change = await changeFacts(sb, partnerId, row); } catch { console.error("quarter product change not moved on"); }
  }
  return { product: publicProduct(row ?? null), can_build: durableAgentEnabled(), change: change.shown };
}

/** True within the hour after a build began, the only time "it has started" is still news. */
export const startedLately = (createdAt: unknown, now = Date.now()) => { const at = Date.parse(String(createdAt ?? "")); return Number.isFinite(at) && now - at >= 0 && now - at < 3_600_000; };

type Started = { ok: true; product: ReturnType<typeof publicProduct> } | { ok: false; code: string; message: string };
/** Starts building a business's product from what its owner said. One per business; a second ask returns the first. */
/**
 * What the builder is told for this business: its kind (from the founder's words, or the kind it already is when
 * `keep` says a product is being built again), the switches that kind needs, the app's own design, and the brief.
 */
/** Whether a business's rewards are on, which decides whether its app is offered them. */
const rewardsOn = async (sb: any, partnerId: string): Promise<boolean> => (await sb.from("rails_reward_programs").select("enabled").eq("partner_id", partnerId).maybeSingle()).data?.enabled === true;
/** The kinds of product Quarter builds an app around. */
const BUILT_KINDS = ["thrift", "remittance", "crypto", "akawo", "savings", "wallet"];
async function promptFor(p: any, brief: string, bank: string, keep: boolean, rewards: boolean, app: boolean): Promise<{ prompt: string; settle: (sb: any) => Promise<void> }> {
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
  // What the customers' app may read and ask for: this kind's own services, and whatever the business already has switched on.
  const offers = offersOf({ product_type: kind, thrift: thrift || p.thrift === true, savings: savings || p.savings === true, akawo: akawo || p.akawo === true, parts }, rewards);
  return { prompt: productPrompt({ name: String(p.name), brief, parts, bank, thrift, remit, wallet, crypto, savings, akawo, design, color: productColor({ brand_color: p.brand_color, app_design: design }), offers: app ? offers : null }), settle };
}

export async function startProduct(sb: any, partnerId: string, origin: string): Promise<Started> {
  const no = (code: string, message: string) => ({ ok: false as const, code, message });
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  const existing = async () => publicProduct((await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle()).data ?? null);
  const have = await existing();
  if (have) return { ok: true, product: have };
  if (!durableAgentEnabled() || !process.env["BUILDER_SHARED_SECRET"]) return no("not_here", "Building runs on Quarter's live site. Open your dashboard at usequarter.com and start it there.");
  const { data: p } = await sb.from("rails_partners").select("id, name, status, brief, parts, site_slug, site_host, site_host_status, product_type, app_design, brand_color, thrift, savings, akawo, launch_paid_at, custom_app_paid_at").eq("id", partnerId).maybeSingle();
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
  // A product is the website around the standard app for its kind. The customers' own app, designed for this
  // business alone, is built only once its quote is paid (owner, 1 Jan 2027).
  const app = typeof p.custom_app_paid_at === "string";
  const { prompt, settle } = await promptFor(p, brief, bank, false, await rewardsOn(sb, p.id), app);
  // A business that already paid to go live owes nothing more for the website it builds afterwards.
  const { data: row, error: taken } = await sb.from("quarter_products").insert({ partner_id: p.id, project_id: project.id, brief: prompt, app, ...(typeof p.launch_paid_at === "string" ? { paid_at: p.launch_paid_at } : {}) }).select(COLS).single();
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
  const brief = polishPrompt(fixableFindings(findings), await appOf(sb, row));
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
  // Changes being made beside a live website, least recently looked at first.
  const { data: changes } = await sb.from(CHANGES).select(CHANGE_COLS).in("state", WORKING).order("updated_at", { ascending: true }).limit(limit);
  for (const ch of changes ?? []) { try { await advanceChange(sb, ch, origin); } catch { console.error("quarter product change not moved on"); } }
  // A website held before Quarter corrected them itself (or while the count could not be read) is corrected now.
  const { data: held } = await sb.from("quarter_products").select(COLS).eq("state", "failed").like("note", "Held for your review:%").order("updated_at", { ascending: false }).limit(limit);
  for (const row of held ?? []) { try { await mendHeld(sb, row, origin); } catch { console.error("quarter product not corrected"); } }
  // A custom app that is paid for and not yet built is started.
  const { data: owed } = await sb.from("rails_partners").select("id").not("custom_app_paid_at", "is", null).limit(50);
  for (const p of owed ?? []) { try { await buildPaidApp(sb, String(p.id), origin); } catch { console.error("quarter custom app not started"); } }
  // A ready product whose owner was never told (the mail service was down) is told now.
  const { data: untold } = await sb.from("quarter_products").select("id, partner_id, url").eq("state", "ready").is("told_at", null).limit(limit);
  for (const row of untold ?? []) {
    const notice = await import("./owner-notice.server");
    if (typeof row.url === "string" && (await notice.emailProductReady(sb, row.partner_id, row.url))) await sb.from("quarter_products").update({ told_at: new Date().toISOString() }).eq("id", row.id);
  }
  return { looked: (data ?? []).length };
}

/**
 * A custom app whose quote is paid is built: the product is built again, this time with the customers' own app.
 * Only a product that has none yet and is finished (or held) is touched, and the rebuild marks it as having one,
 * so this runs once. A business with no product yet gets its app with its first build. Nothing is built unpaid.
 */
export async function buildPaidApp(sb: any, partnerId: string, origin: string): Promise<boolean> {
  const [{ data: p }, { data: row }] = await Promise.all([
    sb.from("rails_partners").select("owner_user_id, custom_app_paid_at").eq("id", partnerId).maybeSingle(),
    sb.from("quarter_products").select("app, state").eq("partner_id", partnerId).maybeSingle(),
  ]);
  if (typeof p?.custom_app_paid_at !== "string" || typeof p.owner_user_id !== "string" || !row || row.app === true) return false;
  if (row.state !== "ready" && row.state !== "failed") return false;
  return (await rebuildProduct(sb, p.owner_user_id, partnerId, origin)).ok;
}

/** Explicit platform-owner decision; callers must authorize with consoleAccess first. */
export async function reviewProduct(sb: any, actor: string, partnerId: string, action: "deliver" | "repair", origin: string) {
  const { data: row } = await sb.from("quarter_products").select(COLS).eq("partner_id", partnerId).maybeSingle();
  if (!row || !isHeld(row)) return { ok: false as const, message: "This website is not waiting for review. Refresh and try again." };
  const { data: project } = await sb.from("projects").select("revision, owner_id").eq("id", row.project_id).maybeSingle();
  const { data: build } = await sb.from("project_builds").select("project_revision, status").eq("id", row.build_id).eq("project_id", row.project_id).maybeSingle();
  if (!project || build?.status !== "ready" || Number(project.revision) !== Number(build.project_revision)) return { ok: false as const, message: "The website changed after this review. It must be checked again." };
  if (action === "deliver" && !isProductPrice(row.price_usd)) return { ok: false as const, message: "The price has not been confirmed yet." };
  const findings = String(row.note).slice("Held for your review: ".length).split(" | ");
  const patch = action === "deliver" ? { state: "ready", note: null, live_project_id: null, live_url: null } : { state: "building", brief: polishPrompt(findings, await appOf(sb, row)), attempts: 0, note: null };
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
  // A change being made is written on the project this would replace: it finishes first.
  const { data: going } = await sb.from(CHANGES).select("id").eq("partner_id", partnerId).in("state", WORKING).limit(1);
  if (going?.length) return no("A change is being made to this website. Wait until it has finished.");
  const { durableAgentEnabled } = await import("@/server/durable-agent.server");
  if (!durableAgentEnabled() || !process.env["BUILDER_SHARED_SECRET"]) return no("Building runs on Quarter's live site. Open the dashboard at usequarter.com and start it there.");
  const { data: p } = await sb.from("rails_partners").select("id, name, status, brief, parts, site_slug, site_host, site_host_status, product_type, app_design, brand_color, thrift, savings, akawo, launch_paid_at, custom_app_paid_at").eq("id", partnerId).maybeSingle();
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
  // A product that has its customers' own app keeps it; one that does not gets it only once its quote is paid.
  const app = row.app === true || typeof p.custom_app_paid_at === "string";
  const { prompt, settle } = await promptFor(p, brief, bank, true, await rewardsOn(sb, p.id), app);
  const { data: project, error: failed } = await sb.from("projects").insert({ owner_id: userId, title: String(p.name).slice(0, 120), slug: "", external_user_id: `quarter:${p.id}` }).select("id").single();
  if (failed || !project) return no("Building could not start just now. Try again in a moment.");
  // One mover at a time: the row is claimed as it was read. The address stays, so the old website is still what is online.
  const { data: mine, error } = await sb.from("quarter_products").update({ project_id: project.id, brief: prompt, app, state: "building", turn_id: null, build_id: null, attempts: 0, note: null, ...(online ?? {}), ...(isProductPrice(row.price_usd) ? { price_fixed: true } : {}), updated_at: new Date().toISOString() })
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
