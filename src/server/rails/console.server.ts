/**
 * The partner dashboard's server side. Who may see which partner is decided here (`consoleAccess`); partner data
 * is then read through the partner's own routes (`asPartner` → `handleRailsAsPartner`), so the dashboard and the
 * API share one copy of every rule. Only page settings, keys, the payout account and the owner link are written here.
 */
import { cleanDesign } from "@/lib/quarter-app-design";
import { cleanParts, maySwitchPath, planFromBrief, plansItself, programParts, shows, type Part } from "@/lib/quarter-plan";
import { AddBusinessInput, ApproveInput, BankAddressInput, BankSettingsInput, bankPatch, ConsoleSettingsInput, MAX_ACTIVE_KEYS, safeWebhookUrl, SignUpInput, StudioInput, claimableEmail, consoleRouteAllowed, inviteEmail, OwnerBvn, OwnerBvnCode, payoutNameMatches, personNameMatches, pickPartner, siteHostStep, publicConsolePartner, publicKey, publicLookup, settingsPatch, verifiedOwnerName, type ConsoleAccess } from "./console";
import { DEFAULT_RATE_PER_MINUTE, KeyLimitsInput, defaultScope, keyPatch } from "@/lib/quarter-keys";
import { domainPlan, siteHost, siteSlug, slugFromName } from "./bank";
import { launchFeeWords, launchPaid } from "./launch";
import { SettlementInput, publicSettlement } from "./partner-wallet";
import { partnerFeeCapBps, partnerFeeCapUsdt } from "./economics";
import { partnerInsights } from "./insights";
import type { ConsoleRole } from "@/lib/quarter-team";

const PARTNER = "id, name, status, revenue_share_pct, webhook_url, level_enforcement, support_agent_id, brand_color, logo_url, embed_origins, owner_user_id, site_slug, site_host, site_host_status, web_host, web_host_status, exchange_fee_bps, exchange_fee_usdt, assistant_enabled, signup_enabled, customer_alerts_enabled, auto_convert, sender_name, reply_to_email, owner_email, markups, owner_verified_name, email_from, email_key, marketing_opt_in, brief, parts, go_live_requested_at, launch_paid_at, custard_workspace_id, custard_link_state, card_funding, start_path, custard_mode, developer_access, thrift, savings, akawo, product_type, app_design, launch_scope, custom_app_paid_at";
export type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });

/**
 * The partners a signed-in person may open: the ones they own, the ones whose owner added them to the team, or
 * all of them for the platform owner. Each carries what the person is there (`role`); a team member is never an owner.
 */
export async function consoleAccess(sb: any, userId: string): Promise<ConsoleAccess> {
  const { data: isAdmin, error: roleError } = await sb.rpc("has_role", { _user_id: userId, _role: "admin" });
  if (roleError) throw new Error("We could not check your business access. Try again.");
  let q = sb.from("rails_partners").select("id, name, status").order("created_at", { ascending: true }).limit(500);
  if (!isAdmin) q = q.eq("owner_user_id", userId);
  const { data, error: accessError } = await q;
  if (accessError) throw new Error("We could not load your businesses. Try again.");
  const partners: ConsoleAccess["partners"] = (data ?? []).map((p: any) => ({ id: String(p.id), name: String(p.name), status: String(p.status), role: isAdmin ? ("admin" as const) : ("owner" as const) }));
  if (!isAdmin) {
    const { memberships } = await import("./team.server");
    const staff = (await memberships(sb, userId)).filter((m) => !partners.some((p) => p.id === m.partner_id));
    if (staff.length) {
      const { data: theirs, error: staffError } = await sb.from("rails_partners").select("id, name, status").in("id", staff.map((m) => m.partner_id)).order("created_at", { ascending: true });
      if (staffError) throw new Error("We could not load your team businesses. Try again.");
      for (const p of theirs ?? []) {
        const role = staff.find((m) => m.partner_id === String(p.id))?.role;
        if (role) partners.push({ id: String(p.id), name: String(p.name), status: String(p.status), role });
      }
    }
  }
  return { admin: Boolean(isAdmin), partners };
}

/** The partner this person is working in and what they are there, or null when they may not open it. */
export async function consolePartner(sb: any, userId: string, wanted: string | null | undefined) {
  const access = await consoleAccess(sb, userId);
  // The platform owner may open any business, including ones beyond the list the switcher carries.
  const id = access.admin && wanted && /^[0-9a-f-]{36}$/i.test(wanted) ? wanted : pickPartner(access, wanted);
  if (!id) return { access, partner: null, role: null };
  const role: ConsoleRole | null = access.admin ? "admin" : access.partners.find((p) => p.id === id)?.role ?? null;
  if (!role) return { access, partner: null, role: null };
  const { data, error } = await sb.from("rails_partners").select(PARTNER).eq("id", id).maybeSingle();
  if (error || !data) throw new Error("We could not open your business. Try again.");
  return { access, partner: data ? publicConsolePartner(await placed(sb, data)) : null, role: data ? role : null };
}

