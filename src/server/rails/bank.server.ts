/**
 * The standalone bank with I/O: finding a business's banking site, signing its customers in with an emailed
 * code, their PIN, and the payments a hosted page may make. Every payment goes through the partner's own routes
 * (`handleRailsAsPartner`), so fees, levels, daily limits, the ledger and repeat protection are the same ones the
 * API uses; this file only decides WHO may ask.
 */
import { leadOf, type Lead } from "@/lib/quarter-thrift";
import { cleanDesign, type AppDesign } from "@/lib/quarter-app-design";
import { AirtimeInput, FIRST_PIN_MINUTES, CODES_PER_HOUR, CODE_MAX_ATTEMPTS, CODE_MINUTES, CUSTOMER_SESSION_MINUTES, PIN_LOCK_MINUTES, PIN_MAX_ATTEMPTS, TransferInput, TransferPreviewInput, customerCapabilities, emailHint, googleProof, hostOf, paymentKey, pinLock, pinProblem, siteHost, siteSlug, usernameOf, type SignInId } from "./bank";
import { publicBalance } from "./banking";
import { computeFee, fromUnits, toUnits, type FeeRule } from "./economics";
import { brandColor, brandLogo, onColor, supportAgent } from "./hosted";
import { explainRefusal, type Explained } from "./insights";
import { hasLevels, lagosDayStart, publicLadder, publicLevel } from "./levels";
import { levelRules, levelState, shownWalletTier } from "./levels.server";
import { hmacHex, randomToken, safeEqual, safeHaven, sha256Hex } from "./providers.server";
import { liveSession } from "./verification.server";
import { DEFAULT_PUBLIC_ORIGIN, isPrivateHost } from "@/server/public-origin";

const SITE = "id, name, status, brand_color, logo_url, site_slug, site_host, site_host_status, web_host, support_agent_id, assistant_enabled, signup_enabled, sender_name, reply_to_email, email_from, email_key, parts, thrift, savings, akawo, product_type, app_design";
export type Site = { id: string; name: string; status: string; brand_color: string | null; logo_url?: string | null; site_slug: string | null; site_host: string | null; site_host_status?: string | null; web_host?: string | null; support_agent_id: string | null; assistant_enabled: boolean; signup_enabled: boolean; sender_name: string | null; reply_to_email: string | null; parts?: string[] | null; thrift?: boolean | null; product_type?: string | null; app_design?: unknown };
/** `agent` is the business's own Custard AI assistant, when it has one. */
export type PublicSite = { id: string; live: boolean; name: string; color: string | null; on_color: string | null; logo: string | null; signup: boolean; agent: string | null; /** What the business's product is built around, for the words on its first screen. */ lead?: Lead | null; /** How this business's app looks and moves; none keeps the standard look. */ design?: AppDesign | null };
/** New customers may open an account on the bank only once the business is approved and has not switched it off. */
export const maySignUp = (p: { status: string; signup_enabled?: unknown }): boolean => p.status === "active" && p.signup_enabled !== false;
export const publicSite = (p: Site): PublicSite => {
  // The business's own colour leads; a designed app without one wears its design's colour.
  const design = cleanDesign(p.app_design), color = brandColor(p.brand_color) ?? brandColor(design?.color);
  return { id: p.id, live: p.status === "active", name: p.name, color, on_color: color ? onColor(color) : null, logo: brandLogo(p.logo_url), signup: maySignUp(p), agent: supportAgent(p.support_agent_id), lead: leadOf(p), ...(design ? { design } : {}) };
};
const serves = (p: any): p is Site => Boolean(p) && (p.status === "active" || p.status === "testing");

/** The business whose bank lives at this short name (on Quarter's address) or at this host (the business's own address). */
export async function siteFor(sb: any, by: { slug?: string | null; host?: string | null }): Promise<Site | null> {
  const slug = by.slug ? siteSlug(by.slug) : null;
  if (slug) {
    const { data } = await sb.from("rails_partners").select(SITE).eq("site_slug", slug).maybeSingle();
    return serves(data) ? data : null;
  }
  const host = by.host ? hostOf(by.host) : "";
  if (!host) return null;
  const { data } = await sb.from("rails_partners").select(SITE).eq("site_host", host).maybeSingle();
  return serves(data) ? data : null;
}

/** The business with this id, when its app is being served at all. */
export async function siteById(sb: any, id: string): Promise<Site | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const { data } = await sb.from("rails_partners").select(SITE).eq("id", id).maybeSingle();
  return serves(data) ? data : null;
}

