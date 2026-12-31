/**
 * The standalone bank: a business's customers signing in on the business's own banking address, their PIN, and
 * what a hosted page may do with money. Pure rules, no I/O.
 *
 * Signing in proves the customer's email with a one-time code. Moving money always needs the customer's PIN as
 * well, and a PIN can only be set with a fresh emailed code, so neither a leaked link nor a stolen sign-in alone
 * can send money.
 */
import { cleanParts, shows, type Part } from "@/lib/quarter-plan";
import { DISPUTE_REASONS } from "./card-controls";
import { z } from "zod";
import { airtimeAmountAllowed, AIRTIME_MIN_MESSAGE } from "@/lib/airtime";
import { signInId as typed, type SignInId } from "@/lib/bank-sign-in";

export const SESSION_COOKIE = "qb_s";
/** How long a customer stays signed in on a business's banking address. */
export const CUSTOMER_SESSION_MINUTES = 60;

export const CODE_MINUTES = 10;
export const CODE_MAX_ATTEMPTS = 5;
/** Codes one customer may be sent in an hour, for signing in and for PINs together. */
export const CODES_PER_HOUR = 5;
export const PIN_MAX_ATTEMPTS = 5;
export const PIN_LOCK_MINUTES = 30;
/** Questions one sign-in may ask the assistant. */
export const ASSISTANT_QUESTIONS_PER_SESSION = 30;

export const Email = z.string().trim().toLowerCase().email().max(200);
export const Code = z.string().regex(/^\d{6}$/, "the 6-digit code");

export { usernameOf, type SignInId } from "@/lib/bank-sign-in";
/** What a customer typed to sign in, with the email held to the same rule as everywhere else here. */
export function signInId(v: unknown): SignInId | null {
  const id = typed(v);
  if (id?.kind !== "email") return id;
  const e = Email.safeParse(id.email);
  return e.success ? { kind: "email", email: e.data } : null;
}

