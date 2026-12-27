/**
 * Quarter's service agreement with I/O: what a business sees before it signs, the signing itself, and the signed
 * copy for the business and for Quarter's owner.
 *
 * The words signed are always built here from the business's own details (`agreementBody`), never taken from the
 * page, and a copy of them is kept with the signature. The database signs once and does the next step in the
 * same breath (`quarter_sign_agreement`): a ready-made product gets its first credit invoice and goes live when it is paid, a built product gets its launch invoice, and a
 * business that is already live just has its agreement recorded. Emails follow and never undo the signing.
 */
import * as React from "react";
import { AGREEMENT_VERSION, Party, QUARTER_SIGNER, Signature, agreementBody, agreementFile, signerOf, type AgreementBody, type AgreementParty, type AgreementSignature, type PartyDraft } from "@/lib/quarter-agreement";
import { QuarterAgreementSignedEmail, QuarterApprovedEmail, approvedSubject, signedSubject } from "@/lib/email-templates/quarter-golive";
import { deliver, sent } from "./credit-email.server";
import { toBase64 } from "./invoice-pdf";
import { agreementPdf, type AgreementDoc } from "./agreement-pdf";
import { ownerAddress } from "./owner-email.server";
import { within } from "./time-box";

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
type Partner = { id: string; name: string; status: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const origin = () => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
const quiet = (what: string, e: unknown) => console.warn(`quarter ${what} email failed`, e instanceof Error ? e.message : "unknown");
const lagos = (iso: unknown, time = false) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "long", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }).format(new Date(typeof iso === "string" ? iso : Date.now()));
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

type QuarterSide = { name: string; title: string; signature: AgreementSignature | null };
/** A drawn signature and nothing else: Quarter's side is never a typed name once its owner has drawn one. */
function drawnMark(value: unknown): AgreementSignature | null {
  const parsed = Signature.safeParse(value);
  return parsed.success && parsed.data.kind === "drawn" ? (parsed.data as AgreementSignature) : null;
}
/** Quarter's side as it was written into a signed agreement. The copy kept with the agreement is the one shown. */
function quarterSide(stored: unknown): QuarterSide {
  const q = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  return { name: str(q["name"]) ?? QUARTER_SIGNER.name, title: str(q["title"]) ?? QUARTER_SIGNER.title, signature: drawnMark(q["signature"]) };
}
/** The signature Quarter's owner saved. `failed` means it could not be read, which is not the same as none. */
async function savedMark(sb: any): Promise<{ failed: boolean; signature: AgreementSignature | null; saved_at: string | null }> {
  const { data, error } = await sb.from("quarter_owner_signature").select("signature, saved_at").maybeSingle();
  if (error) return { failed: true, signature: null, saved_at: null };
  return { failed: false, signature: drawnMark(data?.signature), saved_at: data?.saved_at ? String(data.saved_at) : null };
}

/** Platform owner only: the signature that goes on Quarter's side of every agreement. */
export async function ownerSignature(sb: any) {
  const mark = await savedMark(sb);
  if (mark.failed) return fail("unavailable", "Your signature could not be loaded just now. Try again.");
  return { ok: true as const, name: QUARTER_SIGNER.name, signature: mark.signature, saved_at: mark.signature ? mark.saved_at : null };
}

/** Platform owner only: saves a drawn signature. Agreements already signed keep the copy they were signed with. */
export async function saveOwnerSignature(sb: any, actor: string, input: unknown) {
  const mark = drawnMark(input);
  if (!mark) return fail("no_signature", "Draw your signature in the box first.");
  const { data, error } = await sb.rpc("quarter_save_owner_signature", { p_actor: actor, p_signature: mark });
  if (error || (data as { status?: string } | null)?.status !== "saved") return fail("not_saved", "That could not be saved. Try again.");
  return { ok: true as const, name: QUARTER_SIGNER.name, signature: mark, saved_at: String((data as { saved_at?: string }).saved_at ?? new Date().toISOString()) };
}