/** One call to the partner's own routes on the signed-in owner's behalf. Only the routes the dashboard needs. */
export async function asPartner(partnerId: string, method: "GET" | "POST" | "PUT" | "PATCH", path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const seg = path.split("?")[0]!.split("/").filter(Boolean);
  if (!consoleRouteAllowed(method, seg)) return { status: 404, data: { error: "not_found" } };
  const { handleRailsAsPartner } = await import("./router.server");
  const { getRequest } = await import("@tanstack/react-start/server");
  // The real request's address is kept so links made here (hosted session pages) point at this same site.
  const url = new URL(path.startsWith("/") ? path : `/${path}`, getRequest().url);
  const req = new Request(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const res = await handleRailsAsPartner(partnerId, req, url.pathname);
  let data: any = null;
  try { data = await res.json(); } catch { /* an empty answer */ }
  return { status: res.status, data };
}

/** The app's own design, chosen by its owner: only a whole design from the lists is kept; none puts the standard look back. */
export async function saveDesign(sb: any, partnerId: string, input: unknown) {
  const design = input === null ? null : cleanDesign(input);
  if (input !== null && !design) return fail("invalid_design", "That look could not be saved. Choose again.");
  const { error } = await sb.from("rails_partners").update({ app_design: design, updated_at: new Date().toISOString() }).eq("id", partnerId);
  if (error) return fail("unavailable", "The look could not be saved. Try again in a moment.");
  return { ok: true as const, design };
}

export async function saveSettings(sb: any, partnerId: string, input: unknown) {
  const parsed = ConsoleSettingsInput.safeParse(input);
  if (!parsed.success) return fail("invalid_settings", parsed.error.issues[0]?.message ?? "Check the values and try again.");
  const patch = settingsPatch(parsed.data);
  const { data: cur } = await sb.from("rails_partners").select("webhook_secret").eq("id", partnerId).maybeSingle();
  // The first time an alert address is saved, its signing secret is made and shown once.
  let secret: string | null = null;
  if (patch.webhook_url && !cur?.webhook_secret) {
    const { randomToken } = await import("./providers.server");
    secret = randomToken("whsec_", 32);
  }
  const { data, error } = await sb.from("rails_partners").update({ ...patch, ...(secret ? { webhook_secret: secret } : {}), updated_at: new Date().toISOString() }).eq("id", partnerId).select(PARTNER).maybeSingle();
  if (error || !data) return fail("not_saved", "The settings could not be saved. Try again.");
  return { ok: true as const, partner: publicConsolePartner(data), webhook_secret: secret };
}

/**
 * Saves a business's logo in Quarter's own image storage, or takes it off with `null`. The file is named by its
 * contents, so a new logo gets a new address and browsers never show the old one.
 */
export async function saveLogo(sb: any, partnerId: string, bytes: Uint8Array | null) {
  let url: string | null = null;
  const { data: before } = await sb.from("rails_partners").select("logo_url").eq("id", partnerId).maybeSingle();
  if (bytes) {
    const { LOGO_TYPES, brandLogo, logoKind } = await import("./hosted");
    const kind = logoKind(bytes);
    if (!kind) return fail("bad_logo", "Use a PNG, WebP or JPEG picture of 1 MB or less.");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
    const path = `quarter/${partnerId}/logo-${Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("")}.${kind}`;
    const up = await sb.storage.from("petal-images").upload(path, bytes, { contentType: LOGO_TYPES[kind], cacheControl: "31536000", upsert: true });
    if (up.error) return fail("not_saved", "The logo could not be saved. Try again.");
    url = brandLogo(sb.storage.from("petal-images").getPublicUrl(path).data.publicUrl);
    if (!url) return fail("not_saved", "The logo could not be saved. Try again.");
  }
  const { data, error } = await sb.from("rails_partners").update({ logo_url: url, updated_at: new Date().toISOString() }).eq("id", partnerId).select(PARTNER).maybeSingle();
  if (error || !data) return fail("not_saved", "The logo could not be saved. Try again.");
  // The logo it replaces is taken out of storage, so a removed logo is no longer reachable at its old address.
  const { brandLogo: saved } = await import("./hosted");
  const old = saved(before?.logo_url);
  if (old && old !== url) { try { await sb.storage.from("petal-images").remove([old.slice(old.indexOf("/petal-images/") + "/petal-images/".length)]); } catch { /* the new logo is saved either way */ } }
  return { ok: true as const, partner: publicConsolePartner(data) };
}

type Addressed = { id: string; status: string; site_host: string | null; web_host?: string | null; launch_paid_at?: string | null };
type HostPatch = { site_host?: string | null; site_host_status?: string | null; web_host?: string | null; web_host_status?: string | null };
/**
 * What a typed domain name changes: nothing when it is one already saved, everything cleared when it is removed,
 * and otherwise the address or pair of addresses `domainPlan` gives it (a built website on the name typed and
 * the signed-in app on "app." in front; an app alone for a business with no built website), each registered for
 * a certificate and "waiting". An own domain name needs an approved business that has paid for it.
 */
async function registerHost(sb: any, partner: Addressed, typed: string | null, admin = false): Promise<{ ok: true; patch: HostPatch } | Fail> {
  if (!typed) return { ok: true as const, patch: partner.site_host || partner.web_host ? { site_host: null, site_host_status: null, web_host: null, web_host_status: null } : {} };
  if (typed === partner.site_host || typed === partner.web_host) return { ok: true as const, patch: {} };
  if (partner.status !== "active") return fail("approval_required", "Your own domain name opens once Quarter approves this business. Your link works now.");
  // Putting the bank on its own address is the paid step: the fee is one per business, ever, and the domain's own price is paid separately where the domain is bought.
  if (!admin && !launchPaid(partner)) return fail("launch_fee_due", `Your own domain name costs ${launchFeeWords()}. Pay it here first, then add your domain name.`);
  const { data: product, error } = await sb.from("quarter_products").select("id").eq("partner_id", partner.id).maybeSingle();
  if (error) return fail("not_saved", "That could not be saved. Try again.");
  const plan = domainPlan(typed, Boolean(product));
  if (!plan) return fail("invalid_settings", 'Enter a domain name you own, such as "yourbusiness.com".');
  const fresh = [plan.app, plan.web].filter((h): h is string => Boolean(h) && h !== partner.site_host && h !== partner.web_host);
  const { data: taken, error: unread } = await sb.from("project_domains").select("id").in("hostname", fresh).limit(1);
  if (unread) return fail("not_saved", "That could not be saved. Try again.");
  if (taken?.length) return fail("address_taken", "That domain name is already connected to something else.");
  try {
    const { ensureCustomHostname } = await import("@/server/cloudflare-saas.server");
    for (const host of fresh) await ensureCustomHostname(host);
  } catch { return fail("address_not_registered", "We couldn't register that domain name just now. Nothing was saved; try again in a moment."); }
  return {
    ok: true as const,
    patch: {
      site_host: plan.app, ...(plan.app === partner.site_host ? {} : { site_host_status: "waiting" }),
      web_host: plan.web, ...(plan.web === (partner.web_host ?? null) ? {} : { web_host_status: plan.web ? "waiting" : null }),
    },
  };
}

/** Saves only a bank's short name or its own address, with the same checks; nothing else about the bank is touched. */
export async function saveAddress(sb: any, partner: Addressed, input: unknown, admin = false) {
  const parsed = BankAddressInput.safeParse(input);
  if (!parsed.success) return fail("invalid_settings", parsed.error.issues[0]?.message ?? "Check the value and try again.");
  let patch: HostPatch & { site_slug?: string | null } = {};
  if (parsed.data.site_slug !== undefined) patch.site_slug = parsed.data.site_slug === null ? null : siteSlug(parsed.data.site_slug);
  if (parsed.data.site_host !== undefined) {
    const reg = await registerHost(sb, partner, parsed.data.site_host === null ? null : siteHost(parsed.data.site_host), admin);
    if (!reg.ok) return reg;
    patch = { ...patch, ...reg.patch };
  }
  const { data, error } = await sb.from("rails_partners").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", partner.id).select(PARTNER).maybeSingle();
  if (error) return fail(String(error.code) === "23505" ? "taken" : "not_saved", String(error.code) === "23505" ? "That name or address is already used by another business. Choose another." : "That could not be saved. Try again.");
  if (!data) return fail("not_saved", "That could not be saved. Try again.");
  await tellAddresses(sb, partner, patch);
  return { ok: true as const, partner: publicConsolePartner(data) };
}

/** Custard AI hears each of a business's own addresses that changed: its app's and its website's. */
async function tellAddresses(sb: any, partner: Addressed, patch: HostPatch) {
  if (patch.site_host !== undefined) await tellCustard(sb, partner.id, partner.site_host, patch.site_host);
  if (patch.web_host !== undefined) await tellCustard(sb, partner.id, partner.web_host ?? null, patch.web_host);
}

/** Custard AI hears a bank's new own address, so the customer helper may appear there. Never stops a save. */
async function tellCustard(sb: any, partnerId: string, before: string | null, after: string | null) {
  if (before === after) return;
  try {
    const { syncBankAddress } = await import("./custard-api.server");
    await syncBankAddress(sb, partnerId, before, after);
  } catch { console.error("custard address not synced"); }
}

/**
 * Saves a business's bank settings. Its exchange fee may not pass the platform's cap; a short name or address
 * already used by another business is refused; its own web address needs an approved business and is registered
 * for a certificate here.
 */
export async function saveBank(sb: any, partner: Addressed, input: unknown, admin = false) {
  const parsed = BankSettingsInput.safeParse(input);
  if (!parsed.success) return fail("invalid_settings", parsed.error.issues[0]?.message ?? "Check the values and try again.");
  // The address is saved as `registerHost` reads it, never as it was typed.
  const { site_host: typed, ...patch } = bankPatch(parsed.data);
  const { platformSchedule } = await import("./pricing.server");
  const schedule = await platformSchedule(sb), cap = partnerFeeCapBps(schedule), capUsdt = partnerFeeCapUsdt(schedule);
  if (patch.exchange_fee_bps > cap) return fail("fee_too_high", `Your exchange fee can be up to ${cap / 100}%.`);
  if (Number(patch.exchange_fee_usdt) > Number(capUsdt)) return fail("fee_too_high", `Your fixed exchange fee can be up to ${Number(capUsdt)} USDT.`);
  const reg = await registerHost(sb, partner, typed, admin);
  if (!reg.ok) return reg;
  const { data, error } = await sb.from("rails_partners").update({ ...patch, ...reg.patch, updated_at: new Date().toISOString() }).eq("id", partner.id).select(PARTNER).maybeSingle();
  if (error) return fail(String(error.code) === "23505" ? "taken" : "not_saved", String(error.code) === "23505" ? "That name or address is already used by another business. Choose another." : "The settings could not be saved. Try again.");
  if (!data) return fail("not_saved", "The settings could not be saved. Try again.");
  await tellAddresses(sb, partner, reg.patch);
  return { ok: true as const, partner: publicConsolePartner(data), point_to: process.env["CLOUDFLARE_FALLBACK_ORIGIN"] ?? null };
}

/** What this business should know this week, from its own numbers. */
export async function insightsFor(sb: any, partner: { id: string; status: string; parts: Part[] | null; exchange_fee_pct: number; exchange_fee_usdt?: number; site_slug: string | null; site_host: string | null }, wallet: any) {
  try {
    const count = (level: number) => sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", partner.id).eq("kyc_level", level).neq("account_type", "business").then((r: any) => r.count ?? 0);
    const { platformSchedule } = await import("./pricing.server");
    const [l0, l1, l2, l3, weeks, pending, schedule] = await Promise.all([
      count(0), count(1), count(2), count(3), sb.rpc("rails_partner_weeks", { p_partner: partner.id }),
      sb.from("rails_verifications").select("id", { count: "exact", head: true }).eq("partner_id", partner.id).eq("status", "pending"), platformSchedule(sb),
    ]);
    const rows = (Array.isArray(weeks.data) ? weeks.data : []).map((r: any) => ({ week: Number(r.week), kind: String(r.kind), currency: String(r.currency), partner_share: String(r.partner_share ?? "0"), count: Number(r.tx_count ?? 0) }));
    const ngn = (Array.isArray(wallet?.cash) ? wallet.cash : []).find((c: any) => c?.currency === "ngn");
    return partnerInsights({
      live: partner.status === "active", crypto: shows(partner.parts, "crypto"),
      levels: { 0: l0, 1: l1, 2: l2, 3: l3 }, week: rows.filter((r: any) => r.week === 0), lastWeek: rows.filter((r: any) => r.week === 1), pendingChecks: pending.count ?? 0,
      exchangeFeeBps: Math.round(partner.exchange_fee_pct * 100) || ((partner.exchange_fee_usdt ?? 0) > 0 ? 1 : 0), exchangeFeeCapBps: partnerFeeCapBps(schedule), hasSite: Boolean(partner.site_slug || partner.site_host),
      hasPayoutAccount: Boolean(wallet?.settlement_account), availableNgn: /^\d+(\.\d+)?$/.test(String(ngn?.available ?? "")) ? String(ngn.available) : "0",
    });
  } catch { return []; }
}

/** A business with no saved path gets one worked out and saved the first time its dashboard opens, so every later read agrees. */
async function placed(sb: any, p: any): Promise<any> {
  if (typeof p?.start_path === "string" && p.start_path) return p;
  try { return { ...p, start_path: await (await import("./venture.server")).ensurePartnerPath(sb, p) }; } catch { return p; }
}
const KEY = "id, key_prefix, mode, revoked_at, last_used_at, created_at, scope, allowed_ips, rate_per_minute, daily_limit_ngn";

export async function listKeys(sb: any, partnerId: string) {
  const { data } = await sb.from("rails_partner_keys").select(KEY).eq("partner_id", partnerId).order("created_at", { ascending: false }).limit(100);
  return (data ?? []).map(publicKey);
}

/** Who is asking for a key: only a business with developer access may have one, and its path sets what a new key starts as. */
type KeyMaker = { path: string; developer_access: boolean };

export async function createKey(sb: any, partnerId: string, mode: "test" | "live", maker: KeyMaker, input: unknown = {}) {
  if (!maker.developer_access) return fail("developer_access_off", "Turn on developer access first.");
  const parsed = KeyLimitsInput.safeParse(input);
  if (!parsed.success) return fail("invalid_key", parsed.error.issues[0]?.message ?? "Check the values and try again.");
  const patch = keyPatch(parsed.data);
  if (!patch) return fail("invalid_address", "One of those is not an internet address. Use one like 203.0.113.7.");
  const scope = parsed.data.scope ?? defaultScope(maker.path);
  const { count } = await sb.from("rails_partner_keys").select("id", { count: "exact", head: true }).eq("partner_id", partnerId).is("revoked_at", null);
  if ((count ?? 0) >= MAX_ACTIVE_KEYS) return fail("too_many_keys", `A business can have ${MAX_ACTIVE_KEYS} working keys. Switch one off first.`);
  if (mode === "live") {
    const { data: p } = await sb.from("rails_partners").select("status").eq("id", partnerId).maybeSingle();
    if (p?.status !== "active") return fail("approval_required", "Live keys open once Quarter approves this business.");
  }
  const { issueKey } = await import("./router.server");
  let api_key: string;
  try {
    api_key = await issueKey(partnerId, mode, {
      scope, allowed_ips: (patch["allowed_ips"] as string[] | undefined) ?? [],
      rate_per_minute: parsed.data.rate_per_minute === undefined ? DEFAULT_RATE_PER_MINUTE : parsed.data.rate_per_minute,
      // A key that cannot send has nothing to limit.
      daily_limit_ngn: scope === "full" ? parsed.data.daily_limit_ngn ?? null : null,
    });
  } catch { return fail("not_created", "The key could not be created. Try again."); }
  // The owner is told about every new key, so one they did not make is noticed.
  const { data: made } = await sb.from("rails_partner_keys").select("id, key_prefix, mode").eq("partner_id", partnerId).eq("key_prefix", api_key.slice(0, 12)).order("created_at", { ascending: false }).limit(1);
  await (await import("./owner-notice.server")).emailKeyChange(sb, partnerId, "created", made?.[0] ?? null);
  return { ok: true as const, api_key };
}

/** Changes what a working key may do, from where, and its ceilings. Only the parts named are changed. */
export async function updateKey(sb: any, partnerId: string, keyId: string, input: unknown) {
  const parsed = KeyLimitsInput.safeParse(input);
  if (!parsed.success) return fail("invalid_key", parsed.error.issues[0]?.message ?? "Check the values and try again.");
  const patch = keyPatch(parsed.data);
  if (!patch) return fail("invalid_address", "One of those is not an internet address. Use one like 203.0.113.7.");
  if (patch["scope"] === "read") patch["daily_limit_ngn"] = null;
  if (Object.keys(patch).length === 0) return fail("nothing_to_save", "Nothing was changed.");
  const { data, error } = await sb.from("rails_partner_keys").update(patch).eq("partner_id", partnerId).eq("id", keyId).is("revoked_at", null).select(KEY).maybeSingle();
  if (error) return fail("not_saved", "That could not be saved. Try again.");
  return data ? { ok: true as const, key: publicKey(data) } : fail("not_found", "That key is off or does not belong to this business.");
}

/**
 * Developer access for a business. Turning it off also switches off every working key in the same step, so
 * "off" always means nothing outside Quarter can act for this business.
 */
export async function setDeveloperAccess(sb: any, partnerId: string, on: boolean) {
  const { data, error } = await sb.from("rails_partners").update({ developer_access: on, updated_at: new Date().toISOString() }).eq("id", partnerId).select(PARTNER).maybeSingle();
  if (error || !data) return fail("not_saved", "That could not be saved. Try again.");
  let switched_off = 0;
  if (!on) {
    const { data: off, error: offError } = await sb.from("rails_partner_keys").update({ revoked_at: new Date().toISOString() }).eq("partner_id", partnerId).is("revoked_at", null).select("id");
    if (offError) return fail("keys_not_off", "Developer access is off, but the keys could not be switched off. Switch each one off below.");
    switched_off = off?.length ?? 0;
  }
  return { ok: true as const, partner: publicConsolePartner(data), switched_off };
}

export async function revokeKey(sb: any, partnerId: string, keyId: string) {
  const { data } = await sb.from("rails_partner_keys").update({ revoked_at: new Date().toISOString() }).eq("partner_id", partnerId).eq("id", keyId).is("revoked_at", null).select("id, key_prefix, mode").maybeSingle();
  if (data) await (await import("./owner-notice.server")).emailKeyChange(sb, partnerId, "off", data);
  return data ? { ok: true as const } : fail("not_found", "That key is already off or does not belong to this business.");
}

/**
 * Looks an account up at the bank and, when `save` is set, registers it as the payout account. An owner may only
 * register an account whose bank name carries the business name or their own name as their BVN check confirmed
 * it; the platform owner may register any.
 */
export async function payoutAccount(sb: any, partner: { id: string; name: string; owner_name?: string | null }, admin: boolean, input: unknown, save: boolean) {
  const parsed = SettlementInput.safeParse(input);
  if (!parsed.success) return fail("invalid_account", "Enter the bank and a 10-digit account number.");
  const { resolveBankAccount } = await import("./router.server");
  const found = await resolveBankAccount(parsed.data.bank_code, parsed.data.account_number);
  if (!found?.name) return fail("account_not_found", "The bank could not confirm this account. Check the bank and number.");
  const matches = payoutNameMatches(partner.name, found.name) || personNameMatches(partner.owner_name, found.name);
  const lookup = publicLookup(parsed.data.bank_code, parsed.data.account_number, found.name, matches);
  if (!save) return { ok: true as const, lookup, saved: null };
  if (!matches && !admin) return fail("name_mismatch", `This account is in the name "${found.name}", which does not match ${partner.name}${partner.owner_name ? ` or ${partner.owner_name}` : ""}. Ask Quarter to register it for you.`);
  const { data, error } = await sb.from("rails_partners").update({ settlement_bank_code: parsed.data.bank_code, settlement_account_number: parsed.data.account_number, settlement_account_name: found.name, settlement_bank_name: null, updated_at: new Date().toISOString() }).eq("id", partner.id).select("settlement_bank_code, settlement_bank_name, settlement_account_number, settlement_account_name").maybeSingle();
  if (error || !data) return fail("not_saved", "The account could not be saved. Try again.");
  return { ok: true as const, lookup, saved: publicSettlement(data) };
}

/**
 * Asks whether a business's own addresses are serving yet (its app's and, when it has one, its website's) and
 * marks each live the first time it is. The owner is told once, when all of them are. Nothing is changed while
 * one is still waiting.
 */
export async function siteHostCheck(sb: any, partner: { id: string; site_host: string | null; site_host_status?: string | null; web_host?: string | null; web_host_status?: string | null }) {
  if (!partner.site_host) return { ok: true as const, step: null, web_step: null };
  const web = partner.web_host ?? null;
  let step: "record" | "certificate" | "live", webStep: "record" | "certificate" | "live" | null;
  try {
    const { findCustomHostnameByName } = await import("@/server/cloudflare-saas.server");
    const ask = async (host: string, status: string | null | undefined) => (status === "active" ? ("live" as const) : siteHostStep(await findCustomHostnameByName(host)));
    [step, webStep] = await Promise.all([ask(partner.site_host, partner.site_host_status), web ? ask(web, partner.web_host_status) : null]);
  } catch { return fail("unavailable", "We couldn't check your domain name just now. Try again in a moment."); }
  const patch = { ...(step === "live" && partner.site_host_status !== "active" ? { site_host_status: "active" } : {}), ...(webStep === "live" && partner.web_host_status !== "active" ? { web_host_status: "active" } : {}) };
  if (Object.keys(patch).length) {
    // Only the addresses that are still saved are marked, and announced once.
    const q = sb.from("rails_partners").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", partner.id).eq("site_host", partner.site_host);
    const { data: marked } = await (web ? q.eq("web_host", web) : q.is("web_host", null)).select("id").maybeSingle();
    if (marked && step === "live" && (webStep === null || webStep === "live")) await (await import("./owner-notice.server")).emailAddressLive(sb, partner.id, web ?? partner.site_host);
  }
  return { ok: true as const, step, web_step: webStep };
}

/** Step one of the owner's BVN check: the bank texts a code to the phone the BVN is registered to. Nothing is kept but the reference. */
export async function ownerNameStart(sb: any, partner: { id: string; owner_name?: string | null }, admin: boolean, input: unknown) {
  const parsed = OwnerBvn.safeParse(input);
  if (!parsed.success) return fail("invalid_bvn", "Enter the 11 digits of your BVN.");
  if (partner.owner_name && !admin) return fail("already_confirmed", "Your name is already confirmed. Ask Quarter if it needs to change.");
  const r = await asPartner(partner.id, "POST", "/identity/verify", { type: "BVN", number: parsed.data.bvn });
  const id = r.status === 200 && typeof r.data?.identity_id === "string" ? r.data.identity_id : null;
  if (!id) return fail("bvn_not_started", r.status === 503 ? "BVN checks are not available right now. Try again later." : "The bank could not start this check. Check the number and try again.");
  // Only the check started here may confirm the owner's name; a customer's check never can.
  const { error } = await sb.from("rails_partners").update({ owner_identity_id: id }).eq("id", partner.id);
  if (error) return fail("not_saved", "The check could not be started. Try again.");
  return { ok: true as const };
}

/** Step two: the code is checked by the bank, and only the first and last name it confirms are saved, once. */
export async function ownerNameConfirm(sb: any, partner: { id: string; owner_name?: string | null }, admin: boolean, input: unknown) {
  const parsed = OwnerBvnCode.safeParse(input);
  if (!parsed.success) return fail("invalid_code", "Enter the code the bank sent you.");
  if (partner.owner_name && !admin) return fail("already_confirmed", "Your name is already confirmed. Ask Quarter if it needs to change.");
  const { data: own } = await sb.from("rails_partners").select("owner_identity_id").eq("id", partner.id).maybeSingle();
  const identityId = typeof own?.owner_identity_id === "string" && own.owner_identity_id ? own.owner_identity_id : null;
  if (!identityId) return fail("not_started", "Enter your BVN first so the bank can send you a code.");
  const { data: session } = await sb.from("rails_identity_sessions").select("identity_type, verified_at").eq("partner_id", partner.id).eq("identity_id", identityId).maybeSingle();
  if (!session || session.identity_type !== "BVN" || session.verified_at) return fail("not_started", "That check can no longer be used. Enter your BVN again.");
  const r = await asPartner(partner.id, "POST", "/identity/validate", { identity_id: identityId, otp: parsed.data.code });
  if (r.status !== 200 || r.data?.success !== true) return fail("code_refused", "The bank did not accept that code. Check it and try again.");
  const name = verifiedOwnerName(r.data?.data?.first_name, r.data?.data?.last_name);
  if (!name) return fail("no_name", "The bank confirmed the BVN but gave no full name. Ask Quarter to register your account.");
  let q = sb.from("rails_partners").update({ owner_verified_name: name, owner_verified_at: new Date().toISOString(), owner_identity_id: null, updated_at: new Date().toISOString() }).eq("id", partner.id).eq("owner_identity_id", identityId);
  // An owner's name is set once; only the platform owner may replace it.
  if (!admin) q = q.is("owner_verified_name", null);
  const { data, error } = await q.select("owner_verified_name").maybeSingle();
  if (error || !data) return fail("not_saved", "Your name could not be saved. Try again.");
  return { ok: true as const, name: String(data.owner_verified_name) };
}

/** The account that signs in with this email, or null when nobody has signed up with it. `undefined` = could not look. */
export async function accountFor(sb: any, email: string): Promise<{ id: string; confirmed: boolean } | null | undefined> {
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return undefined;
    const u = data?.users?.find((x: any) => String(x.email ?? "").toLowerCase() === email);
    if (u) return { id: String(u.id), confirmed: Boolean(u.email_confirmed_at) };
    if ((data?.users?.length ?? 0) < 1000) break;
  }
  return null;
}