/** What a testing business's practice app is made of: the real levels, the parts it switched on and its own reward rules. */
export async function practiceSetupFor(sb: any, site: Site): Promise<import("@/lib/bank-practice").PracticeSetup> {
  const [{ publicLadder }, { levelRules }, { cleanParts, shows }, { cleanProgram, publicProgram }] = await Promise.all([import("./levels"), import("./levels.server"), import("@/lib/quarter-plan"), import("@/lib/quarter-rewards")]);
  const { data: rewards } = await sb.from("rails_reward_programs").select("enabled, cashback, referral, min_redeem, low_alert").eq("partner_id", site.id).maybeSingle();
  const { data: offers } = await sb.from("rails_partners").select("thrift, savings, akawo, product_type, markups").eq("id", site.id).maybeSingle();
  const parts = cleanParts(site.parts);
  const levels = publicLadder(await levelRules(sb)).filter((l) => l.level >= 1).map((l) => ({ level: l.level as number, name: l.name, unlocks: l.unlocks as string[], limits: l.limits, requires: l.requires as string[] }));
  return { levels, parts: { cards: shows(parts, "cards"), crypto: shows(parts, "crypto"), dollars: shows(parts, "dollars") }, rewards: rewards ? publicProgram(cleanProgram(rewards)) : null, thrift: offers?.thrift === true, savings: offers?.savings === true, akawo: offers?.akawo === true, savings_early: (await import("./economics")).cleanMarkups(offers?.markups).savings_break ?? null, lead: leadOf(offers) };
}

const hostCache = new Map<string, { at: number; is: boolean }>();
/**
 * Whether this host is some business's own banking address; remembered for a minute per worker. When it cannot
 * be looked up, the last known answer stands; with none, the answer is null and the caller must not serve the host.
 */
export async function isSiteHost(sb: any, host: string): Promise<boolean | null> {
  const h = hostOf(host), hit = hostCache.get(h);
  if (hit && Date.now() - hit.at < 60_000) return hit.is;
  let data: any = null, error: unknown = null;
  try { ({ data, error } = await sb.from("rails_partners").select("id").eq("site_host", h).maybeSingle()); } catch (e) { error = e; }
  if (error) return hit ? hit.is : null;
  if (hostCache.size > 500) hostCache.clear();
  hostCache.set(h, { at: Date.now(), is: Boolean(data) });
  return Boolean(data);
}

export type OwnAddress = { kind: "web"; url: string; projectId: string } | { kind: "app" } | null;
/**
 * What a business's own address serves: its built website (and where that website is kept) or its signed-in
 * app. Nothing when no working business has the address, or its website is not ready. Throws when it cannot be read.
 */
export async function ownAddress(sb: any, host: string): Promise<OwnAddress> {
  const h = siteHost(hostOf(host));
  if (!h) return null;
  const [app, web] = await Promise.all([
    sb.from("rails_partners").select("id, status").eq("site_host", h).maybeSingle(),
    sb.from("rails_partners").select("id, status").eq("web_host", h).maybeSingle(),
  ]);
  if (app.error || web.error) throw new Error("address not read");
  if (serves(app.data)) return { kind: "app" };
  if (!serves(web.data)) return null;
  const { data: product, error } = await sb.from("quarter_products").select("state, url, project_id, live_project_id, live_url").eq("partner_id", web.data.id).maybeSingle();
  if (error) throw new Error("address not read");
  // While a product is built again, the website it already had online keeps answering on its own address.
  if (product && product.state !== "ready" && product.live_project_id && typeof product.live_url === "string" && /^https:\/\/[a-z0-9.-]+\.pages\.dev\/?$/.test(product.live_url)) return { kind: "web", url: product.live_url.replace(/\/$/, ""), projectId: String(product.live_project_id) };
  if (product?.state !== "ready" || typeof product.url !== "string" || !/^https:\/\/[a-z0-9.-]+\.pages\.dev\/?$/.test(product.url)) return null;
  return { kind: "web", url: product.url.replace(/\/$/, ""), projectId: String(product.project_id) };
}

export const secret = () => { const s = process.env["QUARTER_PIN_SECRET"]; return s && s.length >= 32 ? s : null; };
const codeHash = (key: string, customerId: string, purpose: string, code: string) => hmacHex(key, `code:${purpose}:${customerId}:${code}`);
const pinHash = (key: string, customerId: string, salt: string, pin: string) => hmacHex(key, `pin:${customerId}:${salt}:${pin}`);
export function sixDigits(): string {
  const buf = new Uint32Array(1);
  for (;;) { crypto.getRandomValues(buf); const n = buf[0] ?? 0; if (n < 4_294_000_000) return String(n % 1_000_000).padStart(6, "0"); }
}

