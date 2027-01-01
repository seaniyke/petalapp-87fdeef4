/**
 * The door between a business's own built app and Quarter. A built app lives on the business's product
 * address, never on the address where customers sign in, so it is trusted with very little:
 *
 *  - after the customer signs in on Quarter's sealed screen, the app is handed a one-time code, which it swaps
 *    (with a proof only it holds) for a short-lived pass that can READ that one customer's details;
 *  - it can ASK for a change, which is only written down. The customer is sent to Quarter's sealed screen,
 *    sees the details Quarter looked up itself and types their PIN there. Only then is the change carried out,
 *    once, through the same actions the customer's own taps use.
 *
 * A product built with Quarter's own in-app parts (`src/components/quarter`, sealed files the builder cannot
 * change) does the same without leaving the app: the customer signs in, opens an account, sets a PIN and approves
 * a change on Quarter's own sheets inside the app, and those sheets call the second half of this file. The rules
 * are the same ones: an emailed code to sign in, the bank's own checks to open an account, the PIN before every
 * change, Quarter's own look-up of what is being approved, and a change carried out at most once.
 *
 * The rules of what may be read and asked live in `src/lib/quarter-app-catalogue.ts`.
 */
import { APP_PATH, ASKS, CHALLENGE, DIRECT_PASS_MINUTES, ENTRY, ENTRY_SECONDS, OPEN_PROPOSALS, PREPARES_PER_WINDOW, PASS, PASS_MINUTES, PASS_READS, PRACTICE, PRACTICE_HOURS, PRACTICE_PIN, PRACTICE_SESSIONS, PROPOSAL, PROPOSAL_MINUTES, READS, VERIFIER, askInput, backWith, isAsk, isRead, offersOf, readInput, returnAddress, summaryOf, type AskName, type Facts, type Offers, type Summary } from "@/lib/quarter-app-catalogue";
import { PRACTICE_CODE, emptyPractice, practiceAnswer, practiceWallet, readPractice, type PracticeSetup, type PracticeState } from "@/lib/bank-practice";
import { signInId, type SignInId } from "./bank";
import type { Site } from "./bank.server";
import type { Explained } from "./insights";
import { productHosts } from "./product";
import { randomToken, sha256Hex } from "./providers.server";

