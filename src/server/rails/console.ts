/**
 * The partner dashboard (Quarter console) — pure rules, no I/O.
 *
 * A signed-in owner reaches a partner's data through the SAME partner routes its API key uses, limited to the
 * read-and-cash-out routes listed here; the few owner-only changes (page settings, keys, payout account) are
 * validated here. Nothing in the dashboard sends a customer's money.
 */
import { cleanDesign } from "@/lib/quarter-app-design";
import { developerAccess, keyScope } from "@/lib/quarter-keys";
import { BRIEF_MAX, PARTS, PROGRAMS, START_PATHS, cleanParts, ownWords, startPathOf } from "@/lib/quarter-plan";
import { z } from "zod";
import { brandColor, brandLogo, embedOrigin, onColor, supportAgent } from "./hosted";
import { MARKUP_LIMITS, MARKUP_OPS, cleanMarkups, type FeeRule, type FeeSchedule, type MarkupOp } from "./economics";
import { maskNumber } from "./partner-wallet";
import { siteHost, siteSlug } from "./bank";
import type { ConsoleRole } from "@/lib/quarter-team";

/** The partner routes the dashboard may call for the signed-in owner. Everything else stays key-only. */
const CONNECT_ROUTES: readonly [string, readonly string[]][] = [
  ["GET", ["links"]], ["POST", ["links"]], ["GET", ["links", "*"]], ["PATCH", ["links", "*"]],
  ["GET", ["connect", "settings"]], ["PUT", ["connect", "settings"]], ["GET", ["connect", "balance"]],
  ["GET", ["connect", "accounts"]], ["POST", ["connect", "accounts"]], ["GET", ["connect", "accounts", "*"]], ["PATCH", ["connect", "accounts", "*"]],
  ["GET", ["connect", "payments"]], ["GET", ["connect", "payments", "*"]], ["POST", ["connect", "payments", "*", "release"]],
  ["POST", ["connect", "payments", "*", "dispute"]], ["POST", ["connect", "payments", "*", "dispute", "close"]],
  ["GET", ["connect", "payments", "*", "refunds"]], ["POST", ["connect", "payments", "*", "refunds"]],
  ["GET", ["connect", "payouts"]], ["POST", ["connect", "payouts"]], ["POST", ["connect", "payouts", "batch"]], ["GET", ["connect", "payouts", "*"]],
];
const CONSOLE_ROUTES: readonly [string, readonly string[]][] = [
  ["GET", ["wallet"]], ["GET", ["payouts"]], ["POST", ["payouts"]], ["GET", ["statement"]], ["GET", ["transactions"]],
  ["GET", ["fees"]], ["GET", ["levels"]], ["GET", ["customers"]], ["GET", ["customers", "*"]], ["GET", ["customers", "*", "level"]],
  ["GET", ["customers", "*", "verification"]], ["POST", ["sessions"]],
  // One customer as the business sees them: live balance and cards (never a card's full number).
  ["GET", ["customers", "*", "balance"]], ["GET", ["customers", "*", "cards"]],
  // The owner's own BVN check, to confirm the name a personal payout account must carry.
  ["POST", ["identity", "verify"]], ["POST", ["identity", "validate"]],
  // A float business's Cards screen: what the float holds, and adding to it by bank transfer.
  // Only the float can be paid into from here: these routes fix the customer themselves, and plain collections stay closed.
  ["GET", ["cards", "float"]], ["POST", ["cards", "float", "topups"]], ["GET", ["cards", "float", "topups", "*"]],
  // Payment links and Quarter Connect: links, sellers, payments, payouts and refunds, through the same routes a key uses.
  ...CONNECT_ROUTES,
  // Rewards: the pool, its rules, adding to it and what customers earned. A customer's own move to their balance is never made from here.
  ["GET", ["rewards"]], ["PUT", ["rewards", "program"]], ["PUT", ["rewards", "switches"]], ["GET", ["rewards", "activity"]],
  ["GET", ["rewards", "promos"]], ["POST", ["rewards", "promos"]], ["POST", ["rewards", "promos", "*", "off"]],
  ["POST", ["rewards", "fundings"]], ["GET", ["rewards", "fundings", "*"]], ["POST", ["rewards", "fundings", "*", "dismiss"]],
  ["GET", ["customers", "*", "rewards"]],
  // Thrift groups are run by their members; the business only reads how they stand.
  ["GET", ["thrift", "groups"]], ["GET", ["thrift", "groups", "*"]],
  // Savings goals belong to the customers who made them; the business only reads how they stand.
  ["GET", ["savings", "goals"]],
  // Money from abroad and money sent abroad: how each one stands. Read only.
  ["GET", ["remit"]],
];
export function consoleRouteAllowed(method: string, seg: readonly string[]): boolean {
  return CONSOLE_ROUTES.some(([m, parts]) => m === method && parts.length === seg.length && parts.every((x, i) => x === "*" || x === seg[i]));
}

