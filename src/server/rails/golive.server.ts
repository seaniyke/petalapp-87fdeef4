/**
 * Going live and invoices with I/O: a business's application, Quarter's review of it, and every invoice Quarter
 * issues (a built product's launch, an own domain name, credits), each paid by bank transfer only.
 * Approval only opens the agreement for signing (agreement.server.ts); going live or the invoice follows the signature.
 * The database decides an application (`quarter_decide_application`) in one step, and an invoice is paid only by
 * the bank transfer tied to it (`confirm_rails_credit_topup`), so a double tap or two people at once can never
 * approve twice, charge twice, or open real money without the payment. Emails follow and never undo the step they follow.
 */
import { LIST_PAGE } from "@/lib/paging";
import * as React from "react";
import { Answers, REVIEW_HOURS, approvalOutcome, asksDomain, cleanDraft, type GoLiveStatus } from "@/lib/quarter-golive";
import { publicConsolePartner } from "./console";
import { DOC_WORDS, missingDocs } from "@/lib/quarter-documents";
import { documentsOf, listDocuments } from "./documents.server";
import { modulesOn, standardPrice, standardPriced } from "@/lib/quarter-product-price";
import { DOMAIN_PRICE_USD, invoiceFile, invoiceKind, invoiceLine, paidWords, usd, type InvoiceKind } from "@/lib/quarter-invoice";
import { QuarterApplicationReceivedEmail, QuarterApplicationReplyEmail, receivedSubject, replySubject } from "@/lib/email-templates/quarter-golive";
import { QuarterInvoiceEmail, QuarterInvoicePaidEmail, invoiceSubject } from "@/lib/email-templates/quarter-invoice";
import { QuarterGoLiveEmail, goLiveSubject } from "@/lib/email-templates/quarter-account";
import { lagosDate } from "./credit-alert";
import { deliver, sent } from "./credit-email.server";
import { TopupInput, publicTopup, resumable } from "./credit-topup";
import { invoicePdf, toBase64, type InvoiceDoc } from "./invoice-pdf";
import { ownerAddress } from "./owner-email.server";
import { within } from "./time-box";

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const origin = () => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
const quiet = (what: string, e: unknown) => console.warn(`quarter ${what} email failed`, e instanceof Error ? e.message : "unknown");
const day = (iso: unknown) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "long", year: "numeric" }).format(new Date(typeof iso === "string" ? iso : Date.now()));
/** Where an invoice is paid: the one link the email, the PDF and the dashboard all use. */
export const payUrl = (invoiceId: string) => `${origin()}/dashboard/pay?invoice=${invoiceId}`;

type Partner = { id: string; name: string; status: string; brief?: string | null };
const STATUS = (s: unknown): GoLiveStatus | "none" => (s === "draft" || s === "submitted" || s === "changes" || s === "approved" || s === "declined" ? s : "none");

export function publicInvoice(row: any) {
  const kind = invoiceKind(row.kind);
  return {
    id: String(row.id), number: String(row.number), kind, description: invoiceLine(kind, row.amount_usd, row.description).title,
    amount_usd: Number(row.amount_usd ?? 0).toFixed(2), status: row.status === "paid" ? ("paid" as const) : row.status === "void" ? ("void" as const) : ("open" as const),
    issued_at: String(row.issued_at ?? ""), paid_at: typeof row.paid_at === "string" ? row.paid_at : null, went_live: row.went_live === true,
  };
}
export type PublicInvoice = ReturnType<typeof publicInvoice>;

/** One invoice of this business by id, or (with no id) the one it has to pay: an open launch or domain invoice first. */
async function latestInvoice(sb: any, partnerId: string, id?: string | null) {
  let q = sb.from("quarter_invoices").select("*").eq("partner_id", partnerId).neq("status", "void");
  if (id) { if (!UUID.test(id)) return null; q = q.eq("id", id); } else q = q.or("kind.neq.credit,ref.like.golive:*").order("status", { ascending: true });
  const { data } = await q.order("issued_at", { ascending: false }).limit(1).maybeSingle();
  return data ?? null;
}