type Run = (name: string, input: Record<string, unknown>) => Promise<any>;
type PinAnswer = { ok: true } | { ok: false; explained: Explained; needs_pin?: boolean };
/** Everything that reaches outside this file, so the rules here can be tested without a bank. */
export type Deps = {
  now: () => number;
  origins: (sb: any, site: Site) => Promise<string[]>;
  offers: (sb: any, site: Site) => Promise<Offers>;
  setup: (sb: any, site: Site) => Promise<PracticeSetup>;
  /** The customer's own session, found by its secret (on the sealed address only). */
  session: (sb: any, token: string | null | undefined, site: Site) => Promise<any | null>;
  /** The customer's actions with their session's secret: previews, payments and everything else. */
  sealedRun: (sb: any, token: string, url: string, sealed: string) => Run;
  /** Read actions for a session a pass names. */
  passRun: (sb: any, session: any, url: string, sealed: string) => Run;
  home: (sb: any, session: any) => Promise<unknown>;
  checkPin: (sb: any, customerId: string, pin: string) => Promise<PinAnswer>;
  /** Signing in and opening an account, exactly as the business's own sealed screen does it. */
  signIn: {
    request: (sb: any, site: Site, id: SignInId, mailOrigin: string) => Promise<{ ok: boolean }>;
    verify: (sb: any, site: Site, id: SignInId, code: string) => Promise<{ token: string; maxAge: number } | { signup: string } | null>;
    details: (sb: any, site: Site, signup: string, input: unknown, url: string) => Promise<Step>;
    finish: (sb: any, site: Site, signup: string, input: unknown, url: string) => Promise<{ ok: true; token: string; maxAge: number } | { ok: false; message: string; restart?: boolean }>;
  };
  /** Everything the customer's own taps can do, for a session a pass names: used only for a change they approved with their PIN. */
  actRun: (sb: any, session: any, url: string, sealed: string) => Run;
  /** The customer's PIN: whether there is one, the emailed code that lets it be set, and setting it (no code only minutes after the account opened). */
  pin: {
    state: (sb: any, session: any) => Promise<PinView | null>;
    code: (sb: any, session: any, mailOrigin: string) => Promise<{ ok: true; email_hint: string | null } | { ok: false; message: string }>;
    set: (sb: any, session: any, code: string | null, pin: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  };
  /** Starts the customer's next identity check and answers with the provider's own page for it. */
  upgrade: (sb: any, session: any, returnUrl: string) => Promise<{ url: string | null; error: string | null }>;
};
type Step = { ok: true } | { ok: false; message: string; restart?: boolean };
export type PinView = { has_pin: boolean; locked_minutes: number; email_hint: string | null; first_pin: boolean };

const iso = (ms: number) => new Date(ms).toISOString();
const no = (title: string, body: string): Explained => ({ title, body, nothingMoved: true, actions: [] });
const GONE = no("This request has ended", "Go back to the app and try again. Nothing was changed.");
const NOT_YOURS = no("This isn't on your account", "Go back to the app and try again. Nothing was changed.");
const UNCLEAR: Explained = { title: "We couldn't confirm that", body: "Check your activity before trying again, so it isn't done twice.", nothingMoved: false, actions: [] };

/** Quarter's own address, where a business without its own domain name has its sealed screens. */
export const quarterOrigin = (): string => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
/** The sealed address of a business's app: its own once that is live, otherwise its short name on Quarter's address. */
export function sealedAddress(site: { site_slug?: string | null; site_host?: string | null; site_host_status?: string | null }, quarter: string): string | null {
  if (site.site_host && site.site_host_status === "active") return `https://${site.site_host}/bank`;
  return site.site_slug && /^[a-z0-9-]{2,}$/.test(site.site_slug) ? `${quarter.replace(/\/+$/, "")}/bank/${site.site_slug}` : null;
}

const originCache = new Map<string, { at: number; list: string[] }>();
/** The web addresses of a business's own product: where its built website is kept, and its own domain name. Nothing else may hold a pass. */
export async function productOrigins(sb: any, site: Site): Promise<string[]> {
  const hit = originCache.get(site.id);
  if (hit && Date.now() - hit.at < 60_000) return hit.list;
  const { data: product, error } = await sb.from("quarter_products").select("url, live_url").eq("partner_id", site.id).maybeSingle();
  if (error) return hit?.list ?? [];
  const hosts = new Set<string>([...productHosts(product?.url), ...productHosts(product?.live_url)]);
  // Its own domain name shows the same website, so it counts only once there is a website to show.
  if (hosts.size && site.web_host) hosts.add(site.web_host);
  const list = [...hosts].map((h) => `https://${h}`);
  if (originCache.size > 500) originCache.clear();
  originCache.set(site.id, { at: Date.now(), list });
  return list;
}

/** What a business has switched on, as the catalogue reads it. The door, the builder's brief and the check of what it wrote all ask here. */
export async function offersOfPartner(sb: any, partnerId: string): Promise<Offers> {
  const [{ data: p }, { data: program }] = await Promise.all([
    sb.from("rails_partners").select("product_type, thrift, savings, akawo, parts").eq("id", partnerId).maybeSingle(),
    sb.from("rails_reward_programs").select("enabled").eq("partner_id", partnerId).maybeSingle(),
  ]);
  return offersOf(p, program?.enabled === true);
}
const offersFor = (sb: any, site: Site): Promise<Offers> => offersOfPartner(sb, site.id);

export const realDeps: Deps = {
  now: () => Date.now(),
  origins: productOrigins,
  offers: offersFor,
  setup: async (sb, site) => (await import("./bank.server")).practiceSetupFor(sb, site),
  session: async (sb, token, site) => (await import("./bank.server")).customerSession(sb, token, site),
  sealedRun: (sb, token, url, sealed) => async (name, input) => {
    const bank = await import("./bank.server");
    if (name === "transfer.preview") return bank.previewTransfer(sb, token, input, url);
    if (name === "transfer.send") return bank.sendMoney(sb, token, input, url);
    if (name === "banks") return bank.listBanks(sb, token, url);
    return (await import("./bank-actions.server")).bankAction(sb, token, name, input, url, sealed);
  },
  passRun: (sb, session, url, sealed) => async (name, input) => {
    if (name === "transfer.preview") { const bank = await import("./bank.server"); return bank.previewTransferFor(sb, await bank.gateOf(sb, session), input, url); }
    if (name === "banks") { const bank = await import("./bank.server"); return bank.banksFor(await bank.gateOf(sb, session), url); }
    return (await import("./bank-actions.server")).bankActionFor(sb, session, name, input, url, sealed);
  },
  home: async (sb, session) => {
    const [{ hostedWalletOf }, { forwardToPartner }] = await Promise.all([import("./hosted.server"), import("./router.server")]);
    return hostedWalletOf(session, sb, forwardToPartner);
  },
  checkPin: async (sb, customerId, pin) => (await import("./bank.server")).checkPin(sb, customerId, pin),
  signIn: {
    request: async (sb, site, id, mailOrigin) => (await import("./bank.server")).requestSignIn(sb, site, id, mailOrigin),
    verify: async (sb, site, id, code) => (await import("./bank.server")).verifySignIn(sb, site, id, code),
    details: async (sb, site, signup, input, url) => (await import("./bank-signup.server")).signupIdentity(sb, site, signup, input, url),
    finish: async (sb, site, signup, input, url) => (await import("./bank-signup.server")).signupFinish(sb, site, signup, input, url),
  },
  actRun: (sb, session, url, sealed) => async (name, input) => {
    const bank = await import("./bank.server");
    if (name === "transfer.preview") return bank.previewTransferFor(sb, await bank.gateOf(sb, session), input, url);
    if (name === "transfer.send") return bank.sendMoneyFor(sb, await bank.gateOf(sb, session), input, url);
    if (name === "banks") return bank.banksFor(await bank.gateOf(sb, session), url);
    return (await import("./bank-actions.server")).bankActionFor(sb, session, name, input, url, sealed);
  },
  pin: {
    state: async (sb, session) => { const bank = await import("./bank.server"); const g = await bank.gateOf(sb, session); return g ? bank.pinState(sb, g.customer) : null; },
    code: async (sb, session, mailOrigin) => { const bank = await import("./bank.server"); return bank.sendPinCodeFor(sb, await bank.gateOf(sb, session), mailOrigin); },
    set: async (sb, session, code, pin) => { const bank = await import("./bank.server"); const g = await bank.gateOf(sb, session); return code === null ? bank.setFirstPinFor(sb, g, pin) : bank.setPinFor(sb, g, code, pin); },
  },
  upgrade: async (sb, session, returnUrl) => {
    const [{ startUpgradeFor }, { forwardToPartner }] = await Promise.all([import("./hosted.server"), import("./router.server")]);
    return startUpgradeFor(session, returnUrl, sb, forwardToPartner);
  },
};

// ───── Who is on the other side of a pass or a sealed page ─────
type Practice = { id: string; state: PracticeState };
type Owner = { kind: "customer"; session: any } | { kind: "practice"; practice: Practice };

async function practiceByToken(sb: any, site: Site, token: string | null | undefined, d: Deps): Promise<Practice | null> {
  if (!token || !PRACTICE.test(token) || site.status !== "testing") return null;
  const { data } = await sb.from("rails_app_practice").select("id, state, expires_at").eq("token_hash", await sha256Hex(token)).eq("partner_id", site.id).maybeSingle();
  return data && Date.parse(data.expires_at) > d.now() ? { id: String(data.id), state: readPractice(JSON.stringify(data.state)) } : null;
}
async function practiceById(sb: any, site: Site, id: string, d: Deps): Promise<Practice | null> {
  const { data } = await sb.from("rails_app_practice").select("id, state, expires_at, review").eq("id", id).eq("partner_id", site.id).maybeSingle();
  // A practice customer exists only while a business is testing. The one Quarter's own check signs in as is the exception: it reads practice money at any business, and nothing else.
  if (!data || (site.status !== "testing" && data.review !== true)) return null;
  return Date.parse(data.expires_at) > d.now() ? { id: String(data.id), state: readPractice(JSON.stringify(data.state)) } : null;
}
/** The customer's own session behind a pass: still open, opened by them, at this business. */
async function sessionById(sb: any, site: Site, id: string, d: Deps): Promise<any | null> {
  const { data: s } = await sb.from("rails_sessions").select("id, partner_id, customer_id, return_url, expires_at, target_level, capabilities, opened_by, assistant_calls").eq("id", id).maybeSingle();
  return s && Date.parse(s.expires_at) > d.now() && s.opened_by === "customer" && s.partner_id === site.id ? s : null;
}
/** Who is looking at a sealed page: the signed-in customer first, otherwise a testing business's practice customer. */
async function sealedOwner(sb: any, site: Site, tokens: Tokens, d: Deps): Promise<Owner | null> {
  const session = await d.session(sb, tokens.session, site);
  if (session) return { kind: "customer", session };
  const practice = await practiceByToken(sb, site, tokens.practice, d);
  return practice ? { kind: "practice", practice } : null;
}
export type Tokens = { session?: string | null | undefined; practice?: string | null | undefined };

/** A practice customer's actions: answered from their own saved practice state, which is kept when it changes. */
function practiceRun(sb: any, p: Practice, setup: PracticeSetup, d: Deps): Run {
  return async (name, input) => {
    const fn = name, wrapped = name === "transfer.preview" || name === "transfer.send" ? { payment: input } : input;
    const r = practiceAnswer(p.state, fn, wrapped, { now: iso(d.now()), id: () => crypto.randomUUID(), setup });
    if (r.state !== p.state) { p.state = r.state; await sb.from("rails_app_practice").update({ state: r.state }).eq("id", p.id); }
    return r.result;
  };
}

// ───── Signing in: the sealed screen hands the app a one-time code ─────
export type Enter = { kind: "go"; url: string } | { kind: "sign_in" } | { kind: "practice" } | { kind: "refused" };
/**
 * Called on the sealed address when a built app sends its visitor to sign in. With a signed-in customer (or a
 * practice customer of a testing business) it answers with the way back, carrying a code that works once.
 */
export async function enterApp(sb: any, site: Site, tokens: Tokens, ask: { returnUrl: unknown; challenge: unknown }, d: Deps = realDeps): Promise<Enter> {
  if (typeof ask.challenge !== "string" || !CHALLENGE.test(ask.challenge)) return { kind: "refused" };
  const back = returnAddress(ask.returnUrl, await d.origins(sb, site));
  if (!back) return { kind: "refused" };
  const owner = await sealedOwner(sb, site, tokens, d);
  if (!owner) return { kind: site.status === "testing" ? "practice" : "sign_in" };
  const code = randomToken("qc_", 40);
  const { error } = await sb.from("rails_app_entries").insert({
    partner_id: site.id, ...(owner.kind === "customer" ? { session_id: owner.session.id } : { practice_id: owner.practice.id }),
    code_hash: await sha256Hex(code), challenge: ask.challenge, origin: back.origin, expires_at: iso(d.now() + ENTRY_SECONDS * 1000),
  });
  return error ? { kind: "refused" } : { kind: "go", url: backWith(back.url, { qcode: code }) };
}

/** A practice customer for a testing business's built app: practice money, a known PIN, and nothing real. */
/** A practice customer who has signed up and set the practice PIN, or nothing when practice mode could not make one. */
async function newPractice(sb: any, site: Site, d: Deps): Promise<PracticeState | null> {
  const setup = await d.setup(sb, site), ctx = { now: iso(d.now()), id: () => crypto.randomUUID(), setup };
  let state = emptyPractice();
  const step = (fn: string, input: Record<string, unknown>) => { state = practiceAnswer(state, fn, input, ctx).state; };
  step("signin.verify", { id: "ada@practice.example", code: PRACTICE_CODE });
  step("signup.details", { details: { first_name: "Ada", last_name: "Tester", phone: "08000000000" } });
  step("signup.finish", { details: { otp: PRACTICE_CODE } });
  step("pin.first", { pin: PRACTICE_PIN });
  return state.account?.signedIn && state.account.pin === PRACTICE_PIN ? state : null;
}

/**
 * Gives the customer Quarter's own check signs in as something to look at: a running thrift group, a goal with
 * money set aside, a daily card with days marked, a payment sent. A check of empty screens alone would never
 * measure the screens customers actually use. Only what the business has switched on is made; a step that is
 * refused is skipped.
 */
export function withSomethingToSee(state: PracticeState, setup: PracticeSetup, nowMs: number): PracticeState {
  const ctx = { now: iso(nowMs), id: () => crypto.randomUUID(), setup };
  const step = (fn: string, input: Record<string, unknown>): any => { const r = practiceAnswer(state, fn, input, ctx); state = r.state; return r.result; };
  const day = (n: number) => iso(nowMs + n * 86_400_000).slice(0, 10);
  if (setup.thrift) {
    const g = step("thrift.create", { name: "Family circle", amount: "5000", frequency: "weekly", slots: 4, order: "random" });
    if (g?.ok && typeof g.id === "string") step("thrift.start", { group: g.id });
  }
  if (setup.savings) {
    const g = step("savings.create", { name: "New shop rent", target: "120000", release_on: day(90), every: "weekly", step: "10000" });
    if (g?.ok && typeof g.id === "string") step("savings.add", { goal: g.id, amount: "30000", pin: PRACTICE_PIN, key: "review-goal" });
  }
  if (setup.akawo) {
    const g = step("akawo.create", { name: "Daily card", amount: "1000", days: 30 });
    if (g?.ok && typeof g.id === "string") step("savings.add", { goal: g.id, amount: "4000", pin: PRACTICE_PIN, key: "review-card" });
  }
  return state;
}

/** Saves a new practice customer of a testing business and answers with its id, or nothing once the business has as many as it may. */
async function practiceRow(sb: any, site: Site, tokenHash: string, d: Deps): Promise<string | null> {
  if (site.status !== "testing") return null;
  const { count, error } = await sb.from("rails_app_practice").select("id", { count: "exact", head: true }).eq("partner_id", site.id).eq("review", false).gt("expires_at", iso(d.now()));
  if (error || (count ?? 0) >= PRACTICE_SESSIONS) return null;
  const state = await newPractice(sb, site, d);
  if (!state) return null;
  const { data: row, error: e } = await sb.from("rails_app_practice").insert({ partner_id: site.id, token_hash: tokenHash, state, expires_at: iso(d.now() + PRACTICE_HOURS * 3_600_000) }).select("id").single();
  return e || !row ? null : String(row.id);
}

export async function startPractice(sb: any, site: Site, d: Deps = realDeps): Promise<{ token: string; maxAge: number } | null> {
  const token = randomToken("qt_", 40);
  return (await practiceRow(sb, site, await sha256Hex(token), d)) ? { token, maxAge: PRACTICE_HOURS * 3600 } : null;
}

// ───── Quarter's own check of a finished app ─────
/** What a review pass is kept under instead of a web address: it is used from the build server's own machine, before the product has an address. */
export const REVIEW_ORIGIN = "review";
/** Long enough for a build that waits its turn on the build server before it is checked. */
export const REVIEW_MINUTES = 180;
/** Review customers one business may have alive at once: one for each build being checked. */
export const REVIEW_SESSIONS = 20;
/** The build server checks a finished product on its own machine, at an address like this one. */
export const isLoopback = (origin: string | null | undefined): origin is string => typeof origin === "string" && /^http:\/\/(127\.0\.0\.1|localhost)(:\d{2,5})?$/.test(origin);

/**
 * A pass for Quarter's own check of a finished app, made when the product is handed to the build server. It
 * belongs to a practice customer nobody else can reach (no cookie is ever given out for it), so the check sees
 * the signed-in screens with practice money. It only reads: a change cannot be asked for from a machine's own
 * address. Nothing real is opened, at a testing business or a live one.
 */
export async function reviewPass(sb: any, site: Site, d: Deps = realDeps): Promise<{ pass: string; seconds: number } | null> {
  const { count, error } = await sb.from("rails_app_practice").select("id", { count: "exact", head: true }).eq("partner_id", site.id).eq("review", true).gt("expires_at", iso(d.now()));
  if (error || (count ?? 0) >= REVIEW_SESSIONS) return null;
  const fresh = await newPractice(sb, site, d);
  if (!fresh) return null;
  const state = withSomethingToSee(fresh, await d.setup(sb, site), d.now());
  const until = iso(d.now() + REVIEW_MINUTES * 60_000);
  const { data: row, error: e } = await sb.from("rails_app_practice").insert({ partner_id: site.id, token_hash: await sha256Hex(randomToken("qt_", 40)), state, review: true, expires_at: until }).select("id").single();
  if (e || !row) return null;
  const pass = randomToken("qv_", 40);
  const { error: failed } = await sb.from("rails_app_passes").insert({ partner_id: site.id, practice_id: row.id, token_hash: await sha256Hex(pass), origin: REVIEW_ORIGIN, expires_at: until });
  return failed ? null : { pass, seconds: REVIEW_MINUTES * 60 };
}

/** Whether a call from a machine's own address carries a review pass of this business. Nothing is counted or changed. */
export async function reviewCall(sb: any, site: Site, origin: string | null, bearer: string | null, d: Deps = realDeps): Promise<boolean> {
  if (!isLoopback(origin) || !bearer || !PASS.test(bearer)) return false;
  const { data } = await sb.from("rails_app_passes").select("partner_id, origin, expires_at").eq("token_hash", await sha256Hex(bearer)).maybeSingle();
  return Boolean(data && data.partner_id === site.id && data.origin === REVIEW_ORIGIN && Date.parse(data.expires_at) > d.now());
}

// ───── What a built app may call, from its own address ─────
export type Answer = { status: number; body: unknown };
const refuse = (status: number, error: string, message?: string): Answer => ({ status, body: { ok: false, error, ...(message ? { message } : {}) } });

/** The code for a pass. It works once, only from the address it was made for, and only with the proof the app kept. */
export async function exchange(sb: any, site: Site, origin: string | null, body: { code?: unknown; proof?: unknown }, d: Deps = realDeps): Promise<Answer> {
  if (!origin || typeof body.code !== "string" || !ENTRY.test(body.code) || typeof body.proof !== "string" || !VERIFIER.test(body.proof)) return refuse(400, "bad_request");
  const { data: row } = await sb.from("rails_app_entries").update({ used_at: iso(d.now()) }).eq("code_hash", await sha256Hex(body.code)).eq("partner_id", site.id).is("used_at", null).gt("expires_at", iso(d.now())).select("id, session_id, practice_id, challenge, origin").maybeSingle();
  if (!row || row.origin !== origin || row.challenge !== (await sha256Hex(body.proof))) return refuse(401, "code_refused");
  const live = row.session_id ? await sessionById(sb, site, String(row.session_id), d) : await practiceById(sb, site, String(row.practice_id), d);
  if (!live) return refuse(401, "code_refused");
  const pass = randomToken("qv_", 40);
  const { error } = await sb.from("rails_app_passes").insert({
    partner_id: site.id, ...(row.session_id ? { session_id: row.session_id } : { practice_id: row.practice_id }),
    token_hash: await sha256Hex(pass), origin, expires_at: iso(d.now() + PASS_MINUTES * 60_000),
  });
  return error ? refuse(503, "unavailable") : { status: 200, body: { ok: true, pass, seconds: PASS_MINUTES * 60, practice: !row.session_id } };
}

/** Who a pass is for, counted against its allowance. Only from the address the pass was given to. */
type Holder = { owner: Owner; /** Quarter's own check of a finished app: it reads, and nothing else. */ review: boolean; hash: string };
async function passHolder(sb: any, site: Site, origin: string | null, bearer: string | null, d: Deps): Promise<Holder | null> {
  if (!origin || !bearer || !PASS.test(bearer)) return null;
  const hash = await sha256Hex(bearer);
  const { data } = await sb.rpc("rails_app_pass_hit", { p_hash: hash, p_max: PASS_READS });
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || row.partner_id !== site.id) return null;
  // A pass works only from the address it was given to. A review pass was given to no address: it works from a machine's own, and is never a customer's.
  const review = row.origin === REVIEW_ORIGIN;
  if (review ? !isLoopback(origin) || Boolean(row.session_id) : row.origin !== origin) return null;
  if (row.session_id) { const session = await sessionById(sb, site, String(row.session_id), d); return session ? { owner: { kind: "customer", session }, review, hash } : null; }
  const practice = await practiceById(sb, site, String(row.practice_id), d);
  return practice ? { owner: { kind: "practice", practice }, review, hash } : null;
}
const passOwner = async (sb: any, site: Site, origin: string | null, bearer: string | null, d: Deps): Promise<Owner | null> => (await passHolder(sb, site, origin, bearer, d))?.owner ?? null;
/** The holder of a pass that may do more than read. Quarter's own check never may. */
const actor = async (sb: any, site: Site, origin: string | null, bearer: string | null, d: Deps): Promise<Holder | null> => { const h = await passHolder(sb, site, origin, bearer, d); return h && !h.review ? h : null; };