/**
 * A business that signed up on its own starts in test mode (`testing`) until the platform owner approves it.
 * Only `active` and `testing` businesses may call anything; in test mode only these routes answer, none of which
 * reaches a bank, a card provider or money. Customers and hosted sessions are answered before this list, with test
 * data, by `sandbox.server.ts`.
 */
export const mayCall = (status: unknown): boolean => status === "active" || status === "testing";
const TEST_ROUTES: readonly [string, readonly string[]][] = [
  ["GET", ["wallet"]], ["GET", ["payouts"]], ["GET", ["statement"]], ["GET", ["transactions"]], ["GET", ["fees"]], ["GET", ["levels"]],
  ["GET", ["customers"]], ["GET", ["customers", "*"]],
  // Links can be made and looked at while testing; they take no money until the business is live, and sellers
  // (whose bank account is checked at the bank) wait for that too.
  ["GET", ["links"]], ["POST", ["links"]], ["GET", ["links", "*"]], ["PATCH", ["links", "*"]],
  ["GET", ["connect", "settings"]], ["PUT", ["connect", "settings"]], ["GET", ["connect", "balance"]],
  ["GET", ["connect", "accounts"]], ["GET", ["connect", "payments"]], ["GET", ["connect", "payouts"]],
  // Reward rules can be set and looked at while testing; the pool takes money only once the business is live.
  ["GET", ["rewards"]], ["PUT", ["rewards", "program"]], ["PUT", ["rewards", "switches"]], ["GET", ["rewards", "activity"]],
  ["GET", ["rewards", "promos"]], ["POST", ["rewards", "promos"]], ["POST", ["rewards", "promos", "*", "off"]],
  ["GET", ["thrift", "groups"]], ["GET", ["thrift", "groups", "*"]], ["GET", ["savings", "goals"]],
  // Money from abroad and money sent abroad: how each one stands. Read only.
  ["GET", ["remit"]],
];
export function testRouteAllowed(method: string, seg: readonly string[]): boolean {
  return TEST_ROUTES.some(([m, parts]) => m === method && parts.length === seg.length && parts.every((x, i) => x === "*" || x === seg[i]));
}
export const SignUpInput = z.object({
  name: z.string().trim().min(2).max(120).regex(/^[\p{L}\p{N} .,&'()-]+$/u, "letters, numbers and simple punctuation only"),
  marketing: z.boolean().default(false),
  program: z.enum(PROGRAMS).optional(),
  path: z.enum(START_PATHS).optional(),
  brief: z.string().trim().min(2).max(BRIEF_MAX).optional(),
});
export const ApproveInput = z.object({ revenue_share_pct: z.number().min(0).max(100) });

/** An owner's email as an invitation stores it: trimmed, lower case, a plain address. */
export function inviteEmail(v: unknown): string | null {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  return e.length <= 200 && /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,24}$/.test(e) ? e : null;
}
/**
 * The email a signed-in person may claim invitations with: only one the sign-in service has confirmed is theirs.
 * An unconfirmed address proves nothing, so it never links a business.
 */
export function claimableEmail(user: { email?: unknown; email_confirmed_at?: unknown } | null | undefined): string | null {
  return user && user.email_confirmed_at ? inviteEmail(user.email) : null;
}
/**
 * The platform owner adding a business. With a share it is approved at once; with none it starts in test mode
 * and is approved later. The owner's email is optional: the dashboard links itself when that person signs in.
 */
export const AddBusinessInput = z.object({
  name: SignUpInput.shape.name,
  owner_email: z.string().refine((v) => inviteEmail(v) !== null, "an email address").nullable().default(null),
  revenue_share_pct: z.number().min(0).max(100).nullable().default(null),
  site_slug: z.string().refine((v) => siteSlug(v) !== null, "3 to 40 letters, numbers or dashes").nullable().default(null),
});

export type ConsoleAccess = { admin: boolean; partners: { id: string; name: string; status: string; role: ConsoleRole }[] };
/**
 * Which partner a signed-in person is looking at: one they own, or any for the platform owner. `wanted` is only
 * honoured when it is in the list they may see; with none asked for, it is the first.
 */
export function pickPartner(access: ConsoleAccess, wanted: string | null | undefined): string | null {
  if (wanted) return access.partners.some((p) => p.id === wanted) ? wanted : null;
  return access.partners[0]?.id ?? null;
}

/** Where partner alerts may be sent: a public https address, never a bare IP, a local name or one with a password in it. */
export function safeWebhookUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 500) return null;
  let u: URL;
  try { u = new URL(v.trim()); } catch { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return null;
  if (h === "localhost" || /\.(local|localhost|internal|lan|home|corp)$/.test(h)) return null;
  return u.toString();
}