/** Where a business's go-live stands, for its first screen: the review, Quarter's note, and its invoice. */
export async function goLiveFacts(sb: any, partnerId: string) {
  const [{ data: app }, invoice, { data: signed }] = await Promise.all([
    sb.from("quarter_applications").select("status, note, submitted_at, answers").eq("partner_id", partnerId).maybeSingle(),
    // What stands between an approved business and going live: a built product's launch, or its first credits.
    sb.from("quarter_invoices").select("*").eq("partner_id", partnerId).or("kind.eq.launch,ref.like.golive:*").neq("status", "void").order("issued_at", { ascending: false }).limit(1).maybeSingle().then((r: any) => r.data ?? null),
    sb.from("quarter_agreements").select("number, signed_at").eq("partner_id", partnerId).maybeSingle(),
  ]);
  // A company still being reviewed is told when its papers are missing, so it can add them from its dashboard.
  let documents_missing = 0;
  if (app && (app.status === "submitted" || app.status === "changes")) {
    const draft = cleanDraft(app.answers), have = draft.party === "company" ? await listDocuments(sb, partnerId) : [];
    documents_missing = have ? missingDocs(draft.party, draft.reg_number, have.map((d) => d.kind)).length : 0;
  }
  return {
    documents_missing,
    // The agreement a business signs after approval, or from its first screen when it was already live.
    agreement: signed ? { number: String(signed.number), signed_at: String(signed.signed_at) } : null,
    status: STATUS(app?.status), note: typeof app?.note === "string" ? app.note : null,
    submitted_at: typeof app?.submitted_at === "string" ? app.submitted_at : null,
    invoice: invoice ? publicInvoice(invoice) : null,
  };
}

/** The application as its owner fills it in: what was typed so far, with what the business already told Quarter filled in. */
export async function applicationOf(sb: any, partner: Partner) {
  const { data } = await sb.from("quarter_applications").select("status, answers, note, submitted_at").eq("partner_id", partner.id).maybeSingle();
  const draft = cleanDraft(data?.answers);
  if (!draft.about && partner.brief && partner.brief.length >= 10) draft.about = partner.brief.slice(0, 600);
  const documents = await listDocuments(sb, partner.id);
  if (!documents) return fail("not_read", "Your application could not be loaded. Refresh to try again.");
  // A built product's launch includes its own domain name; a ready-made app pays for one once.
  const { data: product } = await sb.from("quarter_products").select("id").eq("partner_id", partner.id).maybeSingle();
  // Buying a name is offered only while the seller answers; an application already in is not asked again.
  const open = !data?.status || data.status === "draft" || data.status === "changes";
  const can_buy = open ? await (await import("./domain-order.server")).sellerAnswers() : false;
  return { ok: true as const, documents, built: Boolean(product), domain_step: asksDomain(publicConsolePartner(partner).path), can_buy, domain_fee: usd(DOMAIN_PRICE_USD), status: STATUS(data?.status), answers: draft, note: typeof data?.note === "string" ? data.note : null, submitted_at: typeof data?.submitted_at === "string" ? data.submitted_at : null, hours: REVIEW_HOURS };
}

/** Keeps what was typed so far. An application already with Quarter, or already decided, is not changed. */
export async function saveDraft(sb: any, partner: Partner, input: unknown) {
  if (partner.status !== "testing") return fail("not_testing", "This business is already live.");
  const answers = cleanDraft(input), now = new Date().toISOString();
  const { data: cur, error } = await sb.from("quarter_applications").select("id, status").eq("partner_id", partner.id).maybeSingle();
  if (error) return fail("not_saved", "That could not be saved. Try again.");
  if (cur && cur.status !== "draft" && cur.status !== "changes") return fail("locked", "Your application is already with Quarter.");
  const { error: failed } = cur
    ? await sb.from("quarter_applications").update({ answers, updated_at: now }).eq("id", cur.id).in("status", ["draft", "changes"])
    : await sb.from("quarter_applications").insert({ partner_id: partner.id, answers });
  // Two tabs opening the first draft at once: the other one's row is there now, so the next save lands on it.
  if (failed && String(failed.code) !== "23505") return fail("not_saved", "That could not be saved. Try again.");
  return { ok: true as const };
}