/** The few things about the customer a built app's first screen shows. Never an id, a PIN state beyond yes or no, or a card. */
function homeView(site: Site, w: any, practice: boolean) {
  const level = w?.level ? { level: Number(w.level.level), name: String(w.level.name ?? "") } : null;
  const a = w?.account ?? null;
  return {
    ok: true, business: site.name, practice, first_name: w?.first_name ?? null, username: w?.username ?? null, level,
    has_bank: w?.has_bank === true, has_pin: w?.payments?.has_pin === true,
    account: a ? { account_number: a.account_number ?? null, account_name: a.account_name ?? null, bank: a.bank ?? null, balance: a.balance ?? null, ...(a.saved ? { saved: a.saved } : {}), currency: "ngn" } : null,
  };
}
const proposalMine = (row: any, owner: Owner) => (owner.kind === "customer" ? row.customer_id === owner.session.customer_id : row.practice_id === owner.practice.id);

const shown = (e: any): { title: string; body: string } => ({ title: String(e?.title ?? "We couldn't check that"), body: String(e?.body ?? "Please try again in a moment.") });
/** One read for the pass's own customer. Only the names in the catalogue, and only those this business has switched on. */
export async function readFor(sb: any, site: Site, origin: string | null, bearer: string | null, body: { name?: unknown; input?: unknown }, url: string, sealed: string, d: Deps = realDeps): Promise<Answer> {
  const owner = await passOwner(sb, site, origin, bearer, d);
  if (!owner) return refuse(401, "signed_out");
  if (!isRead(body.name) || !READS[body.name].when(await d.offers(sb, site))) return refuse(404, "not_offered");
  const input = readInput(body.name, body.input);
  if (!input) return refuse(400, "bad_request");
  if (body.name === "proposal") {
    const { data: row } = await sb.from("rails_app_proposals").select("id, customer_id, practice_id, ask, state, outcome, expires_at").eq("id", input["id"]).eq("partner_id", site.id).maybeSingle();
    if (!row || !proposalMine(row, owner)) return refuse(404, "not_found");
    const state = row.state === "pending" && Date.parse(row.expires_at) <= d.now() ? "expired" : String(row.state);
    return { status: 200, body: { ok: true, id: row.id, ask: row.ask, state, ...(row.outcome?.title ? { title: String(row.outcome.title), body: String(row.outcome.body ?? "") } : {}) } };
  }
  let run: Run;
  if (owner.kind === "practice") {
    const setup = await d.setup(sb, site), a = owner.practice.state.account;
    if (!a) return refuse(401, "signed_out");
    if (body.name === "home") return { status: 200, body: homeView(site, practiceWallet(a, { id: site.id, name: site.name, color: null, on_color: null, logo: null }, setup), true) };
    run = practiceRun(sb, owner.practice, setup, d);
  } else {
    if (body.name === "home") return { status: 200, body: homeView(site, await d.home(sb, owner.session), false) };
    run = d.passRun(sb, owner.session, url, sealed);
  }
  if (body.name === "transfer.check") {
    // The name, the fee and the total only: what a later send needs stays on the server.
    const pre = await run("transfer.preview", input);
    return { status: 200, body: pre?.ok ? { ok: true, name: String(pre.account_name ?? ""), fee: String(pre.fee ?? ""), total: String(pre.total ?? "") } : { ok: false, explained: shown(pre?.explained) } };
  }
  const answer = await run(body.name, input);
  // A look-up that came back empty tells the app the words to show and nothing else.
  return { status: 200, body: answer && answer.ok === false && answer.explained ? { ...answer, explained: shown(answer.explained) } : answer };
}

