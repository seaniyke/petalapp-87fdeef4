/**
 * Identity checks (Didit) and the hosted session a partner opens for a customer. Pure rules, no I/O.
 *
 * A partner opens one session for a customer; the hosted page takes the person through the identity check
 * (ID document, live selfie, sanctions screening and proof of address, as set in the provider workflow).
 * Only an allow-listed summary of the outcome is kept: never an ID number or a picture.
 */
import { z } from "zod";
import { HOSTED_CAPABILITIES } from "./hosted";

export type VerificationStatus = "pending" | "in_review" | "verified" | "declined" | "expired";
export type KycStatus = "unverified" | VerificationStatus;
export type CheckResult = "passed" | "failed" | "review" | "pending" | "not_run";

/** What a session can be opened for. Products join this list as their hosted screens are built. */
export const CAPABILITIES = HOSTED_CAPABILITIES;
/** Runaway guard, not a price: checks one customer may start in a day. */
export const MAX_CHECKS_PER_DAY = 5;

const UNSAFE_SCHEMES = new Set(["http:", "javascript:", "data:", "vbscript:", "file:", "blob:", "about:"]);
/** Where the person goes when they finish: an https page or the partner app's own link scheme. */
export function safeReturnUrl(v: string): boolean {
  try {
    const u = new URL(v);
    if (u.protocol === "https:") return Boolean(u.hostname);
    return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !UNSAFE_SCHEMES.has(u.protocol) && v.includes("://");
  } catch { return false; }
}

export const SessionInput = z.object({
  customer_id: z.string().uuid(),
  capabilities: z.array(z.enum(CAPABILITIES)).min(1).max(10).default(["identity"]),
  return_url: z.string().max(500).refine(safeReturnUrl, "an https address or your app's own link, e.g. myapp://done").optional(),
  expires_in_minutes: z.number().int().min(5).max(1440).default(60),
  /** The level this session should take the customer to. Left out, it is the next one above their own. */
  level: z.union([z.literal(2), z.literal(3)]).optional(),
});

export const ResolveInput = z.object({ status: z.enum(["verified", "declined"]), note: z.string().trim().max(300).optional() });

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");

/** The provider's session status in our words. Anything unknown stays pending: only an explicit approval verifies. */
export function providerStatus(s: unknown): VerificationStatus {
  const v = norm(s);
  if (v === "approved") return "verified";
  if (v === "declined") return "declined";
  if (v === "in review") return "in_review";
  if (v === "abandoned" || v === "expired" || v === "kyc expired") return "expired";
  return "pending";
}
/** The provider bills a check once it reaches a decision. */
export const isDecision = (s: unknown): boolean => ["approved", "declined", "in review"].includes(norm(s));

const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : []);
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 300) : null);
const day = (v: unknown): string | null => {
  const s = text(v);
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) ? s : null;
};

/** One line per kind of check: failed if any part failed, passed only when every part passed. */
export function checkOf(items: unknown): CheckResult {
  const all = list(items).map((x) => norm(x["status"]));
  if (!all.length) return "not_run";
  if (all.includes("declined")) return "failed";
  if (all.includes("in review")) return "review";
  return all.every((s) => s === "approved") ? "passed" : "pending";
}

/** The allow-listed summary kept and shown to the partner. No ID number, picture, or screening detail. */
export function decisionResult(decision: unknown) {
  const d = (decision && typeof decision === "object" ? decision : {}) as Record<string, unknown>;
  const id = list(d["id_verifications"])[0] ?? {};
  const poa = list(d["poa_verifications"])[0] ?? {};
  const first = text(id["first_name"]), last = text(id["last_name"]);
  return {
    first_name: first, last_name: last,
    full_name: text(id["full_name"]) ?? ([first, last].filter(Boolean).join(" ") || null),
    date_of_birth: day(id["date_of_birth"]),
    nationality: text(id["nationality"]),
    document: { type: text(id["document_type"]), issuing_country: text(id["issuing_state"]), expires_on: day(id["expiration_date"]) },
    address: text(poa["poa_formatted_address"]) ?? text(poa["poa_address"]) ?? text(poa["formatted_address"]) ?? text(poa["address"]) ?? text(id["formatted_address"]) ?? text(id["address"]),
    checks: {
      document: checkOf(d["id_verifications"]), liveness: checkOf(d["liveness_checks"]), face_match: checkOf(d["face_matches"]),
      sanctions: checkOf(d["aml_screenings"]), address: checkOf(d["poa_verifications"]), records: checkOf(d["database_validations"]),
    },
  };
}

/** What identifies the document, for hashing only (so one document can be spotted on two customers). */
export function documentKey(decision: unknown): string | null {
  const id = list((decision as Record<string, unknown> | null)?.["id_verifications"])[0] ?? {};
  const n = text(id["document_number"]) ?? text(id["personal_number"]);
  return n ? `${text(id["issuing_state"]) ?? ""}:${n.replace(/\s+/g, "").toUpperCase()}` : null;
}

type Person = { first_name?: string | null; last_name?: string | null };

const words = (v: unknown): string[] => String(v ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 1);
/**
 * Stricter than the bank-account name check: the document must carry every word of the customer's family
 * name and at least one of their given names. Two matching given names never stand in for a surname.
 */
export function sameIdentityName(c: Person, documentName: unknown): boolean {
  const doc = new Set(words(documentName)), given = words(c.first_name), family = words(c.last_name);
  if (!given.length || !family.length || !doc.size) return false;
  return family.every((w) => doc.has(w)) && given.some((w) => doc.has(w));
}

/**
 * The outcome of a check for this customer. An approval counts only when the name on the document is the
 * customer's own; an approved check in another name (or with no readable name) waits for the owner's review.
 */
