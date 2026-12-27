/**
 * Company documents with I/O: a business's CAC papers are kept in the private `quarter-documents` storage and
 * listed in `quarter_application_documents` (one file per document per business). A file is read only through a
 * short-lived link made for the business's own owner or Quarter's owner; nothing here is ever public.
 */
import { cleanDraft } from "@/lib/quarter-golive";
import { DOC_KINDS, DOC_TYPES, MAX_DOC_BYTES, docName, docType, offeredDocs, type DocKind, type PublicDoc } from "@/lib/quarter-documents";

const BUCKET = "quarter-documents";
const LINK_SECONDS = 300;
type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
const isKind = (v: unknown): v is DocKind => DOC_KINDS.some((k) => k === v);

/** What a business has uploaded, or null when that could not be read (never taken to mean "nothing"). */
export async function listDocuments(sb: any, partnerId: string): Promise<PublicDoc[] | null> {
  const { data, error } = await sb.from("quarter_application_documents").select("kind, name, size, created_at").eq("partner_id", partnerId);
  if (error) return null;
  return ((data ?? []) as any[]).filter((r) => isKind(r.kind)).map((r) => ({ kind: r.kind as DocKind, name: String(r.name), size: Number(r.size ?? 0), uploaded_at: String(r.created_at) }));
}

/** Every listed business's documents in one read, by business. Null when that could not be read. */
export async function documentsOf(sb: any, partnerIds: string[]): Promise<Map<string, PublicDoc[]> | null> {
  const out = new Map<string, PublicDoc[]>();
  if (partnerIds.length === 0) return out;
  const { data, error } = await sb.from("quarter_application_documents").select("partner_id, kind, name, size, created_at").in("partner_id", partnerIds);
  if (error) return null;
  for (const r of (data ?? []) as any[]) {
    if (!isKind(r.kind)) continue;
    const id = String(r.partner_id);
    out.set(id, [...(out.get(id) ?? []), { kind: r.kind, name: String(r.name), size: Number(r.size ?? 0), uploaded_at: String(r.created_at) }]);
  }
  return out;
}

/**
 * Keeps one document, replacing the one of the same kind. Only while the application can still change
 * (being written, sent, or sent back), and only for a document that kind of applicant is asked for.
 */
export async function saveDocument(sb: any, partner: { id: string; status: string }, userId: string, input: { kind: DocKind; name: string; bytes: Uint8Array }) {
  if (partner.status !== "testing") return fail("not_testing", "This business is already live.");
  const { data: app, error } = await sb.from("quarter_applications").select("status, answers").eq("partner_id", partner.id).maybeSingle();
  if (error) return fail("not_saved", "That could not be saved. Try again.");
  if (app && app.status !== "draft" && app.status !== "changes" && app.status !== "submitted") return fail("locked", "Your application has already been decided.");
  const draft = cleanDraft(app?.answers);
  if (!offeredDocs(draft.party, draft.reg_number).includes(input.kind)) return fail("not_asked", "That document isn't needed for your application.");
  if (input.bytes.byteLength === 0) return fail("empty", "That file is empty. Choose another.");
  if (input.bytes.byteLength > MAX_DOC_BYTES) return fail("too_big", "That file is over 10 MB. Choose a smaller one.");
  const mime = docType(input.bytes);
  if (!mime) return fail("wrong_type", "Use a PDF, or a JPG or PNG photo.");
  const path = `${partner.id}/${input.kind}-${crypto.randomUUID()}.${DOC_TYPES[mime]}`;
  const up = await sb.storage.from(BUCKET).upload(path, input.bytes, { contentType: mime, upsert: false });
  if (up.error) return fail("not_saved", "That could not be saved. Try again.");
  const { data: old } = await sb.from("quarter_application_documents").select("path").eq("partner_id", partner.id).eq("kind", input.kind).maybeSingle();
  const now = new Date().toISOString();
  const row = { partner_id: partner.id, kind: input.kind, path, name: docName(input.name), mime, size: input.bytes.byteLength, uploaded_by: userId, created_at: now };
  const { error: failed } = await sb.from("quarter_application_documents").upsert(row, { onConflict: "partner_id,kind" });
  if (failed) {
    // The list is the record: a file it does not name is taken back out.
    try { await sb.storage.from(BUCKET).remove([path]); } catch { /* nothing points at it */ }
    return fail("not_saved", "That could not be saved. Try again.");
  }
  if (typeof old?.path === "string" && old.path !== path) { try { await sb.storage.from(BUCKET).remove([old.path]); } catch { /* the new file is saved either way */ } }
  return { ok: true as const, document: { kind: input.kind, name: row.name, size: row.size, uploaded_at: now } satisfies PublicDoc };
}

/** A link that opens one of this business's documents for a few minutes. */
export async function documentLink(sb: any, partnerId: string, kind: DocKind) {
  const { data, error } = await sb.from("quarter_application_documents").select("path").eq("partner_id", partnerId).eq("kind", kind).maybeSingle();
  if (error || typeof data?.path !== "string" || !data.path.startsWith(`${partnerId}/`)) return fail("not_found", "That document could not be found.");
  const made = await sb.storage.from(BUCKET).createSignedUrl(data.path, LINK_SECONDS);
  const url = made.data?.signedUrl;
  if (made.error || typeof url !== "string") return fail("not_opened", "That document could not be opened. Try again.");
  return { ok: true as const, url };
}