/** Where this app's own email sender is reached: itself while developing, otherwise its public address (never a business's own address). */
export function emailOrigin(requestUrl: string): string {
  try { const u = new URL(requestUrl); if (isPrivateHost(u.hostname)) return u.origin; } catch { /* fall through */ }
  return (process.env["PETAL_PUBLIC_ORIGIN"] || DEFAULT_PUBLIC_ORIGIN).replace(/\/+$/, "");
}

type Sender = { id: string; name: string; sender_name?: string | null; reply_to_email?: string | null; email_from?: string | null; email_key?: string | null };
/** Emails one code under the business's own name, with replies going to the business. */
export async function deliver(partner: Sender, to: string, firstName: string | null, code: string, purpose: "sign_in" | "pin" | "sign_up", origin: string, reference: string, sb?: any): Promise<boolean> {
  // The business's own email account first, Quarter's sender as the fallback, and a note of what went out (never the code).
  const { sendCustomerMail } = await import("./customer-mail.server");
  return sendCustomerMail(partner, { to, templateName: "customer-sign-in-code", kind: purpose, reference, templateData: { code, purpose, minutes: CODE_MINUTES, firstName } }, origin, sb);
}

type CodeResult = "sent" | "too_many" | "no_email" | "unavailable";
async function sendCode(sb: any, partner: Sender, c: { id: string; email?: string | null; first_name?: string | null }, purpose: "sign_in" | "pin", origin: string): Promise<CodeResult> {
  const key = secret(), internal = process.env["BUILDER_SHARED_SECRET"];
  if (!key || !internal) return "unavailable";
  if (!c.email || !emailHint(c.email)) return "no_email";
  const { count, error } = await sb.from("rails_login_codes").select("id", { count: "exact", head: true }).eq("customer_id", c.id).gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  if (error) return "unavailable";
  if ((count ?? 0) >= CODES_PER_HOUR) return "too_many";
  const code = sixDigits();
  const { data: row, error: e } = await sb.from("rails_login_codes").insert({ partner_id: partner.id, customer_id: c.id, purpose, code_hash: await codeHash(key, c.id, purpose, code), expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString() }).select("id").single();
  if (e || !row) return "unavailable";
  if (!(await deliver(partner, c.email, c.first_name ?? null, code, purpose, origin, `qcode-${row.id}`, sb))) {
    await sb.from("rails_login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id);
    return "unavailable";
  }
  return "sent";
}

/** Checks a typed code against the customer's newest unused one. Each look uses up one of its few tries; a right code works once. */
async function redeemCode(sb: any, customerId: string, purpose: "sign_in" | "pin", code: string): Promise<boolean> {
  const key = secret();
  if (!key) return false;
  const { data: row } = await sb.from("rails_login_codes").select("id, code_hash").eq("customer_id", customerId).eq("purpose", purpose).is("used_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!row) return false;
  const { data: may } = await sb.rpc("rails_code_attempt", { p_id: row.id, p_max: CODE_MAX_ATTEMPTS });
  if (may !== true || !safeEqual(String(row.code_hash), await codeHash(key, customerId, purpose, code))) return false;
  const { data: used } = await sb.from("rails_login_codes").update({ used_at: new Date().toISOString() }).eq("id", row.id).is("used_at", null).select("id").maybeSingle();
  return Boolean(used);
}

/** The one individual customer of this business with this email, or null when there is none or more than one. */
export async function customerByEmail(sb: any, partnerId: string, email: string) {
  const like = email.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const { data } = await sb.from("rails_customers").select("id, email, first_name, account_type, pooled").eq("partner_id", partnerId).ilike("email", like).limit(3);
  const rows = (data ?? []).filter((c: any) => hasLevels(c));
  return rows.length === 1 ? rows[0] : null;
}

/** The one individual customer of this business holding this username. */
export async function customerByUsername(sb: any, partnerId: string, username: string) {
  const { data } = await sb.from("rails_customers").select("id, email, first_name, account_type, pooled").eq("partner_id", partnerId).eq("username", username).limit(2);
  const rows = (data ?? []).filter((c: any) => hasLevels(c));
  return rows.length === 1 ? rows[0] : null;
}
const customerFor = (sb: any, partnerId: string, id: SignInId) => (id.kind === "email" ? customerByEmail(sb, partnerId, id.email) : customerByUsername(sb, partnerId, id.username));

/** Sends a sign-in code when the email or username belongs to one customer of this business. The answer never says whether it did. */
export async function requestSignIn(sb: any, site: Site, id: SignInId, origin: string): Promise<{ ok: boolean }> {
  if (!secret()) return { ok: false };
  const c = await customerFor(sb, site.id, id);
  // A username's code goes to the email on that account, which the page is never told.
  if (c) await sendCode(sb, site, c, "sign_in", origin);
  // Nobody here with this email yet: the same code box opens a new account instead. A username alone cannot open one.
  else if (id.kind === "email" && maySignUp(site)) await (await import("./bank-signup.server")).startSignup(sb, site, id.email, origin);
  return { ok: true };
}

/** A right code signs the customer in: a fresh session of their own, returned once as the token for their cookie. */
export async function verifySignIn(sb: any, site: Site, id: SignInId, code: string): Promise<{ token: string; maxAge: number } | { signup: string } | null> {
  const c = await customerFor(sb, site.id, id);
  if (!c) {
    if (id.kind !== "email" || !maySignUp(site)) return null;
    const signup = await (await import("./bank-signup.server")).verifySignupCode(sb, site, id.email, code);
    return signup ? { signup } : null;
  }
  return (await redeemCode(sb, c.id, "sign_in", code)) ? openCustomerSession(sb, site, c.id) : null;
}

export type GoogleEntry = { token: string; maxAge: number } | { signup: string; first: string; last: string } | null;
/**
 * Signing in with Google: Google's fresh word for the email stands in for the emailed code, and nothing more.
 * An existing customer gets a session; a new address carries on into opening an account, where the bank still checks who they are.
 */
export async function googleSignIn(sb: any, site: Site, accessToken: string): Promise<GoogleEntry> {
  const { data, error } = await sb.auth.getUser(accessToken);
  const proof = error ? null : googleProof(data?.user, Date.now());
  if (!proof) return null;
  const c = await customerByEmail(sb, site.id, proof.email);
  if (c) return openCustomerSession(sb, site, c.id);
  if (!maySignUp(site)) return null;
  const signup = await (await import("./bank-signup.server")).confirmedSignup(sb, site, proof.email);
  return signup ? { signup, first: proof.first, last: proof.last } : null;
}

/** Sets or changes the signed-in customer's own username. */
export async function setUsername(sb: any, token: string, wanted: unknown): Promise<{ ok: true; username: string } | { ok: false; message: string }> {
  const g = await gate(sb, token, "account");
  if (!g || g.s.opened_by !== "customer") return { ok: false, message: "This page has expired. Open it again." };
  const username = usernameOf(wanted);
  if (!username) return { ok: false, message: "Use 3 to 20 letters, numbers or underscores, starting with a letter." };
  if (g.customer.username === username) return { ok: true, username };
  const { error } = await sb.from("rails_customers").update({ username }).eq("id", g.customer.id).eq("partner_id", g.s.partner_id);
  if (error) return { ok: false, message: String(error.code) === "23505" ? "That username is taken. Try another." : "Your username could not be saved. Try again." };
  return { ok: true, username };
}

/** A fresh session of the customer's own, returned once as the token for their cookie. */
export async function openCustomerSession(sb: any, site: Site, customerId: string): Promise<{ token: string; maxAge: number } | null> {
  // A customer Quarter has put on hold cannot sign in by any of the three ways. Unreadable means no.
  const { data: who, error: unread } = await sb.from("rails_customers").select("held_at").eq("id", customerId).eq("partner_id", site.id).maybeSingle();
  if (unread || !who || who.held_at) return null;
  const token = randomToken("qs_", 40);
  const { error } = await sb.from("rails_sessions").insert({
    partner_id: site.id, customer_id: customerId, token_hash: await sha256Hex(token), capabilities: customerCapabilities(site), opened_by: "customer",
    expires_at: new Date(Date.now() + CUSTOMER_SESSION_MINUTES * 60_000).toISOString(),
  });
  return error ? null : { token, maxAge: CUSTOMER_SESSION_MINUTES * 60 };
}

/** The signed-in customer's session for this site: only one they opened themselves, at this business. */
export async function customerSession(sb: any, token: string | null | undefined, site: Site) {
  if (!token) return null;
  const s = await liveSession(token, sb);
  return s && s.opened_by === "customer" && s.partner_id === site.id ? s : null;
}
export async function endSession(sb: any, token: string | null | undefined): Promise<void> {
  if (!token || !/^qs_[A-Za-z0-9]{40}$/.test(token)) return;
  await sb.from("rails_sessions").update({ expires_at: new Date().toISOString() }).eq("token_hash", await sha256Hex(token)).eq("opened_by", "customer");
}

export const has = (s: { capabilities?: unknown }, cap: string) => Array.isArray(s.capabilities) && s.capabilities.includes(cap);
export type Gate = { s: any; customer: any; partner: Sender };
/** Who is asking to pay: a live session allowed to move money, for an individual customer. */
export async function gate(sb: any, token: string, cap = "payments"): Promise<Gate | null> {
  return gateOf(sb, await liveSession(token, sb), cap);
}
/** The same check for a session already found (a built app's view-only pass names its session, not the session's secret). */
export async function gateOf(sb: any, s: any, cap = "payments"): Promise<Gate | null> {
  if (!s || !has(s, cap)) return null;
  const [{ data: customer }, { data: partner }] = await Promise.all([
    sb.from("rails_customers").select("*").eq("id", s.customer_id).eq("partner_id", s.partner_id).maybeSingle(),
    sb.from("rails_partners").select("id, name, sender_name, reply_to_email, email_from, email_key").eq("id", s.partner_id).maybeSingle(),
  ]);
  return customer && partner && hasLevels(customer) ? { s, customer, partner } : null;
}

/** `first_pin`: the customer has just opened their account here, so they may choose their PIN without another emailed code. */
export type PinState = { has_pin: boolean; locked_minutes: number; email_hint: string | null; first_pin: boolean };
async function justSignedUp(sb: any, customerId: string): Promise<boolean> {
  const { data } = await sb.from("rails_signups").select("id").eq("customer_id", customerId).gte("completed_at", new Date(Date.now() - FIRST_PIN_MINUTES * 60_000).toISOString()).limit(1);
  return Boolean(data?.length);
}
export async function pinState(sb: any, customer: { id: string; email?: string | null }): Promise<PinState> {
  const { data } = await sb.from("rails_customer_pins").select("locked_until").eq("customer_id", customer.id).maybeSingle();
  return { has_pin: Boolean(data), locked_minutes: pinLock(data, Date.now()).minutes, email_hint: emailHint(customer.email), first_pin: !data && (await justSignedUp(sb, customer.id)) };
}
/** A brand-new customer's first PIN: allowed without a code only minutes after they proved their email and their bank's code, and only when no PIN exists. */
export async function setFirstPin(sb: any, token: string, pin: string): Promise<{ ok: true } | { ok: false; message: string }> {
  return setFirstPinFor(sb, await gate(sb, token), pin);
}
/** The same for a session already found (a built app's pass names its session, not the session's secret). */
export async function setFirstPinFor(sb: any, g: Gate | null, pin: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = secret();
  if (!g || !key || g.s.opened_by !== "customer") return { ok: false, message: "This page has expired. Open it again." };
  const weak = pinProblem(pin);
  if (weak) return { ok: false, message: weak };
  if (!(await justSignedUp(sb, g.customer.id))) return { ok: false, message: "Ask for an emailed code to set your PIN." };
  const salt = randomToken("", 24);
  // Insert only: an existing PIN is never replaced on this path.
  const { error } = await sb.from("rails_customer_pins").insert({ customer_id: g.customer.id, salt, pin_hash: await pinHash(key, g.customer.id, salt, pin), failed_attempts: 0 });
  if (error) return { ok: false, message: "Ask for an emailed code to set your PIN." };
  await (await import("./customer-alert.server")).emailPinChanged(sb, g.partner.id, g.customer, true);
  return { ok: true };
}

const CODE_PROBLEM: Record<Exclude<CodeResult, "sent">, string> = {
  too_many: "You've asked for several codes in the last hour. Please wait a little and try again.",
  no_email: "There's no email address on your account to send a code to. Add one in the app first.",
  unavailable: "We couldn't send the code just now. Please try again in a moment.",
};
/** Emails the customer the code that lets them set or change their PIN. */
export async function sendPinCode(sb: any, token: string, origin: string): Promise<{ ok: true; email_hint: string | null } | { ok: false; message: string }> {
  return sendPinCodeFor(sb, await gate(sb, token), origin);
}
export async function sendPinCodeFor(sb: any, g: Gate | null, origin: string): Promise<{ ok: true; email_hint: string | null } | { ok: false; message: string }> {
  if (!g) return { ok: false, message: "This page has expired. Open it again." };
  const r = await sendCode(sb, g.partner, g.customer, "pin", origin);
  return r === "sent" ? { ok: true, email_hint: emailHint(g.customer.email) } : { ok: false, message: CODE_PROBLEM[r] };
}

/** Sets the PIN. Needs the emailed code, so having the page open is not enough to choose the PIN that moves money. */
export async function setPin(sb: any, token: string, code: string, pin: string): Promise<{ ok: true } | { ok: false; message: string }> {
  return setPinFor(sb, await gate(sb, token), code, pin);
}
export async function setPinFor(sb: any, g: Gate | null, code: string, pin: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = secret();
  if (!g || !key) return { ok: false, message: "This page has expired. Open it again." };
  const weak = pinProblem(pin);
  if (weak) return { ok: false, message: weak };
  if (!(await redeemCode(sb, g.customer.id, "pin", code))) return { ok: false, message: "That code isn't right or has expired. Ask for a new one." };
  const salt = randomToken("", 24);
  const { data: before } = await sb.from("rails_customer_pins").select("customer_id").eq("customer_id", g.customer.id).maybeSingle();
  const { error } = await sb.from("rails_customer_pins").upsert({ customer_id: g.customer.id, salt, pin_hash: await pinHash(key, g.customer.id, salt, pin), failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() }, { onConflict: "customer_id" });
  if (error) return { ok: false, message: "Your PIN could not be saved. Try again." };
  await (await import("./customer-alert.server")).emailPinChanged(sb, g.partner.id, g.customer, !before);
  return { ok: true };
}

export type PinCheck = { ok: true } | { ok: false; explained: Explained; needs_pin?: boolean };
const pinNo = (title: string, body: string, setPinAction = false): PinCheck => ({ ok: false, needs_pin: setPinAction, explained: { title, body, nothingMoved: true, actions: setPinAction ? [{ kind: "set_pin", label: "Set a new PIN" }] : [] } });
/** The PIN check in front of every payment: five wrong tries lock it for half an hour. */
export async function checkPin(sb: any, customerId: string, pin: string): Promise<PinCheck> {
  const key = secret();
  if (!key) return pinNo("Payments aren't available right now", "Nothing was sent. Please try again later.");
  const { data: row } = await sb.from("rails_customer_pins").select("pin_hash, salt, failed_attempts, locked_until").eq("customer_id", customerId).maybeSingle();
  if (!row) return pinNo("Set your PIN first", "You need a PIN to move money. Nothing was sent.", true);
  const lock = pinLock(row, Date.now());
  if (lock.locked) return pinNo("Your PIN is locked", `Too many wrong tries. Try again in ${lock.minutes} minute${lock.minutes === 1 ? "" : "s"}, or set a new PIN. Nothing was sent.`, true);
  if (safeEqual(String(row.pin_hash), await pinHash(key, customerId, String(row.salt), pin))) {
    if (Number(row.failed_attempts) > 0) await sb.from("rails_customer_pins").update({ failed_attempts: 0 }).eq("customer_id", customerId);
    return { ok: true };
  }
  const { data } = await sb.rpc("rails_pin_failed", { p_customer: customerId, p_max: PIN_MAX_ATTEMPTS, p_lock_minutes: PIN_LOCK_MINUTES });
  const after = Array.isArray(data) ? data[0] : data;
  if (pinLock(after, Date.now()).locked) return pinNo("Your PIN is locked", `That was the fifth wrong try. It opens again in ${PIN_LOCK_MINUTES} minutes, or you can set a new PIN. Nothing was sent.`, true);
  const left = Math.max(1, PIN_MAX_ATTEMPTS - Number(after?.failed_attempts ?? 1));
  return pinNo("That PIN isn't right", `Nothing was sent. You have ${left} more ${left === 1 ? "try" : "tries"}.`);
}

/** One call to the partner's own routes for this session's customer. */
export async function call(partnerId: string, baseUrl: string, method: "GET" | "POST" | "PATCH" | "PUT", path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const { handleRailsAsPartner } = await import("./router.server");
  const url = new URL(path, baseUrl);
  const res = await handleRailsAsPartner(partnerId, new Request(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) }), url.pathname);
  let data: any = null;
  try { data = await res.json(); } catch { /* an empty answer */ }
  return { status: res.status, data };
}

