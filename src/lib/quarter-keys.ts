/**
 * What a business's key may do, from where, and how much. Pure rules shared by the request door (which enforces
 * them) and the dashboard (which sets them). A key is only ever narrowed here: nothing in this file lets a key do
 * something the business itself may not.
 */
import { z } from "zod";

export const KEY_SCOPES = ["read", "full"] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];
/** Anything that is not plainly "full" reads only. */
export const keyScope = (v: unknown): KeyScope => (v === "full" ? "full" : "read");

/** A new key's request ceiling unless its maker chooses another. */
export const DEFAULT_RATE_PER_MINUTE = 300;
export const MAX_RATE_PER_MINUTE = 6000;
export const MAX_KEY_IPS = 20;

/** Keys are for a business that runs its own product; the ready-made app and a built product never need one. */
export function developerAccess(saved: unknown, path: string): boolean {
  return typeof saved === "boolean" ? saved : path === "embed";
}
/** A business on Quarter's own app starts with keys that can only read; one with its own product needs them to act. */
export const defaultScope = (path: string): KeyScope => (path === "embed" ? "full" : "read");

const V4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const v4Number = (ip: string): number | null => {
  if (!V4.test(ip)) return null;
  return ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
};
const V6 = /^[0-9a-f:]{2,39}$/i;
/** One allowed address as kept: an IPv4 address, an IPv4 range like 203.0.113.0/24, or a full IPv6 address. */
export function cleanIp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (!s || s.length > 45) return null;
  const [base, bits, extra] = s.split("/");
  if (extra !== undefined || !base) return null;
  if (v4Number(base) !== null) {
    if (bits === undefined) return base;
    // A range wider than /8 is nearly "anywhere", which is what an empty list already means.
    return /^\d{1,2}$/.test(bits) && Number(bits) >= 8 && Number(bits) <= 32 ? `${base}/${Number(bits)}` : null;
  }
  return bits === undefined && V6.test(base) && base.includes(":") && base.split(":").length >= 3 ? base : null;
}
/** The list as kept: every entry valid, no repeats. Null when any entry is not an address, so a typo is never dropped silently. */
export function cleanIps(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_KEY_IPS) return null;
  const out: string[] = [];
  for (const entry of raw) {
    const ip = cleanIp(entry);
    if (!ip) return null;
    if (!out.includes(ip)) out.push(ip);
  }
  return out;
}
/** Whether a caller's address may use a key. An empty list allows any address; a list with no readable caller address allows none. */
export function ipAllowed(list: readonly string[], caller: string | null): boolean {
  if (list.length === 0) return true;
  const ip = (caller ?? "").trim().toLowerCase();
  if (!ip) return false;
  const n = v4Number(ip);
  return list.some((entry) => {
    const [base, bits] = entry.split("/");
    if (bits === undefined) return entry === ip;
    const b = v4Number(base ?? ""), size = Number(bits);
    if (n === null || b === null) return false;
    const mask = size === 0 ? 0 : (0xffffffff << (32 - size)) >>> 0;
    return ((n & mask) >>> 0) === ((b & mask) >>> 0);
  });
}

/** Reading a card's number, security code or PIN is never "read only". */
const cardSecret = (seg: readonly string[]) => seg[0] === "cards" && seg.length === 3 && (seg[2] === "secure" || seg[2] === "token");
/** What a read-only key may call: looking things up, and nothing that shows a card's details. */
export function readAllowed(method: string, seg: readonly string[]): boolean {
  return method === "GET" && !cardSecret(seg);
}

const NAIRA = /^\d{1,13}(\.\d{1,8})?$/;
const BILLS = ["airtime", "data", "cable-tv", "utility"];
export type KeySpend =
  | { kind: "none" }
  | { kind: "naira"; amount: string; ref: string }
  /** The request states no naira amount this limit can count, so a limited key may not make it. */
  | { kind: "uncounted" }
  | { kind: "invalid" };

/**
 * What a request would send out, for a key with a daily limit. Bank transfers, in-app transfers and bills state a
 * naira amount and are counted. Every other request that moves money out (crypto, dollars, cards, payouts,
 * refunds, rewards) cannot be counted in naira before it happens, so a limited key is refused rather than let past.
 */
export function keySpend(method: string, seg: readonly string[], body: unknown): KeySpend {
  if (method === "GET") return { kind: "none" };
  const at = (...parts: string[]) => seg.length === parts.length && parts.every((x, i) => x === "*" || x === seg[i]);
  const counted = method === "POST" && (at("transfers", "bank") || at("transfers", "wallet") || at("customers", "*", "wallet", "withdraw") || (seg[0] === "vas" && seg.length === 2 && BILLS.includes(seg[1] ?? "")));
  if (counted) {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const amount = b["amount"], ref = b["idempotency_key"];
    if (typeof amount !== "string" || !NAIRA.test(amount) || !(Number(amount) > 0) || typeof ref !== "string" || ref.length < 8 || ref.length > 100) return { kind: "invalid" };
    return { kind: "naira", amount, ref };
  }
  const out =
    at("transfers", "crypto") || (seg[0] === "conversions" && seg[2] === "execute") ||
    (seg[0] === "customers" && seg[2] === "crypto" && (seg[3] === "buy" || seg[3] === "sell")) ||
    (seg[0] === "customers" && seg[2] === "usd-account" && seg[3] === "convert") ||
    (seg[0] === "customers" && seg[2] === "rewards" && (seg[3] === "redeem" || seg[3] === "promo")) ||
    (seg[0] === "customers" && seg[2] === "thrift" && seg[4] === "pay") ||
    (seg[0] === "cards" && (seg[2] === "topup" || seg[2] === "withdraw")) ||
    seg[0] === "payouts" || (seg[0] === "rewards" && seg[1] === "fundings") ||
    (seg[0] === "connect" && (seg[1] === "payouts" || seg.includes("refunds") || seg.includes("release")));
  return out ? { kind: "uncounted" } : { kind: "none" };
}

/** A refusal the request gave on the spot, so nothing was sent and the amount set aside is given back. */
export const refusedOnTheSpot = (status: number): boolean => [400, 401, 403, 404, 422].includes(status);

const Limit = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'An amount like "50000"').refine((v) => Number(v) > 0, "More than zero");
/** What an owner may set on a key. Every part is optional: only the parts named are changed. */
export const KeyLimitsInput = z.object({
  scope: z.enum(KEY_SCOPES).optional(),
  allowed_ips: z.array(z.string().max(60)).max(MAX_KEY_IPS).optional(),
  rate_per_minute: z.number().int().min(1).max(MAX_RATE_PER_MINUTE).nullable().optional(),
  daily_limit_ngn: Limit.nullable().optional(),
}).strict();
export type KeyLimits = z.infer<typeof KeyLimitsInput>;

/** The columns to write for those limits; null when an address in the list is not an address. A daily limit means nothing on a key that cannot send. */
export function keyPatch(input: KeyLimits): Record<string, unknown> | null {
  const patch: Record<string, unknown> = {};
  if (input.scope !== undefined) patch["scope"] = input.scope;
  if (input.allowed_ips !== undefined) {
    const ips = cleanIps(input.allowed_ips);
    if (!ips) return null;
    patch["allowed_ips"] = ips;
  }
  if (input.rate_per_minute !== undefined) patch["rate_per_minute"] = input.rate_per_minute;
  if (input.daily_limit_ngn !== undefined) patch["daily_limit_ngn"] = input.daily_limit_ngn;
  return patch;
}

/** The addresses someone typed, one per line or separated by commas or spaces. */
export const splitIps = (text: string): string[] => text.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