/** Writes down a change the app asks for and answers with the sealed page where the customer can approve it. Nothing is carried out here. */
export async function propose(sb: any, site: Site, origin: string | null, bearer: string | null, body: { name?: unknown; input?: unknown; return?: unknown }, sealed: string, d: Deps = realDeps): Promise<Answer> {
  const owner = await passOwner(sb, site, origin, bearer, d);
  if (!owner || !origin) return refuse(401, "signed_out");
  if (!isAsk(body.name) || !ASKS[body.name].when(await d.offers(sb, site))) return refuse(404, "not_offered", "That isn't offered here. Nothing was changed.");
  const input = askInput(body.name, body.input);
  if (!input.ok) return refuse(400, "bad_request", input.message);
  // The customer is only ever sent back to the address that asked.
  const back = returnAddress(body.return, [origin]);
  if (!back) return refuse(400, "bad_request");
  const mine = owner.kind === "customer" ? { customer_id: owner.session.customer_id } : { practice_id: owner.practice.id };
  const waiting = sb.from("rails_app_proposals").select("id", { count: "exact", head: true }).eq("partner_id", site.id).eq("state", "pending").gt("expires_at", iso(d.now()));
  const { count, error } = await (owner.kind === "customer" ? waiting.eq("customer_id", owner.session.customer_id) : waiting.eq("practice_id", owner.practice.id));
  if (error) return refuse(503, "unavailable");
  if ((count ?? 0) >= OPEN_PROPOSALS) return refuse(429, "too_many", "Finish or cancel what is already waiting for your approval first.");
  const token = randomToken("qp_", 40);
  const { data: row, error: e } = await sb.from("rails_app_proposals").insert({ partner_id: site.id, ...mine, token_hash: await sha256Hex(token), ask: body.name, input: input.input, origin, return_url: back.url, expires_at: iso(d.now() + PROPOSAL_MINUTES * 60_000) }).select("id").single();
  if (e || !row) return refuse(503, "unavailable");
  return { status: 200, body: { ok: true, id: row.id, approve: `${sealed}?approve=${token}` } };
}