export function outcome(customer: Person, decision: unknown) {
  const result = decisionResult(decision);
  let status = providerStatus((decision as Record<string, unknown> | null)?.["status"]);
  let reason: string | null = null;
  // An address-only check has no ID in it: the name printed on the bill or statement is the one compared.
  const shown = result.full_name ?? text(list((decision as Record<string, unknown> | null)?.["poa_verifications"])[0]?.["name_on_document"]);
  const name_match = shown ? sameIdentityName(customer, shown) : null;
  if (status === "verified" && name_match !== true) { status = "in_review"; reason = name_match === false ? "name_mismatch" : "name_unreadable"; }
  return { status, reason, name_match, result };
}

/**
 * The customer's identity status after one of their checks changes. A verified customer stays verified when a
 * different, later check is abandoned or declined; they lose it only when the check that verified them lapses.
 */
export function customerKyc(current: unknown, previousRowStatus: unknown, next: VerificationStatus): KycStatus | null {
  if (next === "verified") return "verified";
  if (current === "verified" && previousRowStatus !== "verified") return null;
  return next;
}

/** A check that a newer session replaced only moves again on a real decision. */
export function mayApply(row: { status?: unknown; reason?: unknown }, next: VerificationStatus): boolean {
  if (typeof row.reason === "string" && row.reason.startsWith("owner_")) return false; // settled by the owner
  if (row.reason === "superseded") return next === "verified" || next === "declined" || next === "in_review";
  return true;
}

export function diditSessionPayload(verificationId: string, c: Person, workflowId: string, callback: string) {
  const expected = { ...(text(c.first_name) ? { first_name: text(c.first_name) } : {}), ...(text(c.last_name) ? { last_name: text(c.last_name) } : {}) };
  return { workflow_id: workflowId, vendor_data: verificationId, callback, ...(Object.keys(expected).length ? { expected_details: expected } : {}) };
}

/** Provider alerts older or newer than five minutes are refused. */
export const freshTimestamp = (header: string | null, nowMs: number): boolean => {
  const t = Number(header);
  return Number.isFinite(t) && t > 0 && Math.abs(nowMs / 1000 - t) <= 300;
};

export function publicVerification(v: any) {
  return v ? {
    id: v.id, status: v.status as VerificationStatus, reason: v.reason ?? null, name_match: v.name_match ?? null,
    result: v.status === "pending" ? null : (v.result ?? null), created_at: v.created_at, decided_at: v.decided_at ?? null,
  } : null;
}

const link = (v: unknown): string | null => (typeof v === "string" && /^https:\/\/[^\s]{1,2000}$/.test(v.trim()) ? v.trim() : null);
export type DocumentDetails = {
  number: string | null; personal_number: string | null;
  images: { front: string | null; back: string | null; portrait: string | null; selfie: string | null };
};
/**
 * The ID number and the provider's short-lived picture links for a check. Never stored: it is read from the
 * provider each time, and handed only to a business the owner switched `identity_details` on for.
 */
export function documentDetails(decision: unknown): DocumentDetails | null {
  const d = (decision && typeof decision === "object" ? decision : {}) as Record<string, unknown>;
  const id = list(d["id_verifications"])[0];
  if (!id) return null;
  const live = list(d["liveness_checks"])[0] ?? {}, face = list(d["face_matches"])[0] ?? {};
  const code = (v: unknown) => text(v)?.replace(/\s+/g, "").toUpperCase().slice(0, 60) ?? null;
  return {
    number: code(id["document_number"]), personal_number: code(id["personal_number"]),
    images: {
      front: link(id["full_front_image"]) ?? link(id["front_image"]), back: link(id["full_back_image"]) ?? link(id["back_image"]),
      portrait: link(id["portrait_image"]), selfie: link(live["reference_image"]) ?? link(face["target_image"]),
    },
  };
}

/** Who the document says the person is, from the kept summary: what every business may know about its own customer. */
function personOf(result: any) {
  if (!result || typeof result !== "object") return null;
  return {
    first_name: result.first_name ?? null, last_name: result.last_name ?? null, full_name: result.full_name ?? null,
    date_of_birth: result.date_of_birth ?? null, nationality: result.nationality ?? null,
    document: { type: result.document?.type ?? null, issuing_country: result.document?.issuing_country ?? null, expires_on: result.document?.expires_on ?? null },
  };
}

/** The alert a partner receives when a check reaches an outcome; nothing is sent while it is still pending. */
export function identityEvent(v: any, level?: number | null, details?: DocumentDetails | null) {
  if (!v || v.status === "pending") return null;
  return { type: `identity.${v.status}`, event_id: `${v.id}:${v.status}`, data: { verification_id: v.id, customer_id: v.customer_id, status: v.status, reason: v.reason ?? null, name_match: v.name_match ?? null, checks: v.result?.checks ?? null, person: personOf(v.result), decided_at: v.decided_at ?? null, ...(v.target_level ? { target_level: v.target_level } : {}), ...(typeof level === "number" ? { level } : {}), ...(details ? { document_details: details } : {}) } };
}

export type HostedState = "verify" | "in_review" | "verified" | "declined" | "expired" | "unavailable";
/** What the hosted page shows for a session. `done` is whether everything the session was opened for is held. */
export function hostedState(session: { expires_at: string } | null, done: boolean, v: { status?: unknown; provider_url?: unknown } | null, nowMs: number): HostedState {
  if (!session || Date.parse(session.expires_at) <= nowMs) return "expired";
  if (done) return "verified";
  if (!v) return "unavailable";
  if (v.status === "in_review") return "in_review";
  if (v.status === "declined") return "declined";
  if (v.status === "pending" && typeof v.provider_url === "string" && v.provider_url.startsWith("https://")) return "verify";
  return "unavailable";
}