/** Sends the application to Quarter. Every answer must be complete; sending twice changes nothing. */
export async function submitApplication(sb: any, partner: Partner, input: unknown) {
  if (partner.status !== "testing") return fail("not_testing", "This business is already live.");
  // A business with its own product is never asked for a domain name, whatever the page sends.
  const typed = cleanDraft(input);
  if (!asksDomain(publicConsolePartner(partner).path)) { typed.domain_way = "later"; delete typed.domain; }
  const parsed = Answers.safeParse(typed);
  if (!parsed.success) return fail("incomplete", "Some answers are missing. Go back and fill them in.");
  // A company sends its CAC papers with its answers; a person with no company is asked for none.
  if (parsed.data.party === "company") {
    const have = await listDocuments(sb, partner.id);
    if (!have) return fail("not_sent", "That could not be sent. Try again.");
    if (missingDocs("company", parsed.data.reg_number, have.map((d) => d.kind)).length) return fail("documents", "Add your company documents first.");
  }
  const now = new Date().toISOString();
  const { data: cur, error } = await sb.from("quarter_applications").select("id, status, submitted_at").eq("partner_id", partner.id).maybeSingle();
  if (error) return fail("not_sent", "That could not be sent. Try again.");
  if (cur?.status === "submitted") return { ok: true as const, submitted_at: String(cur.submitted_at ?? now), hours: REVIEW_HOURS };
  if (cur && cur.status !== "draft" && cur.status !== "changes") return fail("locked", "Your application has already been decided.");
  const row = { answers: parsed.data, status: "submitted", submitted_at: now, note: null, updated_at: now };
  const { data: saved, error: failed } = cur
    ? await sb.from("quarter_applications").update(row).eq("id", cur.id).in("status", ["draft", "changes"]).select("id").maybeSingle()
    : await sb.from("quarter_applications").insert({ partner_id: partner.id, ...row }).select("id").maybeSingle();
  if (failed || !saved) return fail("not_sent", "That could not be sent. Try again.");
  await sb.from("rails_partners").update({ go_live_requested_at: now, updated_at: now }).eq("id", partner.id).eq("status", "testing");
  await Promise.all([emailReceived(sb, partner.id, String(saved.id), now), emailQuarter(sb, partner, String(saved.id), now)]);
  return { ok: true as const, submitted_at: now, hours: REVIEW_HOURS };
}

async function emailReceived(sb: any, partnerId: string, appId: string, at: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = `quarter-application-received-${appId}-${Date.parse(at)}`;
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, hours: REVIEW_HOURS, url: `${origin()}/dashboard` };
      return await deliver(owner.to, partnerId, reference, receivedSubject(data), React.createElement(QuarterApplicationReceivedEmail, data), "account");
    })(), false);
  } catch (e) { quiet("application", e); return false; }
}

/** Quarter's own owner hears about each application once, whether or not they are watching the dashboard. */
async function emailQuarter(sb: any, partner: Partner, appId: string, at: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = `quarter-application-new-${appId}-${Date.parse(at)}`;
      if (await sent(sb, reference)) return false;
      const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
      const data = { businessName: partner.name, askedAt: lagosDate(at), url: `${origin()}/dashboard/businesses?view=applications` };
      return await deliver(PARTNER_ALERT_RECIPIENT, partner.id, reference, goLiveSubject(data), React.createElement(QuarterGoLiveEmail, data), "account");
    })(), false);
  } catch (e) { quiet("application notice", e); return false; }
}