export const ConsoleSettingsInput = z.object({
  brand_color: z.string().refine((v) => brandColor(v) !== null, 'a colour like "#006B68"').nullable(),
  /** The partner's Custard AI agent for its hosted pages. Empty means banking only, with no support chat. */
  support_agent_id: z.string().refine((v) => supportAgent(v) !== null, "letters, numbers and - _ . : only").nullable(),
  embed_origins: z.array(z.string().refine((v) => embedOrigin(v) !== null, 'an https address with no path, e.g. "https://app.example.com"')).max(20),
  webhook_url: z.string().refine((v) => safeWebhookUrl(v) !== null, "a public https address").nullable(),
});
export type ConsoleSettings = z.infer<typeof ConsoleSettingsInput>;

/** The settings as stored: normalised colour, de-duplicated websites, cleaned address. */
export function settingsPatch(s: ConsoleSettings) {
  return {
    brand_color: s.brand_color === null ? null : brandColor(s.brand_color),
    support_agent_id: s.support_agent_id === null ? null : supportAgent(s.support_agent_id),
    embed_origins: [...new Set(s.embed_origins.map(embedOrigin).filter((o): o is string => Boolean(o)))],
    webhook_url: s.webhook_url === null ? null : safeWebhookUrl(s.webhook_url),
  };
}

/**
 * A business's own bank: its short name on Quarter's address, its own web address, the exchange fee it adds to
 * crypto swaps (all of which it keeps) and whether the built-in assistant is on.
 */
