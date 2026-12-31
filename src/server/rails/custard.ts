/**
 * Custard AI's notices to Quarter (handover of 17 Dec 2026): the signature check and the notices Quarter keeps.
 * Pure: no database and no network, so the rules can be tested on their own.
 */
import { z } from "zod";
import { CUSTARD_ORIGIN, QUARTER_AGENT, QUARTER_SUPPORT_AGENT } from "@/lib/guide-bridge";

/** How old a signed notice may be before it is refused as a replay. */
export const SIGNATURE_WINDOW_SECONDS = 600;
/** Where Custard AI sends its notices on the live site. */
export const CUSTARD_NOTICE_PATH = "/api/public/custard/webhook";

/** Reads `t=<unix seconds>,v1=<hex>` from the `X-Custard-Signature` header. */
export function parseSignature(header: string | null | undefined): { t: number; v1: string } | null {
  if (!header || header.length > 300) return null;
  const parts = new Map(header.split(",").map((p) => { const i = p.indexOf("="); return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const; }));
  const t = parts.get("t"), v1 = parts.get("v1");
  if (!t || !v1 || !/^\d{9,11}$/.test(t) || !/^[0-9a-f]{64}$/i.test(v1)) return null;
  return { t: Number(t), v1: v1.toLowerCase() };
}

/**
 * Whether Custard AI lets its chat appear on a page at `origin`, read from the `frame-ancestors` list its chat
 * page answers with. No list means anywhere; an address not on the list would show a broken box, so it is refused.
 */
export function chatAllowedOn(csp: string | null | undefined, origin: string): boolean {
  const rule = (csp ?? "").split(";").map((p) => p.trim()).find((p) => p.toLowerCase().startsWith("frame-ancestors"));
  if (!rule) return true;
  let at: URL;
  try { at = new URL(origin); } catch { return false; }
  if (at.origin !== origin) return false;
  for (const src of rule.split(/\s+/).slice(1)) {
    if (src === "*") return true;
    const m = /^(https?):\/\/(\*\.)?([a-z0-9.-]+)(:\d+|:\*)?$/i.exec(src);
    // ":*" is any port; otherwise the port must be the same one (none means the usual one).
    if (!m || `${m[1]!.toLowerCase()}:` !== at.protocol || (m[4] !== ":*" && (m[4] ?? "") !== (at.port ? `:${at.port}` : ""))) continue;
    const host = m[3]!.toLowerCase();
    if (m[2] ? at.hostname.endsWith(`.${host}`) : at.hostname === host) return true;
  }
  return false;
}

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}
export async function sha256Hex(message: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message)));
}
/** Same answer whichever character differs first, so the check leaks nothing about the right value. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True only for a notice signed with Quarter's secret over `"<t>.<body>"`, and recent enough. */
export async function verifyCustardSignature(header: string | null | undefined, body: string, secret: string, nowSeconds: number): Promise<boolean> {
  const sig = parseSignature(header);
  if (!sig || !secret || Math.abs(nowSeconds - sig.t) > SIGNATURE_WINDOW_SECONDS) return false;
  return same(await hmacHex(secret, `${sig.t}.${body}`), sig.v1);
}

const cents = z.number().int().min(0).max(100_000_000_000);
const uuid = z.string().uuid();
const Notice = z.object({
  agent_id: uuid.optional(), conversation_id: uuid.optional(), case_id: uuid.optional(),
  event: z.string().regex(/^[a-z][a-z0-9_.]{2,60}$/),
  workspace_id: z.string().uuid().optional(),
  threshold: z.string().max(40).optional(),
  balance_cents: cents.optional(), threshold_cents: cents.optional(), covered_cents: cents.optional(), partner_balance_cents: cents.optional(),
  reference: z.string().min(1).max(120).optional(),
  currency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
});
export type CustardNotice = {
  event: string; workspace_id: string | null; level: string | null;
  balance_cents: number | null; threshold_cents: number | null; covered_cents: number | null; currency: string | null;
  /** Names one notice, so a repeat is kept once. */
  dedupe_key: string;
  /** The customer helper a finished conversation belongs to; it names the business when the notice does not. */
  agent_id?: string;
};
/** Notices about a business's credit. Others (a finished conversation, a case) are kept by name only. */
const CREDIT = new Set(["custard.credits.threshold", "custard.reserve.covered"]);

/**
 * What Quarter keeps from a notice: the name, the business and the credit figures. Conversation text, names and
 * anything else in the body are left out. `bodyHash` names a notice that carries no reference of its own.
 */