/**
 * Platform owner only: gives a partner's dashboard to the person who signs in with `email`, or unlinks with null.
 * Someone who already has a confirmed account is linked now; otherwise the email is kept as an invitation and the
 * dashboard links itself the first time they sign in with it (`claimInvites`).
 */
export async function setOwner(sb: any, partnerId: string, email: string | null) {
  let owner: string | null = null, invited: string | null = null;
  if (email) {
    const want = inviteEmail(email);
    if (!want) return fail("invalid_email", "Enter a full email address.");
    const found = await accountFor(sb, want);
    if (found === undefined) return fail("lookup_failed", "Accounts could not be searched. Try again.");
    if (found?.confirmed) owner = found.id; else invited = want;
  }
  const { data: current, error: readError } = await sb.from("rails_partners").select("owner_user_id").eq("id", partnerId).maybeSingle();
  if (readError) return fail("lookup_failed", "The current owner could not be checked. Try again.");
  const ownerChanged = (current?.owner_user_id ?? null) !== owner;
  const { data, error } = await sb.from("rails_partners").update({
    owner_user_id: owner, owner_email: invited, updated_at: new Date().toISOString(),
    // Consent belongs to the person, not the business row; a new owner starts opted out.
    ...(ownerChanged ? { marketing_opt_in: false, marketing_email: null, marketing_opted_at: null } : {}),
  }).eq("id", partnerId).select(PARTNER).maybeSingle();
  if (error || !data) return fail("not_saved", "The owner could not be saved. Try again.");
  return { ok: true as const, partner: publicConsolePartner(data), invited: Boolean(invited) };
}