// ───── The sealed approval screen ─────
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
type Looked = { ok: true; facts: Facts } | { ok: false; explained: Explained };
/** What Quarter looks up itself before the customer is asked: the real name behind an account number, the group or goal as Quarter holds it. */
async function factsFor(run: Run, ask: AskName, input: Record<string, unknown>): Promise<Looked> {
  if (ask === "transfer.send") {
    const pre = await run("transfer.preview", { bank_code: input["bank_code"], account_number: input["account_number"], amount: input["amount"] });
    if (!pre?.ok) return { ok: false, explained: pre?.explained ?? no("We couldn't find that account", "Check the bank and the account number. Nothing was sent.") };
    const banks = await run("banks", {});
    const bank = Array.isArray(banks) ? banks.find((b: any) => b?.code === input["bank_code"])?.name : null;
    return { ok: true, facts: { name: String(pre.account_name), fee: String(pre.fee), total: String(pre.total), ...(typeof bank === "string" ? { bank } : {}) } };
  }
  if (ask === "people.send") {
    const found = await run("people.find", { who: input["who"], amount: input["amount"] });
    if (!found?.ok || !found.name) return { ok: false, explained: found?.explained ?? no("We couldn't find that person", "Check their username, phone number or account number. Nothing was sent.") };
    return { ok: true, facts: { name: String(found.name), fee: String(found.fee ?? "0.00"), ...(found.username ? { username: String(found.username) } : {}) } };
  }
  if (ask === "beneficiaries.remove") {
    const list = await run("beneficiaries.list", {});
    const b = Array.isArray(list?.items) ? list.items.find((x: any) => x?.id === input["id"]) : null;
    if (!b) return { ok: false, explained: NOT_YOURS };
    return { ok: true, facts: { name: String(b.account_name ?? ""), account: `${String(b.account_number ?? "")}${b.bank_name ? ` · ${String(b.bank_name)}` : ""}` } };
  }
  if (ask === "thrift.start" || ask === "thrift.leave" || ask === "thrift.pay") {
    const home = await run("thrift.home", {});
    const g = Array.isArray(home?.groups) ? home.groups.find((x: any) => x?.id === input["group"]) : null;
    if (!g) return { ok: false, explained: NOT_YOURS };
    const round = ask === "thrift.pay" && Array.isArray(g.rounds) ? g.rounds.find((r: any) => r?.round === input["round"]) : null;
    if (ask === "thrift.pay" && !round) return { ok: false, explained: no("That round isn't in this group", "Nothing was moved.") };
    return { ok: true, facts: { group: String(g.name ?? ""), amount: String(g.amount ?? ""), ...(round?.to ? { to: String(round.to) } : {}) } };
  }
  if (ask === "savings.add" || ask === "savings.release" || ask === "savings.break" || ask === "savings.auto") {
    const home = await run("savings.home", {});
    const g = Array.isArray(home?.goals) ? home.goals.find((x: any) => x?.id === input["goal"]) : null;
    if (!g) return { ok: false, explained: NOT_YOURS };
    const facts: Facts = { goal: String(g.name ?? ""), opens: String(g.release_on ?? ""), saved: String(g.saved ?? "") };
    if (ask !== "savings.break") return { ok: true, facts };
    const q = await run("savings.break_quote", { goal: input["goal"] });
    return q?.ok ? { ok: true, facts: { ...facts, fee: String(q.fee), get: String(q.get) } } : { ok: false, explained: no("This goal opens on its day", "Opening early isn't offered here. Nothing was changed.") };
  }
  return { ok: true, facts: {} };
}

/** Carries out an approved change through the customer's own actions, with the PIN they typed on the sealed screen. */
async function carryOut(run: Run, ask: AskName, input: Record<string, unknown>, facts: Facts, pin: string, key: string): Promise<any> {
  if (ask === "transfer.send") {
    // The account is looked up again now: the money goes only to the name the customer was shown.
    const pre = await run("transfer.preview", { bank_code: input["bank_code"], account_number: input["account_number"], amount: input["amount"] });
    if (!pre?.ok) return pre ?? { ok: false, explained: no("We couldn't find that account", "Nothing was sent.") };
    if (!same(String(pre.account_name), facts["name"] ?? "")) return { ok: false, explained: no("That account's name has changed", "Go back and start again. Nothing was sent.") };
    return run("transfer.send", { ...input, session_id: pre.session_id, account_name: pre.account_name, ...(facts["bank"] ? { bank_name: facts["bank"] } : {}), pin, key });
  }
  // The person is found again as the money is sent: it goes to the name the customer was shown, or to nobody.
  if (ask === "people.send") return run(ask, { ...input, name: facts["name"] ?? "", pin, key });
  if (ask === "bills.pay" || ask === "savings.add") return run(ask, { ...input, pin, key });
  if (ask === "thrift.pay" || ask === "savings.break" || ask === "savings.auto") return run(ask, { ...input, pin });
  if (ask === "rewards.move") return run(ask, { key });
  return run(ask, input);
}

export type ProposalView =
  | { state: "sign_in" }
  | { state: "gone"; explained: Explained }
  | { state: "pending"; id: string; summary: Summary; money: boolean; practice: boolean; minutes: number }
  | { state: "ended"; result: "done" | "refused" | "unclear" | "cancelled" | "expired"; explained: Explained | null; back: string };

const ended = (row: any, result: "done" | "refused" | "unclear" | "cancelled" | "expired", explained: Explained | null): ProposalView => ({ state: "ended", result, explained, back: backWith(String(row.return_url), { qdone: String(row.id), r: result }) });
const outcomeOf = (row: any): Explained | null => (row.outcome?.title ? { title: String(row.outcome.title), body: String(row.outcome.body ?? ""), nothingMoved: row.state !== "unclear" && row.state !== "working", actions: [] } : null);