/** What a business told Quarter in its application, as the start of its side of the agreement. */
export function partyFromAnswers(answers: unknown): PartyDraft {
  const a = answers && typeof answers === "object" ? (answers as Record<string, unknown>) : {};
  const reg = str(a["reg_number"]), kind = a["party"] === "individual" ? "individual" : a["party"] === "company" || reg ? "company" : undefined;
  const address = [str(a["address_line"]), str(a["city"]), str(a["state"])].filter(Boolean).join(", ");
  const out: PartyDraft = {};
  if (kind) out.kind = kind;
  const name = str(a["legal_name"]);
  if (name) out.legal_name = name;
  if (address) out.address = `${address}, Nigeria`;
  if (kind === "company") {
    if (reg) out.reg_number = reg;
    const signer = str(a["director_name"]);
    if (signer) out.signer_name = signer;
    out.signer_title = "Director";
  }
  return out;
}

/** The signed agreement of a business, for its first screen: its number and when it was signed. Null when unsigned. */
export async function agreementFacts(sb: any, partnerId: string) {
  const { data } = await sb.from("quarter_agreements").select("number, signed_at").eq("partner_id", partnerId).maybeSingle();
  return data ? { number: String(data.number), signed_at: String(data.signed_at) } : null;
}

async function approvedAnswers(sb: any, partnerId: string) {
  const { data } = await sb.from("quarter_applications").select("status, answers").eq("partner_id", partnerId).maybeSingle();
  return data?.status === "approved" ? partyFromAnswers(data.answers) : null;
}

/**
 * The agreement page: signed (with its record), ready to sign, or not open yet. A business in test mode signs
 * only after approval, with the details Quarter reviewed; one that is already live fills its details in here.
 */
export async function agreementView(sb: any, partner: Partner) {
  const { data: row } = await sb.from("quarter_agreements").select("number, signed_at, party, body, signature, quarter_signer").eq("partner_id", partner.id).maybeSingle();
  if (row) {
    const party = Party.safeParse(row.party), drawn = Signature.safeParse(row.signature);
    return { ok: true as const, state: "signed" as const, signature: drawn.success ? (drawn.data as AgreementSignature) : null, number: String(row.number), signed_at: String(row.signed_at), signed_on: lagos(row.signed_at), body: row.body as AgreementBody, signer: party.success ? signerOf(party.data) : { name: partner.name, title: "" }, quarter: quarterSide(row.quarter_signer) };
  }
  const reviewed = await approvedAnswers(sb, partner.id);
  if (partner.status === "testing" && !reviewed) return { ok: true as const, state: "closed" as const };
  const ours = await savedMark(sb);
  // What Quarter reviewed is not retyped here: only who is signing, and in what role.
  return { ok: true as const, state: "open" as const, draft: reviewed ?? {}, locked: partner.status === "testing", quarter: { ...QUARTER_SIGNER, signature: ours.signature } as QuarterSide, version: AGREEMENT_VERSION };
}

async function fingerprint(body: AgreementBody): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(body))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The business's side as it will be written into the agreement: the reviewed details win over anything typed. */
async function partyFor(sb: any, partner: Partner, input: PartyDraft): Promise<AgreementParty | null> {
  const reviewed = partner.status === "testing" ? await approvedAnswers(sb, partner.id) : null;
  if (partner.status === "testing" && !reviewed) return null;
  const merged: PartyDraft = reviewed ? { ...input, ...reviewed, ...(input.signer_name ? { signer_name: input.signer_name } : {}), ...(input.signer_title ? { signer_title: input.signer_title } : {}) } : input;
  const parsed = Party.safeParse(merged);
  return parsed.success ? parsed.data : null;
}

/**
 * Signs the agreement, once. What follows depends on the business: a ready-made product is invoiced for its first credits, a built product
 * gets its invoice, and a business that was already live carries on as it was.
 */