/** Platform owner only: every application waiting for a decision, then the latest decided ones. */
export async function listApplications(sb: any) {
  const [{ data: waiting, error }, { data: decided }] = await Promise.all([
    sb.from("quarter_applications").select("*").eq("status", "submitted").order("submitted_at", { ascending: true }).limit(100),
    sb.from("quarter_applications").select("*").in("status", ["approved", "changes", "declined"]).order("decided_at", { ascending: false }).limit(20),
  ]);
  if (error) return fail("not_read", "The applications could not be loaded. Refresh to try again.");
  const rows: any[] = [...(waiting ?? []), ...(decided ?? [])];
  const ids = rows.map((r) => r.partner_id);
  if (ids.length === 0) return { ok: true as const, rows: [] };
  const [{ data: partners }, { data: products }, { data: invoices }] = await Promise.all([
    sb.from("rails_partners").select("id, name, status, parts, product_type, start_path, launch_paid_at").in("id", ids),
    sb.from("quarter_products").select("partner_id, state, price_usd, paid_at, url").in("partner_id", ids),
    sb.from("quarter_invoices").select("*").in("partner_id", ids).eq("kind", "launch").neq("status", "void"),
  ]);
  const documents = await documentsOf(sb, ids);
  const { data: programs } = await sb.from("rails_reward_programs").select("partner_id, enabled").in("partner_id", ids);
  // What approving leads to: Launch and Build pay the standard price for what is switched on; anyone else goes live on first credits.
  const outcomeFor = (partner: any, product: any) => {
    const first = approvalOutcome(product);
    if (first.kind === "wait" || !partner || partner.launch_paid_at || (product && product.paid_at)) return first;
    if (!product && !standardPriced(partner.start_path)) return first;
    const rewards = (programs ?? []).some((r: any) => r.partner_id === partner.id && r.enabled === true);
    return { kind: "invoice" as const, amount: standardPrice(modulesOn({ parts: partner.parts, rewards }), partner.product_type) };
  };
  if (!documents) return fail("not_read", "The applications could not be loaded. Refresh to try again.");
  const owners = await Promise.all((waiting ?? []).map((r: any) => ownerAddress(sb, r.partner_id).then((o) => o?.to ?? null, () => null)));
  return {
    ok: true as const,
    rows: rows.map((r, i) => {
      const partner = (partners ?? []).find((p: any) => p.id === r.partner_id), product = (products ?? []).find((p: any) => p.partner_id === r.partner_id) ?? null;
      const invoice = (invoices ?? []).find((v: any) => v.partner_id === r.partner_id) ?? null;
      const answers = cleanDraft(r.answers), docs = documents.get(String(r.partner_id)) ?? [];
      return {
        documents: docs, missing: missingDocs(answers.party, answers.reg_number, docs.map((d) => d.kind)).map((k) => DOC_WORDS[k].name),
        partner_id: String(r.partner_id), business: String(partner?.name ?? "A business"), business_status: String(partner?.status ?? ""),
        status: STATUS(r.status), answers: cleanDraft(r.answers), note: typeof r.note === "string" ? r.note : null,
        submitted_at: typeof r.submitted_at === "string" ? r.submitted_at : null, decided_at: typeof r.decided_at === "string" ? r.decided_at : null,
        owner_email: i < owners.length ? owners[i] ?? null : null, outcome: outcomeFor(partner, product),
        product_url: typeof product?.url === "string" ? product.url : null, invoice: invoice ? publicInvoice(invoice) : null,
      };
    }),
  };
}