/** How recently Google must have signed the person in for it to open their bank. */
export const GOOGLE_FRESH_MINUTES = 10;
const words = (v: unknown, max: number) => (typeof v === "string" && /^\p{L}[\p{L}' .-]*$/u.test(v.trim()) ? v.trim().slice(0, max) : "");
/**
 * The email Google has just vouched for, from the signed-in account the page presented. It counts only when the
 * account holds a Google sign-in for that same address, Google has not marked the address unverified, and the
 * sign-in happened minutes ago. Anything else (a password account, an old session, another address) proves nothing here.
 */
export function googleProof(user: unknown, nowMs: number): { email: string; first: string; last: string } | null {
  const u = user && typeof user === "object" ? (user as Record<string, any>) : null;
  const email = Email.safeParse(u?.["email"]);
  if (!u || !email.success || !u["email_confirmed_at"]) return null;
  const ids: any[] = Array.isArray(u["identities"]) ? u["identities"] : [];
  const g = ids.find((i) => i?.provider === "google" && typeof i?.identity_data?.email === "string" && i.identity_data.email.trim().toLowerCase() === email.data && i.identity_data.email_verified !== false);
  if (!g) return null;
  // Only Google's own last sign-in counts: the account's also moves on a password or emailed-link sign-in, which proves nothing about Google.
  const at = Date.parse(String(g.last_sign_in_at ?? "")) || 0;
  if (!at || nowMs - at > GOOGLE_FRESH_MINUTES * 60_000 || at - nowMs > 60_000) return null;
  const d = g.identity_data ?? {}, full = typeof d.full_name === "string" ? d.full_name.trim().split(/\s+/) : [];
  return { email: email.data, first: words(d.given_name, 60) || words(full[0], 60), last: words(d.family_name, 60) || words(full.slice(1).join(" "), 60) };
}
const EASY = new Set(["0123", "1234", "2345", "3456", "4567", "5678", "6789", "9876", "8765", "7654", "6543", "5432", "4321", "3210"]);
/** A PIN nobody would guess first: four digits, not all the same and not a straight run. */
export function pinProblem(pin: unknown): string | null {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) return "Enter four digits.";
  if (/^(\d)\1{3}$/.test(pin) || EASY.has(pin)) return "Choose a PIN that is harder to guess.";
  return null;
}
export const Pin = z.string().regex(/^\d{4}$/, "your 4-digit PIN");

/** Whether a PIN may be tried now, and when it opens again if not. */
export function pinLock(row: { locked_until?: unknown } | null, nowMs: number): { locked: boolean; minutes: number } {
  const until = Date.parse(String(row?.locked_until ?? ""));
  if (!Number.isFinite(until) || until <= nowMs) return { locked: false, minutes: 0 };
  return { locked: true, minutes: Math.max(1, Math.ceil((until - nowMs) / 60_000)) };
}

/** "a•••@gmail.com": enough for the customer to know which inbox, not enough to learn the address. */
export function emailHint(email: unknown): string | null {
  const m = typeof email === "string" ? /^([^@\s])[^@\s]*@([^@\s]+\.[^@\s]+)$/.exec(email.trim()) : null;
  return m ? `${m[1]}•••@${m[2]}` : null;
}

const RESERVED_SLUGS = new Set(["admin", "api", "app", "bank", "dashboard", "embed", "quarter", "petal", "custard", "support", "www", "login", "auth"]);
/** The short name in a business's banking address on Quarter's own address: /bank/<name>. */
export function siteSlug(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/.test(s) && !s.includes("--") && !RESERVED_SLUGS.has(s) ? s : null;
}
const OWN_HOSTS = /(^|\.)(usequarter\.com|buildwithpetal\.com|custardai\.dev|kimble\.cloud|lovable\.app|lovable\.dev|pages\.dev|workers\.dev|localhost)$/;
/** A business's own banking address: a plain host name it controls, never one of ours, an IP or a bare name. */
export function siteHost(v: unknown): string | null {
  const h = typeof v === "string" ? v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "") : "";
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(h) || OWN_HOSTS.test(h)) return null;
  return h;
}
/** Addresses that are ours and so can never be a business's own banking address. */
export const neverSiteHost = (host: string): boolean => OWN_HOSTS.test(host.toLowerCase().split(":")[0] ?? "");
export const hostOf = (host: string): string => (host.toLowerCase().split(":")[0] ?? "");

/**
 * Where a typed domain name puts a business. One with no built website keeps a single address, its app. One
 * with a built website gets two: the website on the name it typed and its signed-in app on "app." in front of
 * that name, so the website's own code never runs on the address where customers sign in and move money.
 */
export function domainPlan(entered: unknown, built: boolean): { app: string; web: string | null } | null {
  const host = siteHost(entered);
  if (!host) return null;
  if (!built) return { app: host, web: null };
  // "app.name.com" names the app and "www.name.com" the website; either way the pair shares the name behind it.
  const front = (["app.", "www."] as const).find((f) => host.startsWith(f) && host.slice(f.length).includes("."));
  const base = front ? host.slice(front.length) : host;
  const web = siteHost(front === "app." ? base : host), app = siteHost(`app.${base}`);
  return web && app && web !== app ? { app, web } : null;
}

/**
 * Where a business's short link on Quarter's address now lives: its app on its own domain name, once that is
 * live beside its website. Nothing for a business with one address or none, whose short link stays where it is.
 */
export function movedTo(site: { site_host?: string | null; site_host_status?: string | null; web_host?: string | null }, servedOn: string): string | null {
  if (!site.web_host || !site.site_host || site.site_host_status !== "active" || hostOf(servedOn) === site.site_host) return null;
  return `https://${site.site_host}/bank`;
}