async function findProposal(sb: any, site: Site, tokens: Tokens, token: unknown, d: Deps): Promise<{ row: any; owner: Owner } | ProposalView> {
  if (typeof token !== "string" || !PROPOSAL.test(token)) return { state: "gone", explained: GONE };
  const { data: row } = await sb.from("rails_app_proposals").select("*").eq("token_hash", await sha256Hex(token)).eq("partner_id", site.id).maybeSingle();
  if (!row) return { state: "gone", explained: GONE };
  const owner = await sealedOwner(sb, site, tokens, d);
  if (!owner) return row.customer_id ? { state: "sign_in" } : { state: "gone", explained: GONE };
  // Someone else is signed in on this device: they are told nothing about it.
  if (!proposalMine(row, owner)) return { state: "gone", explained: GONE };
  return { row, owner };
}
const runFor = async (sb: any, site: Site, owner: Owner, tokens: Tokens, url: string, sealed: string, d: Deps): Promise<Run> =>
  owner.kind === "customer" ? d.sealedRun(sb, String(tokens.session), url, sealed) : practiceRun(sb, owner.practice, await d.setup(sb, site), d);

/** What the sealed approval screen shows for a proposal: Quarter's own words for it, for the customer it belongs to. */
export async function proposalView(sb: any, site: Site, tokens: Tokens, token: unknown, url: string, sealed: string, d: Deps = realDeps): Promise<ProposalView> {
  const found = await findProposal(sb, site, tokens, token, d);
  if ("state" in found) return found;
  const { row, owner } = found;
  if (row.state === "working" || row.state === "unclear") return ended(row, "unclear", UNCLEAR);
  if (row.state !== "pending") return ended(row, row.state, outcomeOf(row));
  if (Date.parse(row.expires_at) <= d.now()) return ended(row, "expired", no("This request ran out of time", "Go back to the app and try again. Nothing was changed."));
  if (!isAsk(row.ask)) return { state: "gone", explained: GONE };
  let facts = row.facts as Facts | null;
  if (!facts) {
    const looked = await factsFor(await runFor(sb, site, owner, tokens, url, sealed, d), row.ask, row.input ?? {});
    if (!looked.ok) {
      await sb.from("rails_app_proposals").update({ state: "refused", outcome: { title: looked.explained.title, body: looked.explained.body }, decided_at: iso(d.now()) }).eq("id", row.id).eq("state", "pending");
      return ended(row, "refused", looked.explained);
    }
    facts = looked.facts;
    await sb.from("rails_app_proposals").update({ facts }).eq("id", row.id).eq("state", "pending");
  }
  return { state: "pending", id: String(row.id), summary: summaryOf(row.ask, row.input ?? {}, facts), money: ASKS[row.ask as AskName].money, practice: owner.kind === "practice", minutes: Math.max(1, Math.ceil((Date.parse(row.expires_at) - d.now()) / 60_000)) };
}

export type Decided = { ok: true; result: "done" | "cancelled"; back: string } | { ok: false; explained: Explained; needs_pin?: boolean; /** Set once nothing more can be done here. */ back?: string; result?: "refused" | "unclear" | "expired" };
/**
 * The customer's answer on the sealed screen. Cancel ends it. Approve checks the PIN, claims the proposal so it
 * can only ever be carried out once, and then runs it. A wrong PIN leaves it waiting; an unclear answer is never tried again.
 */
export async function decide(sb: any, site: Site, tokens: Tokens, token: unknown, choice: { approve: boolean; pin?: unknown }, url: string, sealed: string, d: Deps = realDeps): Promise<Decided> {
  const found = await findProposal(sb, site, tokens, token, d);
  if ("state" in found) return { ok: false, explained: found.state === "gone" ? found.explained : GONE };
  const { row, owner } = found;
  const back = (r: string) => backWith(String(row.return_url), { qdone: String(row.id), r });
  if (row.state !== "pending" || !isAsk(row.ask)) return { ok: false, explained: row.state === "working" || row.state === "unclear" ? UNCLEAR : GONE, back: back(row.state === "working" ? "unclear" : String(row.state)) };
  if (Date.parse(row.expires_at) <= d.now()) return { ok: false, explained: no("This request ran out of time", "Go back to the app and try again. Nothing was changed."), back: back("expired"), result: "expired" };
  if (!choice.approve) {
    await sb.from("rails_app_proposals").update({ state: "cancelled", decided_at: iso(d.now()) }).eq("id", row.id).eq("state", "pending");
    return { ok: true, result: "cancelled", back: back("cancelled") };
  }
  const r = await approveRow(sb, row, owner, () => runFor(sb, site, owner, tokens, url, sealed, d), choice.pin, d);
  if (r.ok) return { ok: true, result: "done", back: back("done") };
  if (r.lost) return { ok: false, explained: GONE, back: back("unclear") };
  if (r.result) return { ok: false, explained: r.explained, back: back(r.result), result: r.result };
  return { ok: false, explained: r.explained, ...(r.needs_pin ? { needs_pin: true } : {}) };
}

type Carried = { ok: true } | { ok: false; explained: Explained; needs_pin?: boolean; result?: "refused" | "unclear"; /** Someone else claimed it first. */ lost?: boolean };
/**
 * Approving a waiting proposal: the PIN, then the claim that lets it be carried out only once, then the change
 * itself through the customer's own actions. The sealed screen and the in-app sheet both end here.
 */
async function approveRow(sb: any, row: any, owner: Owner, run: () => Promise<Run>, given: unknown, d: Deps): Promise<Carried> {
  // Every change is approved with the PIN, whether or not money moves.
  const pin = typeof given === "string" && /^\d{4}$/.test(given) ? given : null;
  if (!pin) return { ok: false, explained: no("Enter your PIN", "Type the four digits of your PIN to approve this."), needs_pin: true };
  if (!row.facts) return { ok: false, explained: no("Look at the details first", "Open this page again to see what you are approving.") };
  if (owner.kind === "customer") {
    const checked = await d.checkPin(sb, String(owner.session.customer_id), pin);
    if (!checked.ok) return { ok: false, explained: checked.explained, needs_pin: true };
  } else if (owner.practice.state.account?.pin !== pin) {
    return { ok: false, explained: no("That PIN isn't right", `In practice mode the PIN is ${owner.practice.state.account?.pin === PRACTICE_PIN ? PRACTICE_PIN : "the one you chose"}. Nothing was changed.`), needs_pin: true };
  }
  const { data: claimed } = await sb.from("rails_app_proposals").update({ state: "working", decided_at: iso(d.now()) }).eq("id", row.id).eq("state", "pending").select("id").maybeSingle();
  if (!claimed) return { ok: false, explained: GONE, lost: true };
  let result: any = null;
  try { result = await carryOut(await run(), row.ask, row.input ?? {}, row.facts as Facts, pin, `ap${String(row.id).replace(/-/g, "")}`); } catch { result = null; }
  const finish = async (state: "done" | "refused" | "unclear", said: Explained | null) => { await sb.from("rails_app_proposals").update({ state, outcome: said ? { title: said.title, body: said.body } : { title: "Done", body: "" } }).eq("id", row.id).eq("state", "working"); };
  if (result?.ok === true) { await finish("done", null); return { ok: true }; }
  const said: Explained | null = result?.explained && typeof result.explained.title === "string" ? result.explained : null;
  // Only a definite "nothing moved" is a refusal the customer may try again; anything else is left for them to check.
  if (said && said.nothingMoved === true) { await finish("refused", said); return { ok: false, explained: said, result: "refused" }; }
  await finish("unclear", said ?? UNCLEAR);
  return { ok: false, explained: said ?? UNCLEAR, result: "unclear" };
}