/** Platform owner only: approves an application, asks for more, or declines it, then tells the business. */
export async function decideApplication(sb: any, actor: string, partnerId: string, input: { decision: "approved" | "changes" | "declined"; share?: number | undefined; note?: string | undefined }) {
  // A company is approved only with its CAC papers in; an unreadable list is never taken to mean they are there.
  if (input.decision === "approved") {
    const { data: app, error: unread } = await sb.from("quarter_applications").select("answers").eq("partner_id", partnerId).maybeSingle();
    const answers = cleanDraft(app?.answers), have = unread ? null : await listDocuments(sb, partnerId);
    if (!have) return fail("not_saved", "That could not be saved. Nothing changed.");
    if (missingDocs(answers.party, answers.reg_number, have.map((d) => d.kind)).length) return fail("documents_missing", "This company hasn't added its documents yet. Approve it once they are in.");
  }
  const { data, error } = await sb.rpc("quarter_decide_application", { p_actor: actor, p_partner: partnerId, p_decision: input.decision, p_share: input.share ?? null, p_note: input.note ?? null });
  if (error || !data || typeof data !== "object") return fail("not_saved", "That could not be saved. Nothing changed.");
  const done = data as { status?: string; application_id?: string; decided_at?: string };
  switch (done.status) {
    case "not_found": return fail("not_found", "That business no longer exists.");
    case "not_waiting": return fail("not_waiting", "This application is not waiting for a decision. Refresh to see where it stands.");
    case "note_needed": return fail("note_needed", "Write a short note so the business knows what to do.");
    case "share_needed": return fail("share_needed", "Enter the share of fees this business keeps, from 0 to 100.");
    case "off": return fail("off", "This business is switched off. Turn it back on first.");
    case "product_not_ready": return fail("product_not_ready", "Its product is still being built, so there is no price to invoice yet. Approve it once the product is ready.");
    case "invalid": return fail("invalid", "Choose approve, ask for more, or decline.");
  }
  const stamp = Date.parse(done.decided_at ?? "") || Date.now();
  // Approval opens the agreement. Going live, or the invoice, follows the signature (agreement.server.ts).
  if (done.status === "approved") {
    const told = await (await import("./agreement.server")).emailApproved(sb, partnerId, `${done.application_id ?? partnerId}-${stamp}`);
    return { ok: true as const, result: "approved" as const, emailed: told };
  }
  if (done.status === "changes" || done.status === "declined") {
    const told = await emailReply(sb, partnerId, `${done.application_id ?? partnerId}-${stamp}`, input.note ?? "", done.status === "declined");
    return { ok: true as const, result: done.status, emailed: told };
  }
  return fail("not_saved", "That could not be saved. Nothing changed.");
}

async function emailReply(sb: any, partnerId: string, key: string, note: string, declined: boolean): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = `quarter-application-${declined ? "declined" : "changes"}-${key}`;
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, note: note.trim().slice(0, 600), url: `${origin()}/dashboard/go-live`, declined };
      return await deliver(owner.to, partnerId, reference, replySubject(data), React.createElement(QuarterApplicationReplyEmail, data), "account");
    })(), false);
  } catch (e) { quiet("application reply", e); return false; }
}

/** The invoice as the page it prints on. */
function invoiceDoc(row: any, business: string): InvoiceDoc {
  const to = row.billed_to && typeof row.billed_to === "object" ? (row.billed_to as Record<string, unknown>) : {};
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const place = [text(to["city"]), text(to["state"])].filter(Boolean).join(", ");
  const amount = usd(row.amount_usd);
  return {
    number: String(row.number), issued: day(row.issued_at), status: row.status === "paid" ? "paid" : "open", paidOn: row.status === "paid" ? day(row.paid_at) : null,
    billedTo: { name: text(to["name"]) ?? business, lines: [text(to["address_line"]), place || null, "Nigeria"].filter((x): x is string => Boolean(x)) },
    items: [{ ...invoiceLine(invoiceKind(row.kind), row.amount_usd, row.description), amount }],
    total: amount, payUrl: payUrl(String(row.id)),
  };
}

/** The invoice's PDF for the business that owns it, as base64. Null when it is not theirs. */
export async function invoiceFileFor(sb: any, partner: Partner, id: string) {
  const row = await latestInvoice(sb, partner.id, id);
  if (!row) return fail("not_found", "That invoice could not be found.");
  return { ok: true as const, filename: invoiceFile(String(row.number)), base64: toBase64(invoicePdf(invoiceDoc(row, partner.name))) };
}