export async function signAgreement(sb: any, partner: Partner, who: { id: string; email: string | null; ip: string | null; agent: string | null }, input: { party: PartyDraft; signature: unknown; agreed: boolean }) {
  if (input.agreed !== true) return fail("not_agreed", "Tick the box to say you agree.");
  const signature = Signature.safeParse(input.signature);
  if (!signature.success) return fail("no_signature", "Sign in the box first.");
  const party = await partyFor(sb, partner, input.party);
  if (!party) return partner.status === "testing" ? fail("details", "Your details are not complete. Check them and try again.") : fail("details", "Fill in your details first.");
  const body = agreementBody(party);
  // Quarter's signature is copied into the agreement now, so changing it later never alters this one.
  const ours = await savedMark(sb);
  if (ours.failed) return fail("not_signed", "That could not be saved. Nothing was signed. Try again.");
  const { data, error } = await sb.rpc("quarter_sign_agreement", {
    p_partner: partner.id, p_user: who.id, p_version: AGREEMENT_VERSION, p_party: party, p_signature: signature.data, p_body: body,
    p_hash: await fingerprint(body), p_quarter: ours.signature ? { ...QUARTER_SIGNER, signature: ours.signature } : QUARTER_SIGNER, p_email: who.email, p_ip: who.ip, p_agent: who.agent,
  });
  if (error || !data || typeof data !== "object") return fail("not_signed", "That could not be saved. Nothing was signed. Try again.");
  const done = data as { status?: string; agreement_id?: string; number?: string; invoice_id?: string };
  switch (done.status) {
    case "not_found": return fail("not_found", "Your business could not be found. Nothing was signed.");
    case "off": return fail("business_off", "This business is switched off. Write to Quarter to turn it back on.");
    case "not_approved": return fail("not_approved", "Your agreement opens once Quarter approves your application.");
    case "product_not_ready": return fail("not_ready", "Your product is still being finished. Try again in a moment.");
    case "invalid": return fail("not_signed", "That could not be saved. Nothing was signed. Try again.");
    case "already": return { ok: true as const, result: "signed" as const, number: String(done.number ?? ""), invoice: null };
  }
  if (!done.agreement_id || (done.status !== "signed" && done.status !== "live" && done.status !== "invoiced")) return fail("not_signed", "That could not be saved. Nothing was signed. Try again.");
  const result: "signed" | "live" | "invoiced" = done.status;
  await emailSigned(sb, partner, done.agreement_id);
  if (done.status === "live") await within((await import("./owner-email.server")).emailOwner(sb, partner.id, "live", origin()), false);
  if (done.status === "invoiced" && done.invoice_id) await (await import("./golive.server")).emailInvoice(sb, partner.id, done.invoice_id);
  return { ok: true as const, result, number: String(done.number ?? ""), invoice: done.status === "invoiced" ? done.invoice_id ?? null : null };
}

/** A signed agreement as the document it prints on. */
function signedDoc(row: any): AgreementDoc {
  const party = Party.safeParse(row.party), signature = Signature.safeParse(row.signature);
  const signer = party.success ? signerOf(party.data) : { name: "", title: "" };
  return {
    number: String(row.number), signedOn: lagos(row.signed_at), body: row.body as AgreementBody,
    quarter: quarterSide(row.quarter_signer),
    you: { ...signer, signature: signature.success ? (signature.data as AgreementSignature) : null },
    record: [
      ["Signed on", `${lagos(row.signed_at, true).replace(",", " at")}, Lagos time`],
      ...(str(row.signer_email) ? [["Signed by", String(row.signer_email)] as [string, string]] : []),
      ...(str(row.ip) ? [["Signed from", String(row.ip)] as [string, string]] : []),
      ["Agreement number", String(row.number)], ["Version", String(row.version)], ["Fingerprint", String(row.body_hash)],
    ],
  };
}

/** The business's own signed agreement as a PDF. */
export async function agreementFileFor(sb: any, partner: Partner) {
  const { data: row } = await sb.from("quarter_agreements").select("*").eq("partner_id", partner.id).maybeSingle();
  if (!row) return fail("not_signed", "There is no signed agreement to download yet.");
  return { ok: true as const, filename: agreementFile(String(row.number)), base64: toBase64(agreementPdf(signedDoc(row))) };
}