export function readNotice(raw: unknown, bodyHash: string): CustardNotice | null {
  const p = Notice.safeParse(raw);
  if (!p.success) return null;
  const n = p.data, credit = CREDIT.has(n.event);
  if (n.event === "custard.reserve.covered" && (!n.reference || n.covered_cents === undefined || !n.workspace_id)) return null;
  if (n.event === "custard.credits.threshold" && !n.workspace_id) return null;
  return {
    event: n.event, workspace_id: n.workspace_id ?? null, level: credit ? n.threshold ?? null : null,
    balance_cents: credit ? n.balance_cents ?? n.partner_balance_cents ?? null : null, threshold_cents: credit ? n.threshold_cents ?? null : null,
    covered_cents: n.event === "custard.reserve.covered" ? n.covered_cents ?? null : null, currency: credit ? n.currency?.toUpperCase() ?? null : null,
    // A finished conversation and a case are each named by their own ID, so one sent twice is kept once.
    dedupe_key: n.event === "custard.reserve.covered" ? `covered:${n.reference}`
      : n.event === "conversation.finished" && n.conversation_id ? `conversation:${n.conversation_id}`
      : n.event.startsWith("case.") && n.case_id ? `${n.event}:${n.case_id}` : `body:${bodyHash}`,
    ...(n.agent_id ? { agent_id: n.agent_id.toLowerCase() } : {}),
  };
}

/** Quarter's own assistants on Custard AI: the receptionist on the public pages and support behind the dashboard. */
const QUARTER_OWN = new Set([QUARTER_AGENT.toLowerCase(), QUARTER_SUPPORT_AGENT.toLowerCase()]);

/** The addresses Custard AI's handover (17 Dec 2026) names for Quarter's own assistants; used only when Custard AI cannot be asked. */
export function namedInHandover(agent: string, origin: string): boolean {
  if (!QUARTER_OWN.has(agent.toLowerCase())) return false;
  try { const at = new URL(origin); return at.protocol === "https:" && !at.port && (at.hostname === "usequarter.com" || at.hostname.endsWith(".usequarter.com")); } catch { return false; }
}