// ───── Inside the app: signing in, the PIN and approvals on Quarter's own sheets ─────
const told = (e: Explained) => ({ title: e.title, message: e.body });
const fine = (body: Record<string, unknown>): Answer => ({ status: 200, body });
const TOO_LONG = { ok: false, message: "This took a little too long. Start again with your email.", restart: true };
const PRACTICE_HINT = `In practice mode the code is ${PRACTICE_CODE}.`;
const record = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** A pass for someone who has just proved who they are inside the app. It lasts no longer than their own sign-in. */
async function grant(sb: any, site: Site, origin: string, whose: { session_id: string } | { practice_id: string }, untilMs: number, d: Deps): Promise<Answer> {
  const pass = randomToken("qv_", 40);
  const until = Math.min(untilMs, d.now() + DIRECT_PASS_MINUTES * 60_000);
  if (!(until > d.now())) return refuse(503, "unavailable");
  const { error } = await sb.from("rails_app_passes").insert({ partner_id: site.id, ...whose, token_hash: await sha256Hex(pass), origin, expires_at: iso(until) });
  return error ? refuse(503, "unavailable") : fine({ ok: true, pass, seconds: Math.max(1, Math.floor((until - d.now()) / 1000)), practice: "practice_id" in whose });
}
async function grantSession(sb: any, site: Site, origin: string, sessionToken: string, d: Deps): Promise<Answer> {
  const s = await d.session(sb, sessionToken, site);
  // The session's own secret stops here: the app is only ever given a pass that names it.
  return s ? grant(sb, site, origin, { session_id: String(s.id) }, Date.parse(String(s.expires_at)), d) : refuse(503, "unavailable");
}

/** Step one of signing in: a code is emailed when the email or username belongs to a customer (or may open an account). The answer never says which. */
export async function signInStart(sb: any, site: Site, body: { id?: unknown }, mailOrigin: string, d: Deps = realDeps): Promise<Answer> {
  const id = signInId(body.id);
  if (!id) return fine({ ok: false, message: "Enter your email address or your username." });
  // A business still testing has no customers: its app signs in a practice customer with practice money.
  if (site.status === "testing") return fine({ ok: true, practice: true, hint: PRACTICE_HINT });
  const r = await d.signIn.request(sb, site, id, mailOrigin);
  return fine(r.ok ? { ok: true, practice: false } : { ok: false, message: "We couldn't send a code just now. Please try again in a moment." });
}

/** Step two: the right code signs the customer in, or proves a new email so an account can be opened with it. */
export async function signInVerify(sb: any, site: Site, origin: string | null, body: { id?: unknown; code?: unknown }, d: Deps = realDeps): Promise<Answer> {
  const id = signInId(body.id), code = typeof body.code === "string" && /^\d{6}$/.test(body.code) ? body.code : null;
  if (!origin || !id || !code) return fine({ ok: false, message: "Enter the six digits of the code." });
  if (site.status === "testing") {
    if (code !== PRACTICE_CODE) return fine({ ok: false, message: `That code isn't right. ${PRACTICE_HINT}` });
    const made = await practiceRow(sb, site, await sha256Hex(randomToken("qt_", 40)), d);
    return made ? grant(sb, site, origin, { practice_id: made }, d.now() + DIRECT_PASS_MINUTES * 60_000, d) : fine({ ok: false, message: "Practice mode is busy right now. Please try again in a little while." });
  }
  const made = await d.signIn.verify(sb, site, id, code);
  if (!made) return fine({ ok: false, message: "That code isn't right or has expired. Check it, or ask for a new one." });
  if ("signup" in made) return fine({ ok: true, signup: made.signup });
  return grantSession(sb, site, origin, made.token, d);
}

const signupToken = (v: unknown): string | null => (typeof v === "string" && /^qn_[A-Za-z0-9]{40}$/.test(v) ? v : null);
/** Opening an account, step two: name, phone and BVN or NIN. The bank checks the number and texts its own code. */
export async function signupDetails(sb: any, site: Site, body: { signup?: unknown; details?: unknown }, url: string, d: Deps = realDeps): Promise<Answer> {
  const token = signupToken(body.signup);
  if (!token || site.status === "testing") return fine(TOO_LONG);
  return fine(await d.signIn.details(sb, site, token, record(body.details), url));
}
/** Opening an account, step three: the bank's code opens the account and signs the new customer in. */
export async function signupFinish(sb: any, site: Site, origin: string | null, body: { signup?: unknown; details?: unknown }, url: string, d: Deps = realDeps): Promise<Answer> {
  const token = signupToken(body.signup);
  if (!origin || !token || site.status === "testing") return fine(TOO_LONG);
  const r = await d.signIn.finish(sb, site, token, record(body.details), url);
  return r.ok ? grantSession(sb, site, origin, r.token, d) : fine(r);
}

/** Ends the pass and, for a customer, the sign-in behind it. */
export async function signOut(sb: any, site: Site, origin: string | null, bearer: string | null, d: Deps = realDeps): Promise<Answer> {
  const h = await actor(sb, site, origin, bearer, d);
  if (!h) return refuse(401, "signed_out");
  await sb.from("rails_app_passes").update({ expires_at: iso(d.now()) }).eq("token_hash", h.hash);
  if (h.owner.kind === "customer") await sb.from("rails_sessions").update({ expires_at: iso(d.now()) }).eq("id", h.owner.session.id).eq("opened_by", "customer");
  return fine({ ok: true });
}

/** The customer's PIN, for Quarter's own sheet: whether there is one, the emailed code, and setting it. The PIN itself is only ever sent, never read back. */
export async function pinOp(sb: any, site: Site, origin: string | null, bearer: string | null, op: "state" | "code" | "set", body: { pin?: unknown; code?: unknown }, mailOrigin: string, d: Deps = realDeps): Promise<Answer> {
  const h = await actor(sb, site, origin, bearer, d);
  if (!h) return refuse(401, "signed_out");
  const pin = typeof body.pin === "string" && /^\d{4}$/.test(body.pin) ? body.pin : null;
  const code = typeof body.code === "string" && /^\d{6}$/.test(body.code) ? body.code : null;
  if (op === "set" && !pin) return fine({ ok: false, message: "Enter four digits." });
  if (h.owner.kind === "practice") {
    const own = h.owner.practice.state.account?.pin ?? null;
    if (op === "state") return fine({ ok: true, has_pin: own !== null, locked_minutes: 0, email_hint: null, first_pin: false, practice: true, hint: `In practice mode ${own === PRACTICE_PIN ? `the PIN is ${PRACTICE_PIN} and ` : ""}every code is ${PRACTICE_CODE}.` });
    if (op === "code") return fine({ ok: true, email_hint: null, hint: PRACTICE_HINT });
    const r = await practiceRun(sb, h.owner.practice, await d.setup(sb, site), d)("pin.set", { code: code ?? "", pin });
    return fine(r?.ok === true ? { ok: true } : { ok: false, message: String(r?.message ?? "Your PIN could not be saved. Try again.") });
  }
  if (op === "state") { const st = await d.pin.state(sb, h.owner.session); return st ? fine({ ok: true, ...st, practice: false }) : refuse(503, "unavailable"); }
  if (op === "code") return fine(await d.pin.code(sb, h.owner.session, mailOrigin));
  return fine(await d.pin.set(sb, h.owner.session, code, pin!));
}

const actRunFor = async (sb: any, site: Site, owner: Owner, url: string, sealed: string, d: Deps): Promise<Run> =>
  owner.kind === "customer" ? d.actRun(sb, owner.session, url, sealed) : practiceRun(sb, owner.practice, await d.setup(sb, site), d);