/** What this customer has moved: sent today (the day a daily limit counts over) and this month's totals, from the ledger. */
export async function moneyFacts(sb: any, customerId: string) {
  const now = Date.now(), day = lagosDayStart(now);
  const lagos = new Date(now + 3_600_000);
  const month = new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), 1) - 3_600_000).toISOString();
  const { data } = await sb.from("rails_transactions").select("kind, amount, status, created_at").eq("customer_id", customerId).eq("currency", "ngn").gte("created_at", month).in("kind", ["bank_transfer", "vas_airtime", "vas_data", "vas_cable_tv", "vas_utility"]).neq("status", "failed").order("created_at", { ascending: false }).limit(1000);
  let today = 0n, tSum = 0n, tCount = 0, bSum = 0n, bCount = 0;
  for (const r of data ?? []) {
    const a = toUnits(String(r.amount ?? "0"));
    if (r.kind === "bank_transfer") { tSum += a; tCount++; if (String(r.created_at) >= day) today += a; } else { bSum += a; bCount++; }
  }
  return { sentToday: fromUnits(today, 2), month: { transfers: { count: tCount, total: fromUnits(tSum, 2) }, bills: { count: bCount, total: fromUnits(bSum, 2) } } };
}

export async function refusalContext(sb: any, g: Gate, extra: { amount?: string; fee?: string; balance?: string | null }) {
  const [state, rules, facts] = await Promise.all([levelState(sb, g.customer.id, g.customer), levelRules(sb), moneyFacts(sb, g.customer.id)]);
  const mine = state ? publicLevel(state.customer, state.evidence, rules, await shownWalletTier(sb)) : null;
  return { ...extra, level: mine, ladder: publicLadder(rules), sentToday: facts.sentToday, canUpgrade: has(g.s, "identity") && mine?.next?.via === "hosted_session" };
}
export const EXPIRED: Explained = { title: "This page has expired", body: "Open it again to carry on. Nothing was sent.", nothingMoved: true, actions: [] };