/**
 * Links every business that was waiting for this person: ones the platform owner invited by the email this
 * person has confirmed is theirs. A business that already has an owner is never taken over.
 */
export async function claimInvites(sb: any, userId: string): Promise<number> {
  try {
    const { data } = await sb.auth.admin.getUserById(userId);
    const email = claimableEmail(data?.user);
    if (!email) return 0;
    const { data: rows } = await sb.from("rails_partners").update({ owner_user_id: userId, owner_email: null, updated_at: new Date().toISOString() }).eq("owner_email", email).is("owner_user_id", null).select("id");
    // A business that added this email to its team is joined the same way, on the same proof.
    const joined = await (await import("./team.server")).claimMemberInvites(sb, userId, email);
    return (rows?.length ?? 0) + joined;
  } catch { return 0; }
}

/** Platform owner only: adds a business, approved at once when its share is given, and invites its owner. */
export async function addBusiness(sb: any, input: unknown) {
  const parsed = AddBusinessInput.safeParse(input);
  if (!parsed.success) return fail("invalid_business", parsed.error.issues[0]?.message ?? "Check the values and try again.");
  const b = parsed.data;
  const { data: same } = await sb.from("rails_partners").select("id").ilike("name", b.name.replace(/[%_\\]/g, "")).limit(1);
  if (same?.length) return fail("name_taken", "A business with that name already exists. Open it from the list instead.");
  const { data, error } = await sb.from("rails_partners").insert({
    name: b.name, status: b.revenue_share_pct === null ? "testing" : "active", revenue_share_pct: b.revenue_share_pct ?? 0, fee_schedule: {},
    ...(b.site_slug ? { site_slug: b.site_slug } : {}),
  }).select("id").single();
  if (error || !data) return fail(String(error?.code) === "23505" ? "taken" : "not_saved", String(error?.code) === "23505" ? "That short name is already used by another business." : "The business could not be added. Try again.");
  if (b.owner_email) {
    const linked = await setOwner(sb, data.id, b.owner_email);
    if (!linked.ok) return { ok: true as const, id: String(data.id), invited: false, warning: "The business was added, but its owner could not be linked. Add the email again from its settings." };
    return { ok: true as const, id: String(data.id), invited: linked.invited, warning: null };
  }
  return { ok: true as const, id: String(data.id), invited: false, warning: null };
}

