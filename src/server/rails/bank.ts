/**
 * The standalone bank: a business's customers signing in on the business's own banking address, their PIN, and
 * what a hosted page may do with money. Pure rules, no I/O.
 *
 * Signing in proves the customer's email with a one-time code. Moving money always needs the customer's PIN as
 * well, and a PIN can only be set with a fresh emailed code, so neither a leaked link nor a stolen sign-in alone
 * can send money.
 */
import { z } from "zod";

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
export function customerCapabilities(p: { support_agent_id?: unknown; assistant_enabled?: unknown }): string[] {
  return ["identity", "account", "cards", "payments", ...(p.support_agent_id ? ["support"] : []), ...(p.assistant_enabled === true ? ["assistant"] : [])];
}

export const Amount = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'an amount like "5000"').refine((v) => Number(v) > 0, "more than zero");
export const TransferPreviewInput = z.object({ bank_code: z.string().regex(/^\d{3,10}$/), account_number: z.string().regex(/^\d{10}$/, "a 10-digit account number"), amount: Amount });
export const TransferInput = TransferPreviewInput.extend({ session_id: z.string().min(5).max(200), narration: z.string().trim().max(60).optional(), pin: Pin, key: z.string().regex(/^[A-Za-z0-9_-]{16,60}$/) });
export const AirtimeInput = z.object({ category_id: z.string().regex(/^[a-f0-9]{24}$/i), phone: z.string().regex(/^0\d{10}$/, "an 11-digit phone number"), amount: Amount, pin: Pin, key: z.string().regex(/^[A-Za-z0-9_-]{16,60}$/) });

/** The reference a payment made from a hosted page carries: one per confirmed card, tied to the sign-in it came from. */
export const paymentKey = (sessionId: string, key: string): string => `hp_${sessionId.replace(/-/g, "").slice(0, 12)}_${key}`;
