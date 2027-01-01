/**
 * Quarter's own record of every BVN, NIN and ID document a customer gives, as pure rules. The records are kept
 * for Quarter's protection and for law enforcement (owner, 1 Jan 2027): no business, API answer, alert or log
 * ever carries one, and only Quarter's owner can open a number, with a reason that is written down.
 */
import { z } from "zod";

export const VAULT_KINDS = ["BVN", "NIN", "VNIN", "BVN_USSD", "ID_DOCUMENT"] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];
export const isVaultKind = (v: unknown): v is VaultKind => typeof v === "string" && (VAULT_KINDS as readonly string[]).includes(v);

/** The number as it is kept: no spaces, upper case. Empty when nothing usable was given. */
export const cleanNumber = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, "").toUpperCase().slice(0, 60) : "");
/** The only part of a number a list shows. */
export const last4 = (number: string): string => cleanNumber(number).slice(-4);
/** One BVN is one person whichever way it was checked, so both BVN checks share a family (and both NIN checks). */
export const family = (kind: VaultKind): "BVN" | "NIN" | "ID" => (kind === "BVN" || kind === "BVN_USSD" ? "BVN" : kind === "NIN" || kind === "VNIN" ? "NIN" : "ID");

const word = (v: unknown, max = 160): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** What the bank said about the person behind a confirmed BVN or NIN. Null when it said nothing usable. */
export function bankDetails(data: unknown): Record<string, string> | null {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of ["first_name", "middle_name", "last_name", "phone_number", "date_of_birth", "gender"] as const) { const v = word(d[k]); if (v) out[k] = v; }
  return Object.keys(out).length ? out : null;
}

/** What an ID check said about the person and the document: the kept summary plus the second number on the document. */
export function documentFacts(result: unknown, personalNumber: string | null, outcome: string): Record<string, string> {
  const r = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  const doc = (r["document"] && typeof r["document"] === "object" ? r["document"] : {}) as Record<string, unknown>;
  const out: Record<string, string> = { outcome };
  const put = (k: string, v: unknown) => { const s = word(v); if (s) out[k] = s; };
  put("full_name", r["full_name"]); put("first_name", r["first_name"]); put("last_name", r["last_name"]);
  put("date_of_birth", r["date_of_birth"]); put("nationality", r["nationality"]); put("address", r["address"]);
  put("document_type", doc["type"]); put("issuing_country", doc["issuing_country"]); put("expires_on", doc["expires_on"]);
  put("personal_number", personalNumber);
  return out;
}

/** What a list of records shows: never the number, never what the check returned. */
export function publicRecord(row: any) {
  return {
    id: String(row.id), kind: isVaultKind(row.kind) ? row.kind : ("BVN" as VaultKind), last4: String(row.last4 ?? ""),
    confirmed: row.status === "verified", confirmed_at: typeof row.verified_at === "string" ? row.verified_at : null,
    created_at: String(row.created_at ?? ""), customer_id: row.customer_id ? String(row.customer_id) : null, partner_id: row.partner_id ? String(row.partner_id) : null,
  };
}
export type PublicRecord = ReturnType<typeof publicRecord>;

/** Opening a number needs a reason a person would recognise later. */
export const OpenInput = z.object({ record: z.string().uuid(), reason: z.string().trim().min(4).max(200) });
/** A number the owner is looking for: digits and letters only, long enough to be a real one. */
export const searchNumber = (v: unknown): string | null => { const n = cleanNumber(v); return /^[A-Z0-9]{6,60}$/.test(n) ? n : null; };