/** Platform owner only: every business, who owns it, where its bank is and how many customers it has. */
export async function listBusinesses(sb: any) {
  const rows: any[] = [];
  // Read in pages so a long list is never cut short by the per-request row cap.
  for (let from = 0; from < 5000; from += 500) {
    const { data } = await sb.from("rails_partners").select("id, name, status, revenue_share_pct, owner_user_id, owner_email, site_slug, site_host, site_host_status, go_live_requested_at, created_at").order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + 499);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 500) break;
  }
  const emails = new Map<string, string>();
  if (rows.some((r) => r.owner_user_id)) {
    try {
      const { data: users } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
      for (const u of users?.users ?? []) if (u.email) emails.set(String(u.id), String(u.email));
    } catch { /* owners show as linked without an email */ }
  }
  const counts = await Promise.all(rows.map((r) => sb.from("rails_customers").select("id", { count: "exact", head: true }).eq("partner_id", r.id).then((x: any) => (typeof x.count === "number" ? x.count : null), () => null)));
  return rows.map((r, i) => ({
    id: String(r.id), name: String(r.name ?? ""), status: String(r.status ?? ""), revenue_share_pct: Number(r.revenue_share_pct ?? 0),
    owner: r.owner_user_id ? { email: emails.get(String(r.owner_user_id)) ?? null, waiting: false } : inviteEmail(r.owner_email) ? { email: inviteEmail(r.owner_email), waiting: true } : null,
    site_slug: typeof r.site_slug === "string" ? r.site_slug : null, site_host: typeof r.site_host === "string" ? r.site_host : null, site_host_status: typeof r.site_host_status === "string" ? r.site_host_status : null,
    customers: counts[i] as number | null, created_at: String(r.created_at ?? ""), asked_live_at: r.status === "testing" && typeof r.go_live_requested_at === "string" ? r.go_live_requested_at : null,
  }));
}