/**
 * The address a visitor typed. Quarter's edge router answers a business's own domain name and passes the page
 * on to one of Quarter's own addresses, naming the address it was asked for; that name is taken only on one of
 * Quarter's own addresses and only when it is a plain business address. The caller still checks that a business
 * really has it.
 */
export function servedHost(requestHost: string, passedOn: string | null | undefined): string {
  const own = hostOf(requestHost);
  if (!passedOn || !(neverSiteHost(own) || /^(127\.0\.0\.1|\[::1\])$/.test(own))) return own;
  const named = siteHost(hostOf((passedOn.split(",")[0] ?? "").trim()));
  return named ?? own;
}

/**
 * On a business's own banking address only its bank, the hosted pages and the files those pages load are served;
 * the first page goes to the bank. Everything else (the dashboard, the builder, operator pages) does not exist there.
 */
export function siteHostRoute(pathname: string): "bank" | "pass" | "blocked" {
  if (pathname === "/" || pathname === "") return "bank";
  if (/^\/(bank|embed)(\/|$)/.test(pathname)) return "pass";
  // Server calls and built files the pages themselves load.
  if (pathname.startsWith("/_") || pathname.startsWith("/assets/") || pathname.startsWith("/@") || pathname.startsWith("/src/") || pathname.startsWith("/node_modules/")) return "pass";
  if (/\.[a-z0-9]{2,5}$/i.test(pathname) && !pathname.startsWith("/api/")) return "pass";
  return "blocked";
}

/** What a customer who signed in themselves may do; support and the assistant follow the business's own settings. */
export function customerCapabilities(p: { support_agent_id?: unknown; assistant_enabled?: unknown; parts?: unknown }): string[] {
  // A part the business switched off never reaches its customers; no saved choice means everything.
  const parts = cleanParts(p.parts);
  const on = (part: Part, cap: string) => (shows(parts, part) ? [cap] : []);
  return ["identity", "account", ...on("cards", "cards"), "payments", ...on("crypto", "crypto"), ...on("dollars", "usd"), ...(p.support_agent_id ? ["support"] : []), ...(p.assistant_enabled === true ? ["assistant"] : [])];
}
/** A short name for a bank made from the business's name, or nothing when the name gives none. */
export function slugFromName(name: string): string | null {
  return siteSlug(name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, ""));
}

export const Amount = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'an amount like "5000"').refine((v) => Number(v) > 0, "more than zero");
export const TransferPreviewInput = z.object({ bank_code: z.string().regex(/^\d{3,10}$/), account_number: z.string().regex(/^\d{10}$/, "a 10-digit account number"), amount: Amount });
export const TransferInput = TransferPreviewInput.extend({
  session_id: z.string().min(5).max(200),
  narration: z.string().trim().max(60).optional(),
  bank_name: z.string().trim().max(80).optional(),
  account_name: z.string().trim().max(80).optional(),
  pin: Pin,
  key: z.string().regex(/^[A-Za-z0-9_-]{16,60}$/),
});
export const AirtimeInput = z.object({ category_id: z.string().regex(/^[a-f0-9]{24}$/i), phone: z.string().regex(/^0\d{10}$/, "an 11-digit phone number"), amount: Amount.refine(airtimeAmountAllowed, AIRTIME_MIN_MESSAGE), pin: Pin, key: z.string().regex(/^[A-Za-z0-9_-]{16,60}$/) });

/** The reference a payment made from a hosted page carries: one per confirmed card, tied to the sign-in it came from. */
export const paymentKey = (sessionId: string, key: string): string => `hp_${sessionId.replace(/-/g, "").slice(0, 12)}_${key}`;

// ───── Signing up on the bank itself ─────
/** How long a confirmed email may take to finish opening the account. */
export const SIGNUP_MINUTES = 30;
/** BVN/NIN checks one sign-up may start (each one costs money and texts the person's phone). */
export const SIGNUP_IDENTITY_CHECKS = 3;
export const SIGNUP_OTP_ATTEMPTS = 5;
export const SIGNUPS_PER_EMAIL_PER_DAY = 6;
/** Sign-up codes one business's bank may send in an hour, across everybody. */
export const SIGNUP_CODES_PER_PARTNER_HOUR = 300;
/** A new customer may choose their first PIN without another emailed code for this long after their account opened. */
export const FIRST_PIN_MINUTES = 20;