/** "You're approved", with the invoice attached and a button that opens the payment itself. Once per invoice. */
export async function emailInvoice(sb: any, partnerId: string, invoiceId: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = `quarter-invoice-${invoiceId}`;
      if (await sent(sb, reference)) return false;
      const [owner, { data: row }] = await Promise.all([ownerAddress(sb, partnerId), sb.from("quarter_invoices").select("*").eq("id", invoiceId).maybeSingle()]);
      if (!owner || !row) return false;
      const data = { businessName: owner.name, amount: usd(row.amount_usd), number: String(row.number), issued: day(row.issued_at), payUrl: payUrl(invoiceId), item: invoiceLine(invoiceKind(row.kind), row.amount_usd, row.description).title };
      const file = { filename: invoiceFile(data.number), content: toBase64(invoicePdf(invoiceDoc(row, owner.name))) };
      return await deliver(owner.to, partnerId, reference, invoiceSubject(data), React.createElement(QuarterInvoiceEmail, data), "billing", [file]);
    })(), false, 10_000);
  } catch (e) { quiet("invoice", e); return false; }
}

async function emailPaid(sb: any, partnerId: string, invoiceId: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = `quarter-invoice-paid-${invoiceId}`;
      if (await sent(sb, reference)) return false;
      const [owner, { data: row }] = await Promise.all([ownerAddress(sb, partnerId), sb.from("quarter_invoices").select("*").eq("id", invoiceId).maybeSingle()]);
      if (!owner || !row || row.status !== "paid") return false;
      const kind = invoiceKind(row.kind), words = paidWords(kind, row.amount_usd, owner.name, row.went_live === true);
      const data = { businessName: owner.name, amount: usd(row.amount_usd), number: String(row.number), paidOn: day(row.paid_at), url: `${origin()}/dashboard`, item: invoiceLine(kind, row.amount_usd, row.description).title, title: words.title, detail: words.detail };
      const file = { filename: invoiceFile(data.number), content: toBase64(invoicePdf(invoiceDoc(row, owner.name))) };
      return await deliver(owner.to, partnerId, reference, words.subject, React.createElement(QuarterInvoicePaidEmail, data), "billing", [file]);
    })(), false, 10_000);
  } catch (e) { quiet("invoice receipt", e); return false; }
}

/**
 * A bank transfer opened for an invoice has arrived. The database has already marked the invoice paid and done
 * what it bought, in the same step as recording the payment; here the receipt goes out, once.
 */
export async function settleFromTopup(sb: any, topup: { invoice_id?: unknown; partner_id?: unknown }): Promise<void> {
  if (typeof topup.invoice_id !== "string" || typeof topup.partner_id !== "string") return;
  const row = await latestInvoice(sb, topup.partner_id, topup.invoice_id);
  if (row && row.status === "paid") {
    await emailPaid(sb, String(row.partner_id), String(row.id));
    // Whatever this payment opened for the business's domain name starts now: connecting it, or registering one just paid for.
    try { await within((await import("./domain-order.server")).advanceFor(sb, String(row.partner_id)), undefined, 12_000); } catch { /* the scheduled pass carries on */ }
    // A custom app that was just paid for starts being built now; the scheduled pass starts it if this cannot.
    if (invoiceKind(row.kind) === "custom") { try { await within((await import("./product.server")).buildPaidApp(sb, String(row.partner_id), origin()), undefined, 20_000); } catch { /* the scheduled pass carries on */ } }
  }
}

