/**
 * Quarter's own record of identity numbers, with I/O. A number is sealed with `QUARTER_IDENTITY_VAULT_SECRET`
 * before it is written and is never sealed with a stand-in: with no secret, nothing is kept and the caller is
 * told so. Rows live in private `rails_identity_vault`, which the database never lets anyone delete or rewrite.
 */
import { LIST_PAGE } from "@/lib/paging";
import { bankDetails, cleanNumber, documentFacts, family, isVaultKind, last4, publicRecord, searchNumber, type VaultKind } from "./identity-vault";

const enc = new TextEncoder();
const toB64 = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
const fromB64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function keys(): Promise<{ aes: CryptoKey; mac: CryptoKey } | null> {
  const secret = process.env["QUARTER_IDENTITY_VAULT_SECRET"];
  if (!secret || secret.length < 32) return null;
  const part = (label: string) => crypto.subtle.digest("SHA-256", enc.encode(`${label}:${secret}`));
  return {
    aes: await crypto.subtle.importKey("raw", await part("seal"), "AES-GCM", false, ["encrypt", "decrypt"]),
    mac: await crypto.subtle.importKey("raw", await part("mac"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]),
  };
}
export async function sealText(text: string): Promise<string | null> {
  const k = await keys();
  if (!k) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `iv1:${toB64(iv)}:${toB64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k.aes, enc.encode(text))))}`;
}
export async function unsealText(sealed: unknown): Promise<string | null> {
  if (typeof sealed !== "string") return null;
  const [v, iv, ct] = sealed.split(":");
  const k = await keys();
  if (v !== "iv1" || !iv || !ct || !k) return null;
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) }, k.aes, fromB64(ct))); } catch { return null; }
}
/** A keyed fingerprint of a number, so the same BVN can be found again without reading any record. */
export async function numberMac(kind: VaultKind, number: string): Promise<string | null> {
  const k = await keys();
  if (!k) return null;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k.mac, enc.encode(`${family(kind)}:${cleanNumber(number)}`)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Said in the server log when a record could not be kept. Never the number. */
const missed = (where: string, partner: unknown, why: string) => console.error("[rails] identity_vault_not_kept", JSON.stringify({ where, partner: partner ?? null, why }));

type Keep = { partner_id: string; kind: VaultKind; number: string; customer_id?: string | null; identity_id?: string | null; verification_id?: string | null; verified?: boolean; details?: Record<string, string> | null };
async function insert(sb: any, k: Keep): Promise<string | null> {
  const number = cleanNumber(k.number);
  if (!number) return null;
  const [sealed, mac, details] = await Promise.all([sealText(number), numberMac(k.kind, number), k.details ? sealText(JSON.stringify(k.details)) : Promise.resolve(null)]);
  if (!sealed || !mac || (k.details && !details)) return null;
  const { data, error } = await sb.from("rails_identity_vault").insert({
    partner_id: k.partner_id, customer_id: k.customer_id ?? null, identity_id: k.identity_id ?? null, verification_id: k.verification_id ?? null,
    kind: k.kind, number_sealed: sealed, number_mac: mac, last4: last4(number), details_sealed: details,
    status: k.verified ? "verified" : "unverified", verified_at: k.verified ? new Date().toISOString() : null,
  }).select("id").maybeSingle();
  return error || !data?.id ? null : String(data.id);
}

/**
 * Keeps a number the moment it is given, before any bank is asked about it, as not yet confirmed. Null means it
 * was NOT kept: the caller must stop, so a number never reaches a bank without Quarter holding it.
 */
export async function keepIdentity(sb: any, k: { partner_id: string; kind: VaultKind; number: string; customer_id?: string | null }): Promise<string | null> {
  try {
    const id = await insert(sb, k);
    if (!id) missed("keep", k.partner_id, "not_written");
    return id;
  } catch { missed("keep", k.partner_id, "threw"); return null; }
}

/** Ties a kept number to the bank's own reference for the check it started. */
export async function attachCheck(sb: any, recordId: string, identityId: string): Promise<void> {
  try {
    const { error } = await sb.from("rails_identity_vault").update({ identity_id: identityId }).eq("id", recordId).is("identity_id", null);
    if (error) missed("attach", null, "not_written");
  } catch { missed("attach", null, "threw"); }
}

/**
 * What became of a bank check: who the customer is, and whether the bank confirmed the number. It never fails
 * the step it follows (the account is already open by then). A check made before records were kept is written
 * now, when the number is to hand.
 */
export async function recordCheckOutcome(sb: any, o: { partner_id: string; identity_id: string; kind?: string | undefined; number?: string | undefined; customer_id?: string | null | undefined; verified?: boolean | undefined; details?: unknown }): Promise<void> {
  try {
    const details = bankDetails(o.details);
    const { data: row, error } = await sb.from("rails_identity_vault").select("id, status, customer_id").eq("partner_id", o.partner_id).eq("identity_id", o.identity_id).maybeSingle();
    if (error) { missed("outcome", o.partner_id, "not_read"); return; }
    if (!row) {
      if (!o.number || !isVaultKind(o.kind)) return;
      if (!(await insert(sb, { partner_id: o.partner_id, kind: o.kind, number: o.number, identity_id: o.identity_id, customer_id: o.customer_id ?? null, verified: o.verified === true, details }))) missed("outcome", o.partner_id, "not_written");
      return;
    }
    const patch: Record<string, unknown> = {};
    if (o.customer_id && !row.customer_id) patch["customer_id"] = o.customer_id;
    if (o.verified === true && row.status !== "verified") { patch["status"] = "verified"; patch["verified_at"] = new Date().toISOString(); }
    if (details) { const sealed = await sealText(JSON.stringify(details)); if (sealed) patch["details_sealed"] = sealed; }
    if (Object.keys(patch).length === 0) return;
    const { error: failed } = await sb.from("rails_identity_vault").update(patch).eq("id", row.id);
    if (failed) missed("outcome", o.partner_id, "not_written");
  } catch { missed("outcome", o.partner_id, "threw"); }
}

/**
 * Keeps the document an ID check read: its number, who it names and how the check ended. One record per check;
 * a later look only confirms it. Never fails the check it follows.
 */
export async function keepDocument(sb: any, check: { id: string; partner_id: string; customer_id: string }, doc: { number: string | null; personal_number: string | null } | null, result: unknown, outcome: string): Promise<void> {
  try {
    const number = cleanNumber(doc?.number) || cleanNumber(doc?.personal_number);
    if (!number) return;
    const verified = outcome === "verified";
    const { data: row, error } = await sb.from("rails_identity_vault").select("id, status").eq("verification_id", check.id).maybeSingle();
    if (error) { missed("document", check.partner_id, "not_read"); return; }
    if (!row) {
      const id = await insert(sb, { partner_id: check.partner_id, customer_id: check.customer_id, verification_id: check.id, kind: "ID_DOCUMENT", number, verified, details: documentFacts(result, doc?.personal_number ?? null, outcome) });
      if (!id) missed("document", check.partner_id, "not_written");
      return;
    }
    if (verified && row.status !== "verified") await confirmDocument(sb, check.id);
  } catch { missed("document", check.partner_id, "threw"); }
}
/** Marks a check's kept document confirmed (the provider passed it, or Quarter's owner approved it by hand). */
export async function confirmDocument(sb: any, verificationId: string): Promise<void> {
  try {
    await sb.from("rails_identity_vault").update({ status: "verified", verified_at: new Date().toISOString() }).eq("verification_id", verificationId).neq("status", "verified");
  } catch { missed("document", null, "threw"); }
}

const COLUMNS = "id, partner_id, customer_id, kind, last4, status, verified_at, created_at";
async function named(sb: any, rows: any[]) {
  const partners = [...new Set(rows.map((r) => r.partner_id).filter(Boolean))], customers = [...new Set(rows.map((r) => r.customer_id).filter(Boolean))];
  const [p, c] = await Promise.all([
    partners.length ? sb.from("rails_partners").select("id, name").in("id", partners) : { data: [] },
    customers.length ? sb.from("rails_customers").select("id, first_name, last_name, company_name").in("id", customers) : { data: [] },
  ]);
  const business = new Map<string, string>((p.data ?? []).map((r: any) => [String(r.id), String(r.name)]));
  const person = new Map<string, string>((c.data ?? []).map((r: any) => [String(r.id), r.company_name ? String(r.company_name) : [r.first_name, r.last_name].filter(Boolean).join(" ") || "No name"]));
  return rows.map((r) => ({ ...publicRecord(r), business: business.get(String(r.partner_id)) ?? null, customer: r.customer_id ? person.get(String(r.customer_id)) ?? null : null }));
}

/** Quarter's owner only: a customer's kept records, or every record of one number, a page at a time. No numbers. */
export async function listRecords(sb: any, actor: string, input: { customer?: string | undefined; number?: string | undefined; page?: number | undefined }) {
  const page = Math.max(1, Math.floor(input.page ?? 1)), from = (page - 1) * LIST_PAGE;
  let query = sb.from("rails_identity_vault").select(COLUMNS, { count: "exact" });
  if (input.customer) query = query.eq("customer_id", input.customer);
  else {
    const number = searchNumber(input.number);
    if (!number) return { ok: false as const, code: "invalid", rows: [], total: 0, page };
    const macs = (await Promise.all((["BVN", "NIN", "ID_DOCUMENT"] as const).map((k) => numberMac(k, number)))).filter((m): m is string => Boolean(m));
    if (macs.length === 0) return { ok: false as const, code: "not_read", rows: [], total: 0, page };
    query = query.in("number_mac", macs);
    // A search is written down too, without the number that was looked for.
    try { await sb.from("quarter_owner_actions").insert({ actor_user_id: actor, action: "identity_search", detail: { ending: last4(number) } }); } catch { /* the search still runs */ }
  }
  const { data, count, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + LIST_PAGE - 1);
  if (error) return { ok: false as const, code: "not_read", rows: [], total: 0, page };
  return { ok: true as const, rows: await named(sb, data ?? []), total: typeof count === "number" ? count : 0, page };
}

/**
 * Quarter's owner only: opens one record's number and what its check returned. Who opened it and why is written
 * down first; when that cannot be written, nothing is opened.
 */
export async function openRecord(sb: any, actor: string, recordId: string, reason: string) {
  const fail = (code: string, message: string) => ({ ok: false as const, code, message });
  const { data: row, error } = await sb.from("rails_identity_vault").select("id, partner_id, customer_id, kind, number_sealed, details_sealed").eq("id", recordId).maybeSingle();
  if (error) return fail("not_read", "That record could not be read. Try again.");
  if (!row) return fail("not_found", "That record no longer exists.");
  const { error: unlogged } = await sb.from("rails_identity_access_log").insert({ record_id: row.id, actor_user_id: actor, customer_id: row.customer_id ?? null, reason: reason.trim() });
  if (unlogged) return fail("not_logged", "This could not be written down, so the number stays closed. Try again.");
  try { await sb.from("quarter_owner_actions").insert({ actor_user_id: actor, action: "identity_opened", partner_id: row.partner_id ?? null, customer_id: row.customer_id ?? null, detail: { record: row.id, kind: row.kind } }); } catch { /* the access log above is the record */ }
  const number = await unsealText(row.number_sealed);
  if (!number) return fail("not_opened", "This record could not be opened with Quarter's key. Nothing was shown.");
  let details: Record<string, string> = {};
  const text = row.details_sealed ? await unsealText(row.details_sealed) : null;
  if (text) { try { const parsed = JSON.parse(text); if (parsed && typeof parsed === "object") for (const [k, v] of Object.entries(parsed)) if (typeof v === "string") details[k] = v; } catch { details = {}; } }
  return { ok: true as const, number, details };
}