const Name = z.string().trim().min(2, "at least two letters").max(60).regex(/^\p{L}[\p{L}' .-]*$/u, "letters only");
export const NgPhone = z.string().regex(/^0[7-9]\d{9}$/, "an 11-digit phone number like 08031234567");
export const intlPhone = (local: string): string => `+234${local.slice(1)}`;
const Eleven = z.string().regex(/^\d{11}$/, "11 digits");
export const SignupDetails = z.object({ first_name: Name, last_name: Name, phone: NgPhone, id_type: z.enum(["BVN", "NIN"]), number: Eleven, username: z.string().trim().max(30).optional(), /** The invite code of the friend who sent them, when they came with one. */ referral_code: z.string().trim().max(12).optional() });
export const SignupFinish = z.object({ number: Eleven, otp: z.string().regex(/^\d{4,10}$/, "the code from your bank") });

/** The sender name on a business's emails to its customers: its own choice, else its name. Never an address or markup. */
export function senderName(v: unknown, fallback: unknown): string {
  const clean = (x: unknown) => (typeof x === "string" ? x.replace(/[^\p{L}\p{N} .,&'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40) : "");
  const own = clean(v);
  return own.length >= 2 ? own : clean(fallback) || "Your account";
}
export const replyAddress = (v: unknown): string | null => (typeof v === "string" && v.length <= 200 && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(v.trim()) ? v.trim().toLowerCase() : null);

// ───── Bills, cards, crypto and dollars from the bank ─────
const Key = z.string().regex(/^[A-Za-z0-9_-]{16,60}$/);
const Category = z.string().regex(/^[a-f0-9]{24}$/i);
export const BILL_KINDS = ["airtime", "data", "tv", "power"] as const;
export type BillKind = (typeof BILL_KINDS)[number];
/** The route and service type each kind of bill uses. */
export const BILL_ROUTE: Record<BillKind, { path: string; type: string }> = {
  airtime: { path: "airtime", type: "airtime" }, data: { path: "data", type: "data" }, tv: { path: "cable-tv", type: "cable-tv" }, power: { path: "utility", type: "utility" },
};
export const BillInput = z.object({
  kind: z.enum(BILL_KINDS), category_id: Category, amount: Amount, phone: NgPhone.optional(), bundle_code: z.string().min(1).max(50).optional(),
  number: z.string().regex(/^[A-Za-z0-9]{5,30}$/, "the number on your meter or decoder").optional(), vend_type: z.enum(["PREPAID", "POSTPAID"]).optional(), pin: Pin, key: Key,
}).superRefine((b, ctx) => {
  const need = (field: "phone" | "bundle_code" | "number" | "vend_type", message: string) => { if (!b[field]) ctx.addIssue({ code: "custom", path: [field], message }); };
  if (b.kind === "airtime" && !airtimeAmountAllowed(b.amount)) ctx.addIssue({ code: "custom", path: ["amount"], message: AIRTIME_MIN_MESSAGE });
  if (b.kind === "airtime" || b.kind === "data") need("phone", "Enter the phone number.");
  if (b.kind === "data" || b.kind === "tv") need("bundle_code", "Choose a plan.");
  if (b.kind === "tv" || b.kind === "power") need("number", b.kind === "tv" ? "Enter your decoder number." : "Enter your meter number.");
  if (b.kind === "power") need("vend_type", "Choose prepaid or postpaid.");
});
/** The fields the bill route expects for each kind. */
export function billBody(b: z.infer<typeof BillInput>): Record<string, string> {
  return {
    service_category_id: b.category_id, amount: b.amount,
    ...(b.kind === "airtime" || b.kind === "data" ? { phone_number: b.phone! } : {}),
    ...(b.bundle_code ? { bundle_code: b.bundle_code } : {}),
    ...(b.kind === "tv" ? { card_number: b.number! } : {}),
    ...(b.kind === "power" ? { meter_number: b.number!, vend_type: b.vend_type! } : {}),
  };
}

const Usd = z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, 'an amount in dollars like "25"').refine((v) => Number(v) > 0, "more than zero");
const Dob = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "your date of birth").refine((v) => { const t = Date.parse(v); return Number.isFinite(t) && t < Date.now() - 18 * 365.25 * 86_400_000 && t > Date.parse("1900-01-01"); }, "you must be 18 or older");
const Line = (max: number) => z.string().trim().min(2).max(max);
const Uuid = z.string().uuid();
export const NairaCardInput = z.object({ brand: z.enum(["Verve"]).default("Verve"), dob: Dob.optional(), address: z.object({ line1: Line(120), city: Line(60), state: Line(60) }).optional(), pin: Pin, key: Key });
/** Only the selected brand and session-scoped replay key go to card issuance, never the PIN. */
export function nairaCardBody(b: z.infer<typeof NairaCardInput>, scopedKey: string) {
  return { brand: b.brand, idempotency_key: scopedKey };
}
export const DollarCardInput = z.object({ amount: Usd, pin: Pin, key: Key });
export const CardTopupRequest = z.object({ card_id: Uuid, amount: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/).refine((v) => Number(v) > 0), pin: Pin, key: Key });
export const CardFreezeInput = z.object({ card_id: Uuid, frozen: z.boolean() });
export const CardSecretInput = z.object({ card_id: Uuid, pin: Pin });
const CardPin = z.string().regex(/^\d{4}$/, "Enter the 4 digits of the card PIN.");
/** `pin` is the account PIN that approves the change; `old_pin` and `new_pin` are the card's own. */
export const CardPinChangeInput = z.object({ card_id: Uuid, pin: Pin, old_pin: CardPin, new_pin: CardPin })
  .refine((b) => b.old_pin !== b.new_pin, "Choose a new card PIN that is different from the current one.");
/** Where a card works and its two plain limits (empty = none of its own), approved with the account PIN. */
const CardLimit = z.string().regex(/^\d{0,8}$/, "Enter whole naira, with no kobo.");
export const CardLimitsInput = z.object({ card_id: Uuid, pin: Pin, channels: z.object({ atm: z.boolean(), pos: z.boolean(), web: z.boolean(), mobile: z.boolean() }), daily: CardLimit, monthly: CardLimit })
  .refine((b) => !(Number(b.daily) > 0 && Number(b.monthly) > 0) || Number(b.daily) <= Number(b.monthly), "The daily limit can't be more than the monthly limit.");
/** A report about one payment made with the customer's own card. */
export const CardReportInput = z.object({ card_id: Uuid, transaction_id: z.string().regex(/^[a-f0-9]{24}$/i), reason: z.enum(DISPUTE_REASONS), explanation: z.string().trim().min(10, "Tell us what went wrong in a sentence or two.").max(1000) });
/** Closing a card for good, approved with the account PIN. */
export const CardCloseRequest = z.object({ card_id: Uuid, pin: Pin, reason: z.enum(["lost", "stolen"]) });
const Coin = z.string().regex(/^[a-z0-9]{2,10}$/);
export const SwapQuoteInput = z.object({ from: Coin, to: Coin, amount: z.string().regex(/^\d{1,13}(\.\d{1,8})?$/).refine((v) => Number(v) > 0) }).refine((b) => b.from !== b.to, "Choose two different currencies.");
export const SwapInput = z.object({ quote_id: z.string().regex(/^[A-Za-z0-9_-]{4,80}$/), pin: Pin, key: Key });
/** Buying crypto with naira from the bank balance: `rate` is the price the customer was shown and approved. */
export const BuyQuoteRequest = z.object({ coin: z.enum(["usdt", "btc", "eth"]), amount: z.string().regex(/^\d{3,9}(\.\d{1,2})?$/, "an amount in naira, at least 100") });
export const BuyRequest = BuyQuoteRequest.extend({ rate: z.string().regex(/^\d{1,12}(\.\d{1,8})?$/), pin: Pin, key: Key });
/** Selling a coin for naira: the amount is in coins, the price is the one the customer was shown. */
export const SellQuoteRequest = z.object({ coin: z.enum(["usdt", "usdc", "btc", "eth"]), amount: z.string().regex(/^\d{1,12}(\.\d{1,8})?$/, "an amount of coins").refine((v) => Number(v) > 0, "more than zero") });
export const SellRequest = SellQuoteRequest.extend({ rate: z.string().regex(/^\d{1,12}(\.\d{1,8})?$/), pin: Pin, key: Key });
/** The coins a customer can receive from outside. */
export const RECEIVABLE = ["usdt", "usdc", "btc", "eth"] as const;
/** The networks a coin can be sent out on; the first is the default. `id` is what the crypto provider calls it (none = the coin's own network). */
export const SEND_NETWORKS: Record<string, { id: string; label: string; send?: string }[]> = {
  usdt: [{ id: "trc20", label: "Tron (TRC20)", send: "trc20" }, { id: "bep20", label: "BNB (BEP20)", send: "bep20" }, { id: "erc20", label: "Ethereum (ERC20)", send: "erc20" }],
  btc: [{ id: "btc", label: "Bitcoin" }],
  eth: [{ id: "erc20", label: "Ethereum (ERC20)" }],
};
const ADDRESS: Record<string, RegExp> = { trc20: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, bep20: /^0x[0-9a-fA-F]{40}$/, erc20: /^0x[0-9a-fA-F]{40}$/, btc: /^(bc1[0-9a-z]{25,62}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/ };
/** Why an address cannot be right for this coin and network, in the customer's words; null when it has the right shape. */
export function addressProblem(coin: string, network: string, address: string): string | null {
  const nets = SEND_NETWORKS[coin];
  if (!nets) return "Choose a coin you can send.";
  if (!nets.some((n) => n.id === network)) return "Choose the network the other wallet uses.";
  return ADDRESS[network]!.test(address.trim()) ? null : `That doesn't look like a ${nets.find((n) => n.id === network)!.label} address. Check it carefully.`;
}
export const SendCryptoCheck = z.object({ coin: z.enum(["usdt", "btc", "eth"]), network: z.string().regex(/^[a-z0-9]{2,10}$/), address: z.string().trim().min(20).max(120), amount: z.string().regex(/^\d{1,13}(\.\d{1,8})?$/).refine((v) => Number(v) > 0, "more than zero") });
export const SendCryptoInput = SendCryptoCheck.extend({ pin: Pin, key: Key });
export const DollarAccountInput = z.object({ date_of_birth: Dob, bvn: Eleven, address: z.object({ street: Line(120), city: Line(60), state: Line(60), postal_code: z.string().trim().min(3).max(12) }) });
export const DollarConvertInput = z.object({ amount: Usd, pin: Pin, key: Key });
/** The name printed on a customer's dollar card: their own, in the letters the card maker accepts. */
export function cardName(first: unknown, last: unknown): string {
  const n = `${String(first ?? "")} ${String(last ?? "")}`.normalize("NFD").replace(/[^A-Za-z0-9 ]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return n.length >= 2 ? n : "CARD HOLDER";
}
/** "•••• 4821" from whatever a card maker returns as the hidden number. */
export const lastFour = (masked: unknown): string | null => { const m = typeof masked === "string" ? /(\d{4})\D*$/.exec(masked) : null; return m ? m[1]! : null; };