/** A new signing secret for alerts, shown once. The old one stops working at once, so nothing is signed with both. */
export async function rotateAlertSecret(sb: any, partnerId: string) {
  const { data: cur, error: readError } = await sb.from("rails_partners").select("webhook_url").eq("id", partnerId).maybeSingle();
  if (readError) return fail("unavailable", "The secret could not be replaced. Try again in a moment.");
  if (!cur?.webhook_url) return fail("no_address", "Save your server's address first.");
  const { randomToken } = await import("./providers.server");
  const secret = randomToken("whsec_", 32);
  const { error } = await sb.from("rails_partners").update({ webhook_secret: secret, updated_at: new Date().toISOString() }).eq("id", partnerId);
  if (error) return fail("not_saved", "The secret could not be replaced. Try again.");
  return { ok: true as const, webhook_secret: secret };
}

/** The alerts about payments Quarter has kept for this business, newest first: what each was and whether its server took it. */
export async function alertHistory(sb: any, partnerId: string) {
  const { data, error } = await sb.from("rails_wallet_events").select("id, payload, delivered_at, attempts, next_attempt_at").eq("partner_id", partnerId).order("next_attempt_at", { ascending: false }).limit(20);
  if (error) return fail("unavailable", "Your alerts could not be loaded. Try again in a moment.");
  const name = (p: any): string => { const v = typeof p?.type === "string" ? p.type : typeof p?.event === "string" ? p.event : ""; return /^[a-z_.]{3,60}$/.test(v) ? v : "payment"; };
  return { ok: true as const, alerts: ((data ?? []) as any[]).map((r) => ({ id: String(r.id), event: name(r.payload), delivered_at: (r.delivered_at as string | null) ?? null, attempts: Number(r.attempts) || 0, next_attempt_at: (r.next_attempt_at as string | null) ?? null })) };
}