/** What the payment screen shows: the invoice, and a bank transfer still waiting for it. */
export async function invoiceView(sb: any, partner: Partner, id?: string | null) {
  const row = await latestInvoice(sb, partner.id, id ?? null);
  if (!row) return fail("not_found", "There is no invoice to pay.");
  const { data: open } = row.status === "open"
    ? await sb.from("rails_credit_topups").select("*").eq("partner_id", partner.id).eq("invoice_id", row.id).order("created_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  const now = Date.now();
  return { ok: true as const, invoice: publicInvoice(row), business: partner.name, live: partner.status === "active", topup: open && resumable(open, now) ? publicTopup(open, now) : null };
}

/** Opens the bank account for exactly the invoice's amount. An invoice is paid by bank transfer only, never from credit. */
export async function payInvoice(sb: any, partner: Partner, input: { invoice: string; key: string }) {
  const row = await latestInvoice(sb, partner.id, input.invoice);
  if (!row) return fail("not_found", "That invoice could not be found.");
  if (row.status === "paid") return { ok: true as const, state: "paid" as const };
  const { startTopup } = await import("./credit-topup.server");
  const opened = await startTopup(sb, partner.id, { amount_usd: Number(row.amount_usd), key: input.key }, { id: String(row.id) });
  return opened.ok ? { ok: true as const, state: "transfer" as const, topup: opened.topup } : opened;
}

/** Whether the money has arrived. The bank is asked while the transfer is waiting, and the invoice is paid when it has. */
export async function checkInvoice(sb: any, partner: Partner, input: { invoice: string; topup?: string | undefined }) {
  let topup = null;
  if (input.topup) {
    const { checkTopup } = await import("./credit-topup.server");
    const seen = await checkTopup(sb, partner.id, input.topup);
    if (seen.ok) topup = seen.topup;
  }
  let row = await latestInvoice(sb, partner.id, input.invoice);
  if (!row) return fail("not_found", "That invoice could not be found.");
  // The transfer arrived but the invoice is still open: an earlier settle was missed, so it is done now.
  if (row.status === "open" && topup?.state === "paid") {
    const { data: tied } = await sb.from("rails_credit_topups").select("invoice_id, partner_id").eq("id", topup.id).eq("partner_id", partner.id).maybeSingle();
    if (tied?.invoice_id === row.id) { await settleFromTopup(sb, tied); row = (await latestInvoice(sb, partner.id, input.invoice)) ?? row; }
  }
  const { data: now } = await sb.from("rails_partners").select("status").eq("id", partner.id).maybeSingle();
  return { ok: true as const, invoice: publicInvoice(row), topup, live: now?.status === "active" };
}

/**
 * Opens the invoice for one thing a business buys: its own domain name, its built product's launch, or credits.
 * The database decides the price and gives back the same invoice for the same thing; nothing is charged here.
 */
export async function openInvoice(sb: any, partner: Partner, input: { kind: InvoiceKind; amount_usd?: number | undefined }) {
  if (input.kind === "credit" && !TopupInput.shape.amount_usd.safeParse(input.amount_usd).success) return fail("invalid_amount", "Choose an amount first.");
  const { data, error } = await sb.rpc("quarter_open_invoice", { p_partner: partner.id, p_kind: input.kind, p_amount: input.kind === "credit" ? input.amount_usd ?? null : null });
  if (error || !data || typeof data !== "object") return fail("unavailable", "Your invoice could not be opened just now. Nothing was charged. Try again.");
  const done = data as { status?: string; invoice_id?: string };
  if (done.status === "open" && typeof done.invoice_id === "string") return { ok: true as const, invoice: done.invoice_id };
  switch (done.status) {
    case "already": return fail("already_paid", "That is already paid.");
    case "built": return fail("built", "Launch your product first. Your domain name comes with it.");
    case "not_live": return fail("approval_required", "This opens once Quarter approves this business.");
    case "apply_first": return fail("apply_first", "Apply to go live first. Your invoice comes with your approval.");
    case "not_ready": return fail("not_ready", "Your product or its price is not ready yet. Try again in a moment.");
    case "invalid_amount": return fail("invalid_amount", "Choose an amount first.");
    case "off": return fail("business_off", "This business is switched off. Contact Quarter to turn it back on.");
  }
  return fail("not_found", "Your business could not be found. Nothing was changed.");
}

/**
 * The owner changed their mind about buying credits. The bank is asked once more first, so a payment that already
 * arrived is shown as paid; otherwise the account is taken off their screen and the unpaid invoice is closed.
 * Money that still arrives is added as credit.
 */
export async function cancelInvoice(sb: any, partner: Partner, input: { invoice: string; topup?: string | undefined }) {
  const row = await latestInvoice(sb, partner.id, input.invoice);
  if (!row) return { ok: true as const, cancelled: true };
  if (invoiceKind(row.kind) !== "credit") return fail("not_cancellable", "This invoice stays open until it is paid.");
  if (input.topup) {
    const { dismissTopup } = await import("./credit-topup.server");
    const closed = await dismissTopup(sb, partner.id, input.topup);
    if (!closed.ok) return closed;
    if (!closed.cancelled) return { ok: true as const, cancelled: false };
  }
  const { error } = await sb.from("quarter_invoices").update({ status: "void" }).eq("id", row.id).eq("partner_id", partner.id).eq("kind", "credit").eq("status", "open");
  return error ? fail("unavailable", "That could not be cancelled just now. Try again.") : { ok: true as const, cancelled: true };
}

const INVOICE_PAGE = LIST_PAGE;
/** Paid invoices, and ones still to pay. A credit invoice nobody paid is not an invoice anyone needs to see. */
const LISTED = "status.eq.paid,and(status.eq.open,kind.neq.credit)";
const CURSOR = /^(\d{4}-\d\d-\d\dT[0-9:.]+(?:Z|[+-]\d\d:\d\d))\|([0-9a-f-]{36})$/i;
async function invoicePage(sb: any, partnerId: string | null, before: string | null) {
  let q = sb.from("quarter_invoices").select("*").or(LISTED).order("issued_at", { ascending: false }).order("id", { ascending: false }).limit(INVOICE_PAGE + 1);
  if (partnerId) q = q.eq("partner_id", partnerId);
  if (before) {
    const at = CURSOR.exec(before);
    if (!at || !UUID.test(at[2] ?? "")) return null;
    q = q.or(`issued_at.lt."${at[1]}",and(issued_at.eq."${at[1]}",id.lt.${at[2]})`);
  }
  const { data, error } = await q;
  if (error) return null;
  const all: any[] = data ?? [], page = all.slice(0, INVOICE_PAGE), last = page[page.length - 1];
  return { page, next: all.length > INVOICE_PAGE && last ? `${String(last.issued_at)}|${String(last.id)}` : null };
}

/** A business's invoices, newest first, a page at a time: each one downloadable before and after it is paid. */
export async function listInvoices(sb: any, partner: Partner, before: string | null) {
  const found = await invoicePage(sb, partner.id, before);
  if (!found) return fail("unavailable", "Your invoices could not be loaded just now. Try again.");
  return { ok: true as const, rows: found.page.map(publicInvoice), next: found.next };
}

/** Platform owner only: every invoice Quarter has issued, across businesses, a page at a time. */
export async function ownerInvoices(sb: any, before: string | null) {
  const found = await invoicePage(sb, null, before);
  if (!found) return fail("unavailable", "The invoices could not be loaded just now. Try again.");
  const ids = [...new Set(found.page.map((r) => String(r.partner_id)))];
  const { data: partners } = ids.length ? await sb.from("rails_partners").select("id, name").in("id", ids) : { data: [] };
  const name = (id: string) => String((partners ?? []).find((p: any) => p.id === id)?.name ?? "A business");
  return { ok: true as const, rows: found.page.map((r) => ({ ...publicInvoice(r), partner_id: String(r.partner_id), business: name(String(r.partner_id)) })), next: found.next };
}

/** Platform owner only: any business's invoice as a PDF. */
export async function ownerInvoiceFile(sb: any, id: string) {
  if (!UUID.test(id)) return fail("not_found", "That invoice could not be found.");
  const { data: row } = await sb.from("quarter_invoices").select("*").eq("id", id).maybeSingle();
  if (!row) return fail("not_found", "That invoice could not be found.");
  const { data: partner } = await sb.from("rails_partners").select("name").eq("id", row.partner_id).maybeSingle();
  return { ok: true as const, filename: invoiceFile(String(row.number)), base64: toBase64(invoicePdf(invoiceDoc(row, String(partner?.name ?? "A business")))) };
}