export const BankSettingsInput = z.object({
  site_slug: z.string().refine((v) => siteSlug(v) !== null, "3 to 40 letters, numbers or dashes").nullable(),
  site_host: z.string().refine((v) => siteHost(v) !== null, 'a domain name you own, e.g. "banking.yourbusiness.com"').nullable(),
  exchange_fee_pct: z.number().min(0, "The fee can't be below zero").max(100, "Enter the fee as a percentage").refine((v) => Number.isInteger(Math.round(v * 100)) && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "at most two decimal places"),
  /** A fixed fee per swap in USDT, charged instead of the percentage when above zero. */
  exchange_fee_usdt: z.string().regex(/^\d{1,4}(\.\d{1,2})?$/, "an amount in USDT like 1 or 0.50").default("0"),
  assistant_enabled: z.boolean(),
  /** The business's own prices on top of Quarter's, per service; left out = unchanged. */
  markups: z.record(z.string(), z.object({ flat: z.string().max(12).optional(), percent: z.number().min(0).max(100).optional() })).optional(),
  /** Whether new customers may open an account on the bank themselves. */
  signup_enabled: z.boolean().default(true),
  /** Whether customers are emailed when their money moves or a card changes; left out = unchanged. A changed PIN is always told. */
  customer_alerts_enabled: z.boolean().optional(),
  /** Whether crypto arriving in a customer's wallet is turned into naira by itself, unless that customer chose otherwise; left out = unchanged. */
  auto_convert: z.boolean().optional(),
  /** The name on emails to the business's customers; empty = the business's own name. */
  sender_name: z.string().trim().max(40).regex(/^[\p{L}\p{N} .,&'-]*$/u, "letters, numbers and simple punctuation only").nullable().default(null),
  /** Where a customer's reply to one of those emails goes. */
  reply_to_email: z.string().trim().toLowerCase().email("an email address").max(200).nullable().default(null),
});
export type BankSettings = z.infer<typeof BankSettingsInput>;
/** A change to only the bank's short name or own address; a part left out is unchanged. */
export const BankAddressInput = BankSettingsInput.pick({ site_slug: true, site_host: true }).partial();
export function bankPatch(s: BankSettings) {
  return { site_slug: s.site_slug === null ? null : siteSlug(s.site_slug), site_host: s.site_host === null ? null : siteHost(s.site_host), exchange_fee_bps: Number(s.exchange_fee_usdt) > 0 ? 0 : Math.round(s.exchange_fee_pct * 100), exchange_fee_usdt: Number(s.exchange_fee_usdt).toFixed(2), assistant_enabled: s.assistant_enabled, signup_enabled: s.signup_enabled, sender_name: s.sender_name && s.sender_name.length >= 2 ? s.sender_name : null, reply_to_email: s.reply_to_email || null, ...(s.customer_alerts_enabled === undefined ? {} : { customer_alerts_enabled: s.customer_alerts_enabled }), ...(s.auto_convert === undefined ? {} : { auto_convert: s.auto_convert }), ...(s.markups ? { markups: cleanMarkups(s.markups) } : {}) };
}

const PRICE_LABELS: Record<MarkupOp, string> = {
  vas_cable_tv: "TV subscription", vas_utility: "Electricity bill", card_issuance: "New naira card", card_withdrawal: "Taking money off a naira card", usd_card_issuance: "New dollar card",
  usd_card_topup: "Loading a dollar card", usd_account_opening: "Opening a dollar account", usd_deposit: "Dollars received", usd_conversion: "Dollar withdrawal", wallet_transfer: "Sending to another customer", savings_break: "Opening a savings goal early",
};
/** A rule in plain words: "₦50", "1.5%, at least $0.50". */
export function priceWords(rule: FeeRule | undefined, currency: "ngn" | "usd"): string {
  const sign = currency === "ngn" ? "₦" : "$", amount = (v: string) => `${sign}${Number(v).toLocaleString("en-NG", { minimumFractionDigits: currency === "usd" ? 2 : 0, maximumFractionDigits: 2 })}`;
  const parts: string[] = [];
  if (rule?.percent) parts.push(`${rule.percent}%`);
  if (rule?.flat && Number(rule.flat) > 0) parts.push(amount(rule.flat));
  let out = parts.join(" + ") || "Free";
  if (rule?.percent && rule.min && Number(rule.min) > 0) out += `, at least ${amount(rule.min)}`;
  if (rule?.percent && rule.cap) out += `, at most ${amount(rule.cap)}`;
  return out;
}
/** Quarter's price for each service a business may add its own price to, and how much it may add. */
export function priceList(platform: FeeSchedule) {
  return MARKUP_OPS.map((op) => {
    const lim = MARKUP_LIMITS[op];
    return { op, label: PRICE_LABELS[op], currency: lim.currency, quarter: priceWords(platform[op], lim.currency) + (op === "usd_deposit" ? ", plus the sending bank's charge" : ""), max_flat: lim.max_flat, max_percent: lim.max_percent };
  });
}
export type PriceRow = ReturnType<typeof priceList>[number];

export function publicConsolePartner(p: any) {
  const color = brandColor(p?.brand_color);
  // A path's stock sentence (kept by earlier sign-ups) still places the business, but is never shown as its idea.
  const said = typeof p?.brief === "string" && p.brief.trim() ? p.brief.trim() : null, brief = ownWords(said);
  // A business with no saved path has one worked out and saved when its dashboard opens (`ensurePartnerPath`), so nothing is guessed here.
  const path = startPathOf({ saved: p?.start_path, brief: said, parts: cleanParts(p?.parts), connected: false });
  return {
    // The way this business chose to start, which decides the steps its dashboard shows.
    path,
    // Whether it may make keys: its own choice, else only a business adding Quarter to its own product.
    developer_access: developerAccess(p?.developer_access, path),
    id: String(p.id), name: String(p.name ?? ""), status: String(p.status ?? "active"), revenue_share_pct: Number(p.revenue_share_pct ?? 0),
    brand_color: color, on_color: color ? onColor(color) : null, logo_url: brandLogo(p?.logo_url), support_agent_id: supportAgent(p?.support_agent_id),
    embed_origins: (Array.isArray(p?.embed_origins) ? p.embed_origins : []).map(embedOrigin).filter((o: string | null): o is string => Boolean(o)),
    webhook_url: typeof p?.webhook_url === "string" ? p.webhook_url : null, level_enforcement: String(p?.level_enforcement ?? "off"),
    // Whether Custard AI has linked this business, which is what gives it a co-founder of its own.
    venture: p?.custard_mode === "venture",
    cofounder: typeof p?.custard_workspace_id === "string" && p.custard_workspace_id.length > 0,
    // The owner already has their own Custard AI account, which Custard AI is linking to this business.
    cofounder_connecting: !p?.custard_workspace_id && p?.custard_link_state === "owner_has_account",
    has_owner: Boolean(p?.owner_user_id), invited_email: p?.owner_user_id ? null : inviteEmail(p?.owner_email),
    site_slug: siteSlug(p?.site_slug), site_host: siteHost(p?.site_host), site_host_status: typeof p?.site_host_status === "string" ? p.site_host_status : null,
    web_host: siteHost(p?.web_host), web_host_status: typeof p?.web_host_status === "string" ? p.web_host_status : null,
    exchange_fee_pct: Number(p?.exchange_fee_bps ?? 0) / 100, exchange_fee_usdt: Number(p?.exchange_fee_usdt ?? 0) || 0, assistant_enabled: p?.assistant_enabled === true,
    markups: cleanMarkups(p?.markups),
    owner_name: typeof p?.owner_verified_name === "string" && p.owner_verified_name.trim() ? p.owner_verified_name.trim() : null,
    signup_enabled: p?.signup_enabled !== false, sender_name: typeof p?.sender_name === "string" ? p.sender_name : null, reply_to_email: typeof p?.reply_to_email === "string" ? p.reply_to_email : null,
    marketing_opt_in: p?.marketing_opt_in === true, customer_alerts_enabled: p?.customer_alerts_enabled !== false,
    // Crypto arriving for its customers is turned into naira by itself unless a customer chose otherwise.
    auto_convert: p?.auto_convert === true,
    // The business's own email sender: the address is shown, the key never is.
    email_from: typeof p?.email_from === "string" && p.email_from ? p.email_from : null, has_email_key: typeof p?.email_key === "string" && p.email_key.length > 0,    // The studio: what the owner said they are building, the added parts customers see (null: everything) and when they asked to go live.
    brief, parts: cleanParts(p?.parts),
    asked_live_at: typeof p?.go_live_requested_at === "string" ? p.go_live_requested_at : null,
    // Its cards spend from a company float it funds, rather than from each customer's own bank account.
    card_float: p?.card_funding === "float",
    // Its customers save together in thrift groups, so its dashboard shows how those groups stand.
    thrift: p?.thrift === true,
    // Its customers set money aside towards goals, so its dashboard shows how those goals stand.
    savings: p?.savings === true,
    // Its customers save a set amount each day on Akawo cards; they show beside savings goals.
    akawo: p?.akawo === true,
    // Its customers receive money from abroad and send it, so its dashboard shows how those stand.
    remit: p?.product_type === "remittance",
    // What kind of product it built, which names it everywhere: never the one service it happens to have on.
    product_type: typeof p?.product_type === "string" && p.product_type ? p.product_type : null,
    // How its customers' app looks and moves; none is the standard look.
    app_design: cleanDesign(p?.app_design),
    // Whether this business has paid to put its bank on its own web address.
    launch_paid_at: typeof p?.launch_paid_at === "string" ? p.launch_paid_at : null,
    // The added services its launch paid for (null: it went live before services were priced), and whether a custom app is paid for.
    launch_scope: Array.isArray(p?.launch_scope) ? (p.launch_scope as unknown[]).filter((x): x is string => typeof x === "string") : null,
    custom_app_paid: typeof p?.custom_app_paid_at === "string",
  };
}
export type ConsolePartner = ReturnType<typeof publicConsolePartner>;
/**
 * The business as one of its team members sees it: its name, look and state, so the screens they may open draw
 * properly. Nothing about its server settings, its owner, its email sender or what it is building.
 */
export function staffPartner(p: ConsolePartner): ConsolePartner {
  return {
    ...p, revenue_share_pct: 0, embed_origins: [], webhook_url: null, has_owner: true, invited_email: null, exchange_fee_pct: 0, exchange_fee_usdt: 0, markups: {},
    owner_name: null, sender_name: null, reply_to_email: null, marketing_opt_in: false, email_from: null, has_email_key: false, brief: null, asked_live_at: null, launch_paid_at: null,
    cofounder: false, cofounder_connecting: false,
  };
}

/** A key as the dashboard lists it: never the key itself, only its first characters. */
export function publicKey(k: any) {
  return {
    id: String(k.id), prefix: String(k.key_prefix ?? ""), mode: k.mode === "live" ? ("live" as const) : ("test" as const), created_at: String(k.created_at ?? ""), last_used_at: k.last_used_at ? String(k.last_used_at) : null, revoked: Boolean(k.revoked_at),
    // What the key may do, where it may be used from, and its ceilings (null: none).
    scope: keyScope(k.scope), allowed_ips: (Array.isArray(k.allowed_ips) ? k.allowed_ips : []).filter((x: unknown): x is string => typeof x === "string"),
    rate_per_minute: Number.isInteger(Number(k.rate_per_minute)) && Number(k.rate_per_minute) > 0 ? Number(k.rate_per_minute) : null,
    daily_limit_ngn: k.daily_limit_ngn === null || k.daily_limit_ngn === undefined ? null : String(k.daily_limit_ngn),
  };
}
export type ConsoleKey = ReturnType<typeof publicKey>;
export const MAX_ACTIVE_KEYS = 10;

const FILLER = new Set(["ltd", "limited", "plc", "inc", "llc", "the", "and", "of", "nigeria", "nig", "company", "co", "enterprises", "ventures", "global", "services"]);
const words = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
/**
 * Whether an owner may register a payout account on their own: every distinguishing word of the business name
 * must appear, as a whole word, in the name the bank holds for the account. Anything else needs the platform owner.
 */
export function payoutNameMatches(partnerName: unknown, bankAccountName: unknown): boolean {
  const need = words(partnerName).filter((w) => !FILLER.has(w));
  const have = new Set(words(bankAccountName));
  return need.length > 0 && need.every((w) => have.has(w));
}

/**
 * Whether a bank account is in the owner's own name: both the first and last name their BVN check confirmed
 * must appear, as whole words, in the name the bank holds. A single name is never enough.
 */
export function personNameMatches(verifiedName: unknown, bankAccountName: unknown): boolean {
  const need = words(verifiedName).filter((w) => w.length > 1);
  const have = new Set(words(bankAccountName));
  return need.length >= 2 && need.every((w) => have.has(w));
}
/** The name kept from an owner's BVN check: first and last name only. Null unless both are there. */
export function verifiedOwnerName(first: unknown, last: unknown): string | null {
  const clean = (v: unknown) => (typeof v === "string" ? v.replace(/[^\p{L}' -]/gu, " ").replace(/\s+/g, " ").trim() : "");
  const f = clean(first), l = clean(last);
  return f.length > 1 && l.length > 1 && f.length + l.length <= 120 ? `${f} ${l}` : null;
}
/** What the owner is shown about their ID check: nothing started, waiting, confirmed, declined, or being looked at by Quarter. */
export type OwnerCheckView = { state: "none" | "waiting" | "confirmed" | "declined" | "review"; name: string | null };
export function ownerCheckView(status: unknown, ownerName: unknown): OwnerCheckView {
  const name = typeof ownerName === "string" && ownerName.trim() ? ownerName.trim() : null;
  // A confirmed name wins however it was confirmed.
  if (name) return { state: "confirmed", name };
  if (status === "pending") return { state: "waiting", name: null };
  if (status === "declined") return { state: "declined", name: null };
  // "verified" with no saved name means the name could not be kept; Quarter looks at it.
  if (status === "in_review" || status === "verified") return { state: "review", name: null };
  return { state: "none", name: null };
}

/** Whether a business's own address is serving: its record is in place and its certificate has been issued. */
export function siteHostStep(h: { status?: unknown; ssl?: { status?: unknown } | null } | null | undefined): "record" | "certificate" | "live" {
  if (!h || h.status !== "active") return "record";
  return h.ssl?.status === "active" ? "live" : "certificate";
}
export const OwnerBvn = z.object({ bvn: z.string().regex(/^\d{11}$/) });
export const OwnerBvnCode = z.object({ code: z.string().regex(/^\d{4,10}$/) });

/** Text a customer search may contain; everything else is dropped so it cannot change the query. */
export function customerSearchTerm(v: unknown): string {
  return typeof v === "string" ? v.replace(/[^\p{L}\p{N} @._+-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
}

export function publicLookup(bankCode: string, accountNumber: string, name: string | null, matches: boolean) {
  return { bank_code: bankCode, account_number: maskNumber(accountNumber), account_name: name, matches };
}

/** Hosts that only ever serve hosted customer pages: the dashboard and operator pages are refused there. */
export function consoleBlockedOn(host: string, pathname: string, embedHosts: readonly string[]): boolean {
  const h = host.toLowerCase().split(":")[0] ?? "";
  if (!embedHosts.map((x) => x.toLowerCase()).includes(h)) return false;
  return /^\/(dashboard|admin|auth)(\/|$)/.test(pathname);
}
/** The hosted-pages address counts as hosted-only when it is a different address from the dashboard's. */
export function hostedOnlyHosts(embedOrigin: string, dashboardOrigin: string): string[] {
  try {
    const e = new URL(embedOrigin).host.toLowerCase(), d = new URL(dashboardOrigin).host.toLowerCase();
    return e && e !== d ? [e.split(":")[0]!] : [];
  } catch { return []; }
}

/** Quarter's own public address (usequarter.com and names under it): its first page is Quarter's, not the engine's. */
export function isQuarterHost(host: string): boolean {
  return /(^|\.)usequarter\.com$/.test(host.toLowerCase().split(":")[0] ?? "");
}

/** A change made on the dashboard's first screen; a part left out is unchanged. */
export const StudioInput = z.object({
  /** Savings goals and Akawo daily cards for its customers: each a switch of its own. */
  savings: z.boolean().optional(), akawo: z.boolean().optional(),
  brief: z.string().trim().min(2).max(BRIEF_MAX).optional(),
  parts: z.array(z.enum(PARTS)).max(PARTS.length).optional(),
  helper: z.boolean().optional(),
  path: z.enum(START_PATHS).optional(),
});