/** The address of a business's co-founder screen: only Custard AI's own address, its one screen for this, and a one-time pass (sent as `t`; its reply calls it `pass`). */
export function chiefUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  try { const u = new URL(raw); return u.origin === CUSTARD_ORIGIN && u.pathname === "/embed/chief" && (u.searchParams.get("t") ?? u.searchParams.get("pass") ?? "").length >= 16 ? u.toString() : null; } catch { return null; }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function linkedBusiness(list: unknown, workspaceId: string): Record<string, unknown> | null {
  const all = isRecord(list) && Array.isArray(list["partners"]) ? list["partners"] : [];
  const found = all.find((p) => isRecord(p) && typeof p["workspace_id"] === "string" && p["workspace_id"].toLowerCase() === workspaceId.toLowerCase());
  return isRecord(found) ? found : null;
}
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
/** What a business's customer helper did lately: counts only, never a conversation's words or a customer's name. */
export type HelperActivity = { conversations_week: number; conversations_month: number; open_cases: number; follow_ups: number };
export function helperActivity(list: unknown, workspaceId: string): HelperActivity | null {
  const a = linkedBusiness(list, workspaceId)?.["activity"];
  if (!isRecord(a)) return null;
  return { conversations_week: count(a["conversations_7d"]), conversations_month: count(a["conversations_30d"]), open_cases: count(a["open_cases"]), follow_ups: count(a["open_follow_ups"]) };
}
/** What this business's co-founder is called on Custard AI. */
export function cofounderName(list: unknown, workspaceId: string): string {
  const e = linkedBusiness(list, workspaceId)?.["executive"];
  const name = isRecord(e) && typeof e["name"] === "string" ? e["name"].replace(/[^\p{L}\p{N} .'-]/gu, "").trim().slice(0, 30) : "";
  return name || "Your business intelligence";
}

/** How long Quarter waits before asking Custard AI again to open a business it could not open. */
export const OPENING_RETRY_MINUTES = 10;
/** A founder who already has a Custard AI account is linked by Custard AI itself, so Quarter re-asks only now and then. */
export const OPENING_WAIT_HOURS = 6;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What Quarter sends Custard AI to open a new founder's own business there (its letter of 21 Dec 2026). Null when
 * the business has no name, no owner email Quarter has confirmed, or has not yet said what it is building: the
 * account is opened on Quarter's word, and the co-founder should know the business before the first hello.
 */
export function openingRequest(b: { id: string; name: unknown; brief: unknown; email: unknown; emailConfirmed: boolean; ownerName?: unknown; mode?: "venture" | "default" }): Record<string, unknown> | null {
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
  const brief = typeof b.brief === "string" ? b.brief.trim().slice(0, 2000) : "";
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!UUID_RE.test(b.id) || name.length < 2 || (!b.mode && brief.length < 2) || !b.emailConfirmed || !/^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/.test(email)) return null;
  const ownerName = typeof b.ownerName === "string" ? b.ownerName.replace(/[^\p{L}\p{N} .'-]/gu, "").trim().slice(0, 80) : "";
  return {
    name, owner: { email, ...(ownerName ? { name: ownerName } : {}) }, external_id: b.id, ...(brief ? { brief } : {}), ...(b.mode ? { mode: b.mode } : {}),
    country: "NG", timezone: "Africa/Lagos", language: "en", websites: ["usequarter.com"], reserve: true,
  };
}

export type Opening =
  | { kind: "opened"; workspace: string; staff: string | null; mode?: "venture" | "default" }
  /** The owner already has their own Custard AI account: Custard AI links it with their agreement, nothing is created. */
  | { kind: "has_account" }
  /** Not opened this time (not switched on yet, busy, or an answer Quarter cannot trust): ask again later. */
  | { kind: "later"; code: string };

/**
 * Reads Custard AI's answer to an opening request. A business counts as opened only when the answer names this
 * very business (`external_id`) and a well-formed workspace; anything else is never saved.
 */
export function readOpening(status: number | null, data: unknown, partnerId: string): Opening {
  const d = isRecord(data) ? data : {};
  const code = typeof d["error"] === "string" ? d["error"].replace(/[^a-z_]/g, "").slice(0, 40) : "";
  if (status === 409 && code === "owner_has_account") return { kind: "has_account" };
  if ((status !== 200 && status !== 201) || d["ok"] !== true) return { kind: "later", code: code || (status === null ? "unreached" : `status_${status}`) };
  const p = isRecord(d["partner"]) ? d["partner"] : {};
  const workspace = typeof p["workspace_id"] === "string" && UUID_RE.test(p["workspace_id"]) ? p["workspace_id"].toLowerCase() : null;
  if (!workspace || p["external_id"] !== partnerId) return { kind: "later", code: "unreadable" };
  const staff = (Array.isArray(d["staff"]) ? d["staff"] : []).find((s) => isRecord(s) && s["role"] === "receptionist" && typeof s["id"] === "string" && UUID_RE.test(s["id"]));
  return { kind: "opened", workspace, staff: isRecord(staff) ? String(staff["id"]).toLowerCase() : null, ...(p["mode"] === "venture" || p["mode"] === "default" ? { mode: p["mode"] } : {}) };
}

/**
 * What Quarter sends Custard AI to ask an owner who already has a Custard AI account to link their business
 * (Custard AI's link requests). Asking links nothing: the owner answers with their own tap in Custard AI. Null
 * for anything but a business of ours with an owner email the sign-in service confirmed.
 */
export function linkRequestBody(b: { id: string; email: unknown; emailConfirmed: boolean }): Record<string, unknown> | null {
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  if (!UUID_RE.test(b.id) || !b.emailConfirmed || !/^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/.test(email)) return null;
  return { owner: { email }, external_id: b.id, websites: ["usequarter.com"], reserve: true };
}

export type LinkAsk =
  /** The owner has been asked (now or earlier) and has not answered yet. */
  | { kind: "asked" }
  /** Custard AI says every business this owner has is already linked to Quarter: read the list. */
  | { kind: "linked" }
  /** Not asked this time (said no lately, not switched on, busy): ask again later. */
  | { kind: "later"; code: string };

/** Reads Custard AI's answer to a link request. Nothing here ever names a business: only the list does. */
export function readLinkAsk(status: number | null, data: unknown): LinkAsk {
  const d = isRecord(data) ? data : {};
  const code = typeof d["error"] === "string" ? d["error"].replace(/[^a-z_]/g, "").slice(0, 40) : "";
  if (status === 409 && code === "already_linked") return { kind: "linked" };
  const request = isRecord(d["request"]) ? d["request"] : {};
  if ((status === 200 || status === 201) && d["ok"] === true && request["status"] === "pending") return { kind: "asked" };
  return { kind: "later", code: code || (status === null ? "unreached" : `status_${status}`) };
}

/**
 * The Custard AI business linked to this Quarter business, read from Custard AI's own list of Quarter's linked
 * businesses: counted only when exactly one entry carries this very business's id as its reference and a
 * well-formed workspace. The helper is its receptionist, else its first customer-facing staff member.
 */
export function linkedPartner(list: unknown, partnerId: string): { workspace: string; staff: string | null; mode: "venture" | "default" | null } | null {
  const rows = isRecord(list) && Array.isArray(list["partners"]) ? list["partners"].filter(isRecord) : [];
  const mine = rows.filter((r) => r["external_id"] === partnerId);
  const one = mine.length === 1 ? mine[0] : undefined;
  const workspace = one && typeof one["workspace_id"] === "string" && UUID_RE.test(one["workspace_id"]) ? one["workspace_id"].toLowerCase() : null;
  if (!one || !workspace) return null;
  const staff = (Array.isArray(one["staff"]) ? one["staff"] : []).filter((x): x is Record<string, unknown> => isRecord(x) && typeof x["id"] === "string" && UUID_RE.test(x["id"]));
  const helper = staff.find((x) => x["role"] === "receptionist") ?? staff[0];
  return { workspace, staff: helper ? String(helper["id"]).toLowerCase() : null, mode: one["mode"] === "venture" || one["mode"] === "default" ? one["mode"] : null };
}