/**
 * A change the customer is about to approve inside the app. It is written down, Quarter looks up what it names
 * (the real name behind an account number, the fee, the group or goal as Quarter holds it) and answers with its
 * own words for it. Nothing is carried out here. One waits at a time: a new one replaces whatever was still open.
 */
export async function prepare(sb: any, site: Site, origin: string | null, bearer: string | null, body: { name?: unknown; input?: unknown }, url: string, sealed: string, d: Deps = realDeps): Promise<Answer> {
  const h = await actor(sb, site, origin, bearer, d);
  if (!h || !origin) return refuse(401, "signed_out");
  const owner = h.owner;
  if (!isAsk(body.name) || !ASKS[body.name].when(await d.offers(sb, site))) return refuse(404, "not_offered", "That isn't offered here. Nothing was changed.");
  const input = askInput(body.name, body.input);
  if (!input.ok) return refuse(400, "bad_request", input.message);
  const mine = owner.kind === "customer" ? { customer_id: owner.session.customer_id } : { practice_id: owner.practice.id };
  const lately = sb.from("rails_app_proposals").select("id", { count: "exact", head: true }).eq("partner_id", site.id).gt("created_at", iso(d.now() - PROPOSAL_MINUTES * 60_000));
  const { count, error: unread } = await (owner.kind === "customer" ? lately.eq("customer_id", owner.session.customer_id) : lately.eq("practice_id", owner.practice.id));
  if (unread) return refuse(503, "unavailable");
  if ((count ?? 0) >= PREPARES_PER_WINDOW) return refuse(429, "too_many", "That's a lot of tries in a short while. Please wait a few minutes and try again. Nothing was changed.");
  const open = sb.from("rails_app_proposals").update({ state: "cancelled", decided_at: iso(d.now()) }).eq("partner_id", site.id).eq("state", "pending").eq("origin", origin);
  await (owner.kind === "customer" ? open.eq("customer_id", owner.session.customer_id) : open.eq("practice_id", owner.practice.id));
  const ticket = randomToken("qp_", 40);
  const { data: row, error } = await sb.from("rails_app_proposals").insert({ partner_id: site.id, ...mine, token_hash: await sha256Hex(ticket), ask: body.name, input: input.input, origin, return_url: `${origin}${APP_PATH}`, expires_at: iso(d.now() + PROPOSAL_MINUTES * 60_000) }).select("id").single();
  if (error || !row) return refuse(503, "unavailable");
  let looked: Looked;
  try { looked = await factsFor(await actRunFor(sb, site, owner, url, sealed, d), body.name, input.input); } catch { looked = { ok: false, explained: no("That couldn't be checked just now", "Nothing was changed. Please try again in a moment.") }; }
  if (!looked.ok) {
    await sb.from("rails_app_proposals").update({ state: "refused", outcome: { title: looked.explained.title, body: looked.explained.body }, decided_at: iso(d.now()) }).eq("id", row.id).eq("state", "pending");
    return fine({ ok: false, id: row.id, result: "refused", ...told(looked.explained) });
  }
  await sb.from("rails_app_proposals").update({ facts: looked.facts }).eq("id", row.id).eq("state", "pending");
  const pin = owner.kind === "practice" ? { has_pin: owner.practice.state.account?.pin != null, locked_minutes: 0, first_pin: false } : await d.pin.state(sb, owner.session);
  return fine({ ok: true, id: row.id, ticket, summary: summaryOf(body.name, input.input, looked.facts), money: ASKS[body.name].money, practice: owner.kind === "practice", minutes: PROPOSAL_MINUTES, has_pin: pin?.has_pin === true, first_pin: pin?.first_pin === true, locked_minutes: pin?.locked_minutes ?? 0 });
}

/**
 * The customer's answer on the sheet inside the app: their PIN approves the change they were shown, and it is
 * carried out once. `approve: false` cancels it. Only the customer the change was written down for, from the
 * address it was asked at, is answered.
 */
export async function approve(sb: any, site: Site, origin: string | null, bearer: string | null, body: { ticket?: unknown; pin?: unknown; approve?: unknown }, url: string, sealed: string, d: Deps = realDeps): Promise<Answer> {
  const h = await actor(sb, site, origin, bearer, d);
  if (!h || !origin) return refuse(401, "signed_out");
  const gone = fine({ ok: false, result: "expired", ...told(GONE) });
  if (typeof body.ticket !== "string" || !PROPOSAL.test(body.ticket)) return gone;
  const { data: row } = await sb.from("rails_app_proposals").select("*").eq("token_hash", await sha256Hex(body.ticket)).eq("partner_id", site.id).maybeSingle();
  if (!row || row.origin !== origin || !proposalMine(row, h.owner)) return gone;
  if (row.state === "working" || row.state === "unclear") return fine({ ok: false, id: row.id, result: "unclear", ...told(UNCLEAR) });
  if (row.state !== "pending" || !isAsk(row.ask)) return fine({ ok: row.state === "done", id: row.id, result: String(row.state), ...told(outcomeOf(row) ?? GONE) });
  if (Date.parse(row.expires_at) <= d.now()) return fine({ ok: false, id: row.id, result: "expired", title: "This request ran out of time", message: "Start it again. Nothing was changed." });
  if (body.approve === false) {
    await sb.from("rails_app_proposals").update({ state: "cancelled", decided_at: iso(d.now()) }).eq("id", row.id).eq("state", "pending");
    return fine({ ok: true, id: row.id, result: "cancelled" });
  }
  const r = await approveRow(sb, row, h.owner, () => actRunFor(sb, site, h.owner, url, sealed, d), body.pin, d);
  if (r.ok) return fine({ ok: true, id: row.id, result: "done" });
  if (r.lost) return fine({ ok: false, id: row.id, result: "unclear", ...told(UNCLEAR) });
  return fine({ ok: false, id: row.id, ...(r.result ? { result: r.result } : {}), ...(r.needs_pin ? { needs_pin: true } : {}), set_pin: r.explained.actions.some((a: { kind?: unknown }) => a.kind === "set_pin"), ...told(r.explained) });
}

/** Where the customer stands on the levels, and starting their next identity check, which opens inside the app. */
export async function levelOp(sb: any, site: Site, origin: string | null, bearer: string | null, op: "state" | "start", d: Deps = realDeps): Promise<Answer> {
  const h = await actor(sb, site, origin, bearer, d);
  if (!h || !origin) return refuse(401, "signed_out");
  const view = (w: any, practice: boolean) => {
    const next = w?.level?.next ?? null;
    return { ok: true, practice, level: w?.level ? { level: Number(w.level.level), name: String(w.level.name ?? "") } : null, next: next ? { level: Number(next.level), name: String(next.name ?? "") } : null, upgrade: String(w?.upgrade?.state ?? "off") };
  };
  if (h.owner.kind === "practice") {
    const setup = await d.setup(sb, site);
    if (op === "start") { const r = await practiceRun(sb, h.owner.practice, setup, d)("upgrade", {}); return fine({ ok: r?.ok === true, url: null, practice: true }); }
    const a = h.owner.practice.state.account;
    return a ? fine(view(practiceWallet(a, { id: site.id, name: site.name, color: null, on_color: null, logo: null }, setup), true)) : refuse(401, "signed_out");
  }
  if (op === "state") return fine(view(await d.home(sb, h.owner.session), false));
  const r = await d.upgrade(sb, h.owner.session, `${origin}${APP_PATH}`);
  return fine({ ok: r.url !== null, url: r.url, error: r.error, practice: false });
}