/** Sends one signed test alert to the business's own server and says how that server answered. Never a real event. */
export async function sendTestAlert(sb: any, partnerId: string) {
  const { data: p, error } = await sb.from("rails_partners").select("webhook_url, webhook_secret").eq("id", partnerId).maybeSingle();
  if (error) return fail("unavailable", "The test alert could not be sent. Try again in a moment.");
  const address = typeof p?.webhook_url === "string" ? safeWebhookUrl(p.webhook_url) : null;
  if (!address || !p?.webhook_secret) return fail("no_address", "Save your server's address first.");
  const [{ hmacHex }, { testAlert }] = await Promise.all([import("./providers.server"), import("./sandbox")]);
  const body = JSON.stringify(testAlert(Date.now()));
  const t = Math.floor(Date.now() / 1000).toString();
  try {
    const res = await fetch(address, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(5000), headers: { "Content-Type": "application/json", "X-Rails-Signature": `t=${t},s=${await hmacHex(p.webhook_secret, `${t}.${body}`)}` }, body });
    return { ok: true as const, delivered: res.ok, status: res.status };
  } catch { return { ok: true as const, delivered: false, status: null }; }
}

/**
 * What a business needs to put its bank in front of customers: where the bank is, the address its server calls,
 * and the record to add for its own web address.
 */
export function installFacts(partner: { site_slug: string | null; site_host: string | null; web_host?: string | null }, origin: string) {
  const base = origin.replace(/\/+$/, "");
  return {
    /** The bank on the business's own address, when it has set one (it works once its domain record is in place). */
    own_url: partner.site_host ? `https://${partner.site_host}` : null,
    /** The business's built website on its own domain name, when it has one beside its app. */
    web_url: partner.web_host ? `https://${partner.web_host}` : null,
    /** The bank on its short name, which works as soon as the name is saved. */
    short_url: partner.site_slug ? `${base}/bank/${partner.site_slug}` : null,
    point_to: process.env["CLOUDFLARE_FALLBACK_ORIGIN"] ?? null,
    api_base: `${base}/api/public/rails/v1`,
  };
}

/** A signed-in person registers their business. It starts in test mode with no share set; one sign-up per person. */
export async function signUp(sb: any, userId: string, input: unknown) {
  const parsed = SignUpInput.safeParse(input);
  if (!parsed.success) return fail("invalid_name", "Enter your business or project name (letters, numbers and simple punctuation).");
  const { count, error: e } = await sb.from("rails_partners").select("id", { count: "exact", head: true }).eq("owner_user_id", userId);
  if (e) return fail("not_saved", "We could not check your account. Try again.");
  if ((count ?? 0) > 0) return fail("already_registered", "This account already has a business.");
  const { data: account } = await sb.auth.admin.getUserById(userId);
  const marketingEmail = parsed.data.marketing ? inviteEmail(account?.user?.email) : null;
  if (parsed.data.marketing && !marketingEmail) return fail("no_email", "Your account needs a confirmed email address to receive product updates.");
  // No alert secret yet: it is made, and shown once, when the first alert address is saved.
  const { data, error } = await sb.from("rails_partners").insert({
    name: parsed.data.name, status: "testing", revenue_share_pct: 0, fee_schedule: {}, owner_user_id: userId,
    // Launch and Build start on the standard app with the added services off: each is switched on under Services,
    // where its price shows. A business adding one service to its own product starts with that service.
    parts: parsed.data.program && parsed.data.program !== "bank" ? programParts(parsed.data.program) : parsed.data.path !== "launch" && parsed.data.path !== "build" && parsed.data.brief && planFromBrief(parsed.data.brief).kind === "existing" ? cleanParts(planFromBrief(parsed.data.brief).parts) : [],
    brief: parsed.data.brief ?? null, start_path: parsed.data.path ?? null,
    marketing_opt_in: Boolean(marketingEmail), marketing_email: marketingEmail, marketing_opted_at: marketingEmail ? new Date().toISOString() : null,
  }).select(PARTNER).single();
  if (error || !data) return fail("not_saved", "Your business could not be registered. Try again.");
  return { ok: true as const, partner: publicConsolePartner(data) };
}