/** Platform owner only: every signed agreement, newest first, and the live businesses that have not signed. */
export async function ownerAgreements(sb: any) {
  const [{ data: rows, error }, { data: partners }] = await Promise.all([
    sb.from("quarter_agreements").select("id, partner_id, number, version, party, signer_email, signed_at").order("signed_at", { ascending: false }).order("id", { ascending: false }).limit(200),
    sb.from("rails_partners").select("id, name, status").neq("status", "suspended").order("name", { ascending: true }).limit(500),
  ]);
  if (error) return fail("unavailable", "The agreements could not be loaded just now. Try again.");
  const names = new Map<string, string>((partners ?? []).map((p: any) => [String(p.id), String(p.name)]));
  const signed = new Set<string>((rows ?? []).map((r: any) => String(r.partner_id)));
  return {
    ok: true as const,
    rows: (rows ?? []).map((r: any) => {
      const party = Party.safeParse(r.party);
      return {
        id: String(r.id), partner_id: String(r.partner_id), business: names.get(String(r.partner_id)) ?? "A business", number: String(r.number), signed_at: String(r.signed_at),
        kind: party.success ? party.data.kind : null, legal_name: party.success ? party.data.legal_name : "", signer: party.success ? signerOf(party.data).name : "", email: str(r.signer_email) ?? null,
      };
    }),
    unsigned: (partners ?? []).filter((p: any) => p.status === "active" && !signed.has(String(p.id))).map((p: any) => ({ partner_id: String(p.id), business: String(p.name) })),
  };
}

/** Platform owner only: any signed agreement as a PDF. */
export async function ownerAgreementFile(sb: any, id: string) {
  if (!UUID.test(id)) return fail("not_found", "That agreement could not be found.");
  const { data: row } = await sb.from("quarter_agreements").select("*").eq("id", id).maybeSingle();
  if (!row) return fail("not_found", "That agreement could not be found.");
  return { ok: true as const, filename: agreementFile(String(row.number)), base64: toBase64(agreementPdf(signedDoc(row))) };
}

/** "You're approved", with one button that opens the agreement to sign. Once per decision. */
export async function emailApproved(sb: any, partnerId: string, key: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = `quarter-application-approved-${key}`;
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, url: `${origin()}/dashboard/agreement` };
      return await deliver(owner.to, partnerId, reference, approvedSubject(data), React.createElement(QuarterApprovedEmail, data), "account");
    })(), false);
  } catch (e) { quiet("approval", e); return false; }
}

/** The signed copy goes to the business and to Quarter's owner, once each, with the PDF attached. */
async function emailSigned(sb: any, partner: Partner, agreementId: string): Promise<void> {
  try {
    await within((async () => {
      const { data: row } = await sb.from("quarter_agreements").select("*").eq("id", agreementId).maybeSingle();
      if (!row) return;
      const file = { filename: agreementFile(String(row.number)), content: toBase64(agreementPdf(signedDoc(row))) };
      const [owner, { PARTNER_ALERT_RECIPIENT }] = await Promise.all([ownerAddress(sb, partner.id), import("@/server/balance-alert.server")]);
      const base = { businessName: partner.name, number: String(row.number), signedOn: lagos(row.signed_at) };
      const mine = `quarter-agreement-signed-${agreementId}`, ours = `quarter-agreement-filed-${agreementId}`;
      await Promise.all([
        (async () => {
          if (!owner || (await sent(sb, mine))) return;
          const data = { ...base, url: `${origin()}/dashboard/agreement`, forQuarter: false };
          await deliver(owner.to, partner.id, mine, signedSubject(data), React.createElement(QuarterAgreementSignedEmail, data), "account", [file]);
        })(),
        (async () => {
          if (await sent(sb, ours)) return;
          const data = { ...base, url: `${origin()}/dashboard/businesses?view=agreements`, forQuarter: true };
          await deliver(PARTNER_ALERT_RECIPIENT, partner.id, ours, signedSubject(data), React.createElement(QuarterAgreementSignedEmail, data), "account", [file]);
        })(),
      ]);
    })(), undefined, 10_000);
  } catch (e) { quiet("signed agreement", e); }
}