export async function listBanks(sb: any, token: string, baseUrl: string): Promise<{ code: string; name: string }[]> {
  return banksFor(await gate(sb, token), baseUrl);
}
export async function banksFor(g: Gate | null, baseUrl: string): Promise<{ code: string; name: string }[]> {
  if (!g) return [];
  const r = await call(g.partner.id, baseUrl, "GET", "/banks");
  const seen = new Set<string>();
  const list: { code: string; name: string }[] = [];
  for (const b of r.status === 200 && Array.isArray(r.data?.data) ? r.data.data : []) {
    const code = String(b?.code ?? ""), name = String(b?.name ?? "").trim();
    if (!code || !name || seen.has(code)) continue;
    seen.add(code); list.push({ code, name });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

export type TransferPreview = { ok: true; account_name: string; session_id: string; fee: string; total: string } | { ok: false; explained: Explained };
/** Before the PIN: who the money would go to, what it costs, and whether there is enough. Nothing moves. */
export async function previewTransfer(sb: any, token: string, input: unknown, baseUrl: string): Promise<TransferPreview> {
  return previewTransferFor(sb, await gate(sb, token), input, baseUrl);
}
export async function previewTransferFor(sb: any, g: Gate | null, input: unknown, baseUrl: string): Promise<TransferPreview> {
  if (!g) return { ok: false, explained: EXPIRED };
  const b = TransferPreviewInput.safeParse(input);
  if (!b.success) return { ok: false, explained: { title: "Check the details", body: b.error.issues[0]?.message ?? "Enter the bank, a 10-digit account number and an amount.", nothingMoved: true, actions: [] } };
  if (!g.customer.safehaven_account_number) return { ok: false, explained: explainRefusal(409, { error: "customer_has_no_bank_account" }, await refusalContext(sb, g, {})) };
  const [found, fees, bal] = await Promise.all([
    call(g.partner.id, baseUrl, "POST", "/transfers/resolve", { bank_code: b.data.bank_code, account_number: b.data.account_number }),
    call(g.partner.id, baseUrl, "GET", "/fees"),
    g.customer.safehaven_account_id ? safeHaven("GET", `/accounts/${encodeURIComponent(g.customer.safehaven_account_id)}`) : Promise.resolve(null),
  ]);
  if (found.status !== 200 || !found.data?.account_name || !found.data?.session_id) {
    if (found.status === 403) return { ok: false, explained: explainRefusal(403, found.data, await refusalContext(sb, g, {})) };
    return { ok: false, explained: { title: "We couldn't find that account", body: "Check the bank and the account number. Nothing was sent.", nothingMoved: true, actions: [] } };
  }
  const rule = (fees.status === 200 ? fees.data?.schedule?.bank_transfer : null) as FeeRule | null;
  const fee = rule ? computeFee(b.data.amount, rule) : 0n;
  const total = toUnits(b.data.amount) + fee;
  const balance = bal && bal.ok && bal.data?.data ? String(publicBalance(bal.data.data, g.customer.savings_locked).available_balance) : null;
  if (balance !== null && /^\d+(\.\d+)?$/.test(balance) && toUnits(balance) < total) {
    return { ok: false, explained: explainRefusal(402, { error: "insufficient_funds" }, await refusalContext(sb, g, { amount: b.data.amount, fee: fromUnits(fee, 2), balance })) };
  }
  return { ok: true, account_name: String(found.data.account_name), session_id: String(found.data.session_id), fee: fromUnits(fee, 2), total: fromUnits(total, 2) };
}

export type PaymentResult = { ok: true; status: string; amount: string; token?: string } | { ok: false; explained: Explained; needs_pin?: boolean };
/** A recorded payment: successful or still on its way counts as done; one the bank failed is a refusal. */
export function done(r: { status: number; data: any }): PaymentResult | null {
  if (![200, 201, 202].includes(r.status) || !r.data?.transaction) return null;
  const status = String(r.data.transaction.status ?? "pending");
  if (status === "failed" && r.data.transaction.details?.reversed === true) return { ok: false, explained: { title: "The bank returned this payment", body: "The transfer was reversed. Check your balance before trying again.", nothingMoved: false, actions: [] } };
  if (status === "failed") return { ok: false, explained: { title: "This payment didn't go through", body: "The bank refused it and nothing was sent. You can try again.", nothingMoved: true, actions: [] } };
  const token = r.data.transaction.details?.token;
  return { ok: true, status, amount: String(r.data.transaction.amount ?? ""), ...(typeof token === "string" && token.trim() ? { token: token.trim().slice(0, 80) } : {}) };
}

/** Sends money to a bank account for the session's customer, after the PIN. */
export async function sendMoney(sb: any, token: string, input: unknown, baseUrl: string): Promise<PaymentResult> {
  return sendMoneyFor(sb, await gate(sb, token), input, baseUrl);
}
export async function sendMoneyFor(sb: any, g: Gate | null, input: unknown, baseUrl: string): Promise<PaymentResult> {
  if (!g) return { ok: false, explained: EXPIRED };
  const b = TransferInput.safeParse(input);
  if (!b.success) return { ok: false, explained: { title: "Check the details", body: b.error.issues[0]?.message ?? "Something is missing.", nothingMoved: true, actions: [] } };
  const pin = await checkPin(sb, g.customer.id, b.data.pin);
  if (!pin.ok) return pin;
  const r = await call(g.partner.id, baseUrl, "POST", "/transfers/bank", {
    customer_id: g.customer.id, session_id: b.data.session_id, bank_code: b.data.bank_code, account_number: b.data.account_number, amount: b.data.amount,
    narration: b.data.narration || "Transfer", idempotency_key: paymentKey(g.s.id, b.data.key),
  });
  const res = done(r);
  if (res?.ok && b.data.account_name && b.data.bank_name) {
    // Quietly keep the recipient so the customer can send again in one tap; a miss never touches the transfer.
    try {
      await sb.from("rails_beneficiaries").upsert({
        partner_id: g.partner.id, customer_id: g.customer.id,
        bank_code: b.data.bank_code, bank_name: b.data.bank_name,
        account_number: b.data.account_number, account_name: b.data.account_name,
        last_sent_at: new Date().toISOString(),
      }, { onConflict: "partner_id,customer_id,bank_code,account_number" });
    } catch { /* saving a recipient is a courtesy */ }
  }
  return res ?? { ok: false, explained: explainRefusal(r.status, r.data, await refusalContext(sb, g, { amount: b.data.amount })) };
}

/** The phone networks airtime can be bought for. */
export async function airtimeNetworks(sb: any, token: string, baseUrl: string): Promise<{ id: string; name: string }[]> {
  const g = await gate(sb, token);
  if (!g) return [];
  const services = await call(g.partner.id, baseUrl, "GET", "/vas/services");
  const airtime = services.status === 200 ? (services.data?.data ?? []).find((s: any) => s?.type === "airtime") : null;
  if (!airtime?.id) return [];
  const cats = await call(g.partner.id, baseUrl, "GET", `/vas/services/${encodeURIComponent(String(airtime.id))}/categories`);
  return cats.status === 200 && Array.isArray(cats.data?.data) ? cats.data.data.filter((c: any) => c?.id && c?.name).map((c: any) => ({ id: String(c.id), name: String(c.name) })) : [];
}

/** Buys airtime for the session's customer, after the PIN. */
export async function buyAirtime(sb: any, token: string, input: unknown, baseUrl: string): Promise<PaymentResult> {
  const g = await gate(sb, token);
  if (!g) return { ok: false, explained: EXPIRED };
  const b = AirtimeInput.safeParse(input);
  if (!b.success) return { ok: false, explained: { title: "Check the details", body: b.error.issues[0]?.message ?? "Something is missing.", nothingMoved: true, actions: [] } };
  const pin = await checkPin(sb, g.customer.id, b.data.pin);
  if (!pin.ok) return pin;
  const r = await call(g.partner.id, baseUrl, "POST", "/vas/airtime", { customer_id: g.customer.id, service_category_id: b.data.category_id, amount: b.data.amount, phone_number: b.data.phone, idempotency_key: paymentKey(g.s.id, b.data.key) });
  return done(r) ?? { ok: false, explained: explainRefusal(r.status, r.data, await refusalContext(sb, g, { amount: b.data.amount })) };
}