/** Platform owner only: opens real customers and money for a business in test mode, at the share the owner sets. */
export async function approve(sb: any, partnerId: string, input: unknown) {
  const parsed = ApproveInput.safeParse(input);
  if (!parsed.success) return fail("invalid_share", "Enter the share of fees this business keeps, from 0 to 100.");
  const { data } = await sb.from("rails_partners").update({ status: "active", revenue_share_pct: parsed.data.revenue_share_pct, updated_at: new Date().toISOString() }).eq("id", partnerId).eq("status", "testing").select(PARTNER).maybeSingle();
  return data ? { ok: true as const, partner: publicConsolePartner(data) } : fail("not_testing", "This business is not waiting for approval.");
}

/**
 * The dashboard's first screen: keeps what the owner said they are building, the added parts their customers see
 * and the customer helper switch. The first words of a brand-new business also choose its parts. A bank with no
 * short name is given one from the business's name, so there is always something to look at.
 */
export async function saveStudio(sb: any, partner: { id: string; name: string; status: string; site_slug: string | null; brief: string | null; parts: Part[] | null }, input: unknown) {
  const parsed = StudioInput.safeParse(input);
  if (!parsed.success) return fail("invalid_settings", "Check what you typed and try again.");
  const d = parsed.data;
  const patch: Record<string, unknown> = {};
  if (d.brief !== undefined) {
    patch["brief"] = d.brief;
    // The owner selects services explicitly; an idea never changes them.
  }
  if (d.parts !== undefined) {
    // A live business switches on only what its launch paid for; anything else is added by invoice first.
    const adding = d.parts.filter((x) => !shows(partner.parts, x));
    if (adding.length && partner.status === "active") {
      const { serviceLocked, LOCKED_WORDS } = await import("./launch-price.server");
      const locked = await serviceLocked(sb, partner.id, adding);
      if (locked === null) return fail("not_saved", "That could not be saved. Try again.");
      if (locked.length) return fail("upgrade_needed", LOCKED_WORDS(locked));
    }
    patch["parts"] = cleanParts(d.parts);
  }
  if (d.helper !== undefined) patch["assistant_enabled"] = d.helper;
  if (d.savings !== undefined) patch["savings"] = d.savings;
  if (d.akawo !== undefined) {
    // Akawo is the whole first screen of an app, so it is offered only to a business with no other product of its own.
    const { data: cur, error } = await sb.from("rails_partners").select("product_type").eq("id", partner.id).maybeSingle();
    if (error) return fail("not_saved", "That could not be saved. Try again.");
    if (cur?.product_type && cur.product_type !== "akawo") return fail("other_product", "Your app is built around another product, so Akawo cards can't lead it.");
    patch["akawo"] = d.akawo;
    if (d.akawo) patch["product_type"] = "akawo";
  }
  if (d.path !== undefined) {
    if (!maySwitchPath(partner.status)) return fail("path_locked", "Your product is live, so it stays as it is. You can still add or remove services in Set up.");
    patch["start_path"] = d.path;
  }
  // Short names to try for a bank that has none: the business's own name first, then the name with a few letters added.
  const tries: (string | null)[] = partner.site_slug ? [null] : [slugFromName(partner.name), ...[0, 1, 2].map(() => slugFromName(`${partner.name.slice(0, 22)} ${Math.random().toString(16).slice(2, 6)}`))].filter((x): x is string => x !== null);
  if (tries.length === 0) tries.push(null);
  if (Object.keys(patch).length === 0 && tries[0] === null) return { ok: true as const, partner: null };
  for (const slug of tries) {
    const { data, error } = await sb.from("rails_partners").update({ ...patch, ...(slug ? { site_slug: slug } : {}), updated_at: new Date().toISOString() }).eq("id", partner.id).select(PARTNER).maybeSingle();
    if (data) {
      if (d.path !== undefined || d.brief !== undefined) {
        const { openBusiness } = await import("./custard-api.server");
        await openBusiness(sb, partner.id, true);
      }
      return { ok: true as const, partner: publicConsolePartner(data) };
    }
    // The short name is taken by another business: try the next one.
    if (!(slug && String(error?.code) === "23505")) break;
  }
  return fail("not_saved", "That could not be saved. Try again.");
}

/** A business in test mode asks Quarter to open real customers and money. Asking twice changes nothing. */
export async function askLive(sb: any, partner: { id: string; status: string }) {
  if (partner.status !== "testing") return fail("not_testing", "This business is not in test mode.");
  const { data: cur } = await sb.from("rails_partners").select("go_live_requested_at").eq("id", partner.id).maybeSingle();
  const asked = cur?.go_live_requested_at ?? new Date().toISOString();
  if (!cur?.go_live_requested_at) await sb.from("rails_partners").update({ go_live_requested_at: asked, updated_at: new Date().toISOString() }).eq("id", partner.id).eq("status", "testing").is("go_live_requested_at", null);
  // Quarter's owner hears about the ask once, whether or not they are watching the dashboard.
  await (await import("./owner-notice.server")).emailGoLiveRequest(sb, partner.id, asked);
  const { data } = await sb.from("rails_partners").select(PARTNER).eq("id", partner.id).maybeSingle();
  return data ? { ok: true as const, partner: publicConsolePartner(data) } : fail("not_saved", "That could not be sent. Try again.");
}
