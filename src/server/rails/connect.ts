/**
 * Quarter Connect and payment links, pure rules. A payment is collected into the platform's own bank account,
 * Quarter's fee comes off, and what is left is shared between a business and its sellers. Every share is held
 * for a while, then becomes available to pay out. Nothing here reads or writes: see connect.server.ts.
 */
import { z } from "zod";
import { fromUnits, toUnits } from "./economics";
import { brandColor, brandLogo, onColor } from "./hosted";

/** How long a share is held when neither the link nor the business says otherwise (owner decision, 26 Dec 2026). */
export const DEFAULT_HOLD_HOURS = 24;
export const MAX_HOLD_HOURS = 2160;
/** How long the account a payer is shown stays open. */
export const PAY_WINDOW_MINUTES = 30;
/** The most payouts one batch may carry. */
export const MAX_BATCH = 200;

const Naira = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'An amount in naira, e.g. "5000.00"').refine((v) => Number(v) >= 100, "At least ₦100");
/** What a payer is asked to send: whole naira, as the bank's fixed-amount accounts take no kobo. */
const Whole = Naira.refine((v) => /^\d+(\.0{1,2})?$/.test(v), 'Whole naira only, e.g. "5000.00"');
const Key = z.string().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/);
const Ref = z.string().min(1).max(100).regex(/^[A-Za-z0-9_.:-]+$/);
const Meta = z.record(z.string().max(40), z.union([z.string().max(200), z.number(), z.boolean()])).refine((m) => Object.keys(m).length <= 20, "At most 20 fields").default({});
const Hold = z.number().int().min(0).max(MAX_HOLD_HOURS);

/** Who shares a payment: a part of what is left after Quarter's fee (percent), or a fixed amount. The rest is the business's. */
export const SplitZ = z.object({ account_id: z.string().uuid(), percent: z.number().gt(0).max(100).optional(), amount: Naira.optional() }).strict()
  .refine((s) => (s.percent === undefined) !== (s.amount === undefined), "Give a percent or an amount, not both");
export type Split = z.infer<typeof SplitZ>;
const Splits = z.array(SplitZ).max(20)
  .refine((l) => new Set(l.map((s) => s.account_id)).size === l.length, "Each seller once")
  .refine((l) => l.reduce((a, s) => a + (s.percent ?? 0), 0) <= 100, "Shares add up to more than 100%");

export const AccountInput = z.object({
  name: z.string().trim().min(2).max(120), email: z.string().trim().toLowerCase().email().max(200).optional(), reference: Ref.optional(),
  customer_id: z.string().uuid().optional(), bank_code: z.string().regex(/^\d{3,6}$/).optional(), account_number: z.string().regex(/^\d{10}$/).optional(),
  auto_payout: z.boolean().optional(),
}).strict().refine((a) => Boolean(a.customer_id) !== Boolean(a.bank_code && a.account_number), "Give the seller's bank account, or a customer of yours");
export const AccountPatch = z.object({
  name: z.string().trim().min(2).max(120).optional(), email: z.string().trim().toLowerCase().email().max(200).nullable().optional(),
  status: z.enum(["active", "paused"]).optional(), auto_payout: z.boolean().optional(),
  bank_code: z.string().regex(/^\d{3,6}$/).optional(), account_number: z.string().regex(/^\d{10}$/).optional(),
}).strict().refine((a) => Boolean(a.bank_code) === Boolean(a.account_number), "Give the bank and the account number together");

export const LinkInput = z.object({
  title: z.string().trim().min(2).max(80), note: z.string().trim().max(300).optional(),
  amount: Whole.optional(), min_amount: Whole.optional(), max_amount: Whole.optional(),
  reference: Ref.optional(), reusable: z.boolean().default(true), max_payments: z.number().int().min(1).max(1_000_000).optional(),
  splits: Splits.default([]), hold_hours: Hold.optional(), manual_release: z.boolean().optional(),
  expires_at: z.string().datetime({ offset: true }).optional(), redirect_url: z.string().url().max(500).regex(/^https:\/\//, "An https address").optional(), metadata: Meta,
}).strict()
  .refine((l) => !(l.amount && (l.min_amount || l.max_amount)), "A fixed amount has no minimum or maximum")
  .refine((l) => !(l.min_amount && l.max_amount) || Number(l.min_amount) <= Number(l.max_amount), "The minimum is above the maximum");
export const LinkPatch = z.object({
  title: z.string().trim().min(2).max(80).optional(), note: z.string().trim().max(300).nullable().optional(),
  status: z.enum(["active", "paused", "closed"]).optional(), expires_at: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();

export const PaymentInput = z.object({
  amount: Whole, idempotency_key: Key, reference: Ref.optional(), splits: Splits.default([]),
  hold_hours: Hold.optional(), manual_release: z.boolean().optional(), metadata: Meta,
}).strict();
export const PayoutInput = z.object({ account_id: z.string().uuid(), amount: Naira.optional(), idempotency_key: Key, note: z.string().trim().max(200).optional() }).strict();
export const BatchInput = z.object({
  idempotency_key: Key.max(60),
  payouts: z.array(z.object({ account_id: z.string().uuid(), amount: Naira.optional(), note: z.string().trim().max(200).optional() }).strict()).min(1).max(MAX_BATCH)
    .refine((l) => new Set(l.map((x) => x.account_id)).size === l.length, "Each seller once in a batch"),
}).strict();
export const RefundInput = z.object({
  amount: Naira.optional(), idempotency_key: Key, reason: z.string().trim().max(300).optional(),
  bank_code: z.string().regex(/^\d{3,6}$/).optional(), account_number: z.string().regex(/^\d{10}$/).optional(),
}).strict().refine((a) => Boolean(a.bank_code) === Boolean(a.account_number), "Give the bank and the account number together");
export const SettingsInput = z.object({ hold_hours: Hold.nullable().optional(), manual_release: z.boolean().optional() }).strict();
export const NoteInput = z.object({ note: z.string().trim().max(500).optional() }).strict();

/** What the payer may tell the business on the pay page: a name and a contact, nothing else. */
export const PayerNote = z.object({ name: z.string().trim().max(80).optional(), email: z.string().trim().toLowerCase().email().max(200).optional() }).strict();

export type Share = { account_id: string; amount: string };

/**
 * Shares of one payment, fixed when the payer is shown where to pay. Quarter's fee comes off first. Fixed amounts
 * are met in the order given, then percentages of what was left after the fee; the business takes the rest, so the
 * shares always add up to exactly the amount less the fee. Null when the fixed amounts cannot be met.
 */
export function splitShares(amount: string, fee: bigint, splits: readonly Split[], businessAccount: string): Share[] | null {
  const net = toUnits(amount) - fee;
  if (net <= 0n) return null;
  const cents = (u: bigint) => (u / 10n ** 6n) * 10n ** 6n; // whole kobo: the ledger keeps two decimals of naira
  let left = net;
  const out = new Map<string, bigint>();
  for (const s of splits) {
    if (s.amount === undefined) continue;
    const want = toUnits(s.amount);
    if (want > left) return null;
    out.set(s.account_id, want); left -= want;
  }
  for (const s of splits) {
    if (s.percent === undefined) continue;
    const part = cents((net * BigInt(Math.round(s.percent * 100))) / 10_000n);
    const give = part > left ? left : part;
    out.set(s.account_id, give); left -= give;
  }
  out.set(businessAccount, (out.get(businessAccount) ?? 0n) + left);
  return [...out.entries()].filter(([, v]) => v > 0n).map(([account_id, v]) => ({ account_id, amount: fromUnits(v, 2) }));
}

/** The hold on a payment: what the link says, else what the business set, else the default. */
export function holdOf(link: { hold_hours?: unknown; manual_release?: unknown } | null, partner: { connect_hold_hours?: unknown; connect_manual_release?: unknown }, asked?: { hold_hours?: number | undefined; manual_release?: boolean | undefined }) {
  const hours = [asked?.hold_hours, link?.hold_hours, partner.connect_hold_hours].find((v) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_HOLD_HOURS);
  const manual = [asked?.manual_release, link?.manual_release, partner.connect_manual_release].find((v) => typeof v === "boolean");
  return { hold_hours: typeof hours === "number" ? hours : DEFAULT_HOLD_HOURS, manual_release: manual === true };
}

/** Whether a link can take a payment now, and if not, why (in words a payer can read). */
export function linkOpen(l: any, now = Date.now()): { open: true } | { open: false; why: string } {
  if (l.status === "closed") return { open: false, why: "This link has been closed." };
  if (l.status !== "active") return { open: false, why: "This link is paused. Ask the sender to switch it back on." };
  if (l.expires_at && Date.parse(l.expires_at) <= now) return { open: false, why: "This link has expired." };
  const paid = Number(l.paid_count ?? 0);
  if (l.reusable === false && paid >= 1) return { open: false, why: "This link has already been paid." };
  if (l.max_payments && paid >= Number(l.max_payments)) return { open: false, why: "This link has taken all its payments." };
  return { open: true };
}

/** The amount a payer chose on an open-amount link, checked against the link's limits; null when it is not allowed. */
export function payAmount(l: any, asked: unknown): string | null {
  if (l.amount !== null && l.amount !== undefined) return fromUnits(toUnits(String(l.amount)), 2);
  const p = Whole.safeParse(typeof asked === "string" ? asked.trim() : asked);
  if (!p.success) return null;
  const a = toUnits(p.data);
  if (l.min_amount != null && a < toUnits(String(l.min_amount))) return null;
  if (l.max_amount != null && a > toUnits(String(l.max_amount))) return null;
  return fromUnits(a, 2);
}

/** A link's address ending: 12 letters and digits that are hard to guess and easy to read aloud. */
export function slugFrom(bytes: Uint8Array): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  return [...bytes.slice(0, 12)].map((b) => abc[b % abc.length]).join("");
}
export const SLUG = /^[a-z0-9]{12}$/;

/**
 * Who paid, from the bank's own record of the payment: kept only when it is whole, and used for one thing,
 * sending a refund back where the money came from.
 */
export function payerOf(d: any): { account_number: string | null; account_name: string | null; bank_code: string | null } | null {
  const num = [d?.debitAccountNumber, d?.originatorAccountNumber].find((v) => typeof v === "string" && /^\d{10}$/.test(v)) ?? null;
  const nameRaw = [d?.debitAccountName, d?.originatorAccountName].find((v) => typeof v === "string" && v.trim().length >= 2);
  const bank = [d?.sourceInstitutionCode, d?.originatorBankCode, d?.debitBankCode].find((v) => typeof v === "string" && /^\d{3,6}$/.test(v)) ?? null;
  const name = typeof nameRaw === "string" ? nameRaw.trim().slice(0, 120) : null;
  return num || name ? { account_number: num, account_name: name, bank_code: bank } : null;
}

const tokens = (v: unknown) => String(v ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z ]/g, " ").split(/\s+/).filter((x) => x.length >= 2);
/** Two bank account names that are the same person or company: at least two shared words (one when a name has only one). */
export function sameName(a: unknown, b: unknown): boolean {
  const x = [...new Set(tokens(a))], y = new Set(tokens(b));
  if (!x.length || !y.size) return false;
  return x.filter((t) => y.has(t)).length >= Math.min(2, x.length, y.size);
}

/**
 * Where a refund may go: back to the account the bank says the money came from, or, when the bank named only
 * the payer, to an account the business gives whose looked-up name is that payer's. Never anywhere else.
 */
export function refundDestination(payer: ReturnType<typeof payerOf>, asked: { bank_code?: string | undefined; account_number?: string | undefined }, lookedUpName?: string | null):
  { ok: true; bank_code: string; account_number: string } | { ok: false; code: "refund_source_unknown" | "refund_account_needed" | "refund_account_not_payer" } {
  if (payer?.account_number && payer.bank_code && !asked.account_number) return { ok: true, bank_code: payer.bank_code, account_number: payer.account_number };
  if (!payer?.account_name) return { ok: false, code: "refund_source_unknown" };
  if (!asked.bank_code || !asked.account_number) return { ok: false, code: "refund_account_needed" };
  if (payer.account_number && payer.account_number !== asked.account_number) return { ok: false, code: "refund_account_not_payer" };
  if (!sameName(payer.account_name, lookedUpName)) return { ok: false, code: "refund_account_not_payer" };
  return { ok: true, bank_code: asked.bank_code, account_number: asked.account_number };
}

const money = (v: unknown) => fromUnits(toUnits(String(v ?? "0").replace(/^-/, "")), 2);
const signed = (v: unknown) => (String(v ?? "0").startsWith("-") && Number(v) !== 0 ? `-${money(v)}` : money(v));
const mask = (n: unknown) => (typeof n === "string" && n.length >= 4 ? `${"*".repeat(n.length - 4)}${n.slice(-4)}` : null);

export function accountView(a: any, bal?: any) {
  return {
    id: a.id, name: a.name, email: a.email ?? null, reference: a.reference ?? null, customer_id: a.customer_id ?? null, is_business: a.is_business === true,
    status: a.status, auto_payout: a.auto_payout === true,
    payout_account: a.account_number ? { bank_code: a.bank_code, account_number: mask(a.account_number), account_name: a.account_name ?? null } : null,
    balance: { currency: "ngn", held: signed(bal?.held), available: signed(bal?.available), paid_out: money(bal?.paid_out) },
    created_at: a.created_at,
  };
}
export function linkView(l: any, origin: string, now = Date.now()) {
  const state = linkOpen(l, now);
  return {
    id: l.id, url: `${origin}/pay/${l.slug}`, title: l.title, note: l.note ?? null, currency: "ngn",
    amount: l.amount == null ? null : money(l.amount), min_amount: l.min_amount == null ? null : money(l.min_amount), max_amount: l.max_amount == null ? null : money(l.max_amount),
    reference: l.reference ?? null, reusable: l.reusable !== false, max_payments: l.max_payments ?? null, splits: Array.isArray(l.splits) ? l.splits : [],
    hold_hours: l.hold_hours ?? null, manual_release: l.manual_release ?? null, status: l.status, open: state.open,
    expires_at: l.expires_at ?? null, redirect_url: l.redirect_url ?? null, metadata: l.metadata ?? {},
    paid_count: Number(l.paid_count ?? 0), paid_total: money(l.paid_total), created_at: l.created_at,
  };
}
/** A payment as a business sees it. The payer's account number is never shown whole. */
export function paymentView(p: any, now = Date.now()) {
  const waiting = p.status === "awaiting" && p.expires_at && Date.parse(p.expires_at) <= now ? "expired" : p.status === "provisioning" && Date.parse(p.created_at) < now - 120_000 ? "unknown" : p.status;
  return {
    id: p.id, link_id: p.link_id ?? null, reference: p.reference ?? null, currency: "ngn", amount: money(p.amount), fee: money(p.fee),
    net: fromUnits(toUnits(String(p.amount)) - toUnits(String(p.fee ?? "0")), 2), refunded: money(p.refunded), status: waiting,
    shares: Array.isArray(p.shares) ? p.shares : [], hold_hours: p.hold_hours, manual_release: p.manual_release === true,
    pay_to: p.account_number && (waiting === "awaiting") ? { bank: "Safe Haven MFB", account_number: p.account_number, account_name: p.account_name ?? null, expires_at: p.expires_at } : null,
    payer: p.payer ? { name: p.payer.account_name ?? null, account_number: mask(p.payer.account_number), returnable: Boolean(p.payer.account_number && p.payer.bank_code) } : null,
    payer_note: p.payer_note ?? {}, dispute: p.dispute ?? null, metadata: p.metadata ?? {},
    paid_at: p.paid_at ?? null, release_at: p.release_at ?? null, released_at: p.released_at ?? null, created_at: p.created_at,
  };
}
export function payoutView(o: any) {
  return {
    id: o.id, account_id: o.account_id, batch_id: o.batch_id ?? null, idempotency_key: o.idempotency_key, currency: "ngn", amount: money(o.amount), fee: money(o.fee),
    status: o.status, being_processed: o.status === "pending",
    destination: { bank_code: o.bank_code, account_number: mask(o.account_number), account_name: o.account_name ?? null }, note: o.note ?? null,
    created_at: o.created_at, updated_at: o.updated_at,
  };
}
export function refundView(r: any) {
  return {
    id: r.id, payment_id: r.payment_id, idempotency_key: r.idempotency_key, currency: "ngn", amount: money(r.amount), reason: r.reason ?? null,
    status: r.status, being_processed: r.status === "pending", destination: { bank_code: r.bank_code, account_number: mask(r.account_number), account_name: r.account_name ?? null },
    created_at: r.created_at, updated_at: r.updated_at,
  };
}

/** What a payer sees on the pay page: the link's words and amount, the business's name, and nothing about its money. */
export function publicLinkView(l: any, business: { name: string; live: boolean; color?: string | null; logo?: string | null }, now = Date.now()) {
  const state = linkOpen(l, now), color = brandColor(business.color);
  return {
    // The page wears the business's own colour and logo, so a payer sees who they are paying. The text colour that reads on it is worked out here.
    title: String(l.title), note: l.note ?? null, business: business.name, color, on_color: color ? onColor(color) : null, logo: brandLogo(business.logo),
    amount: l.amount == null ? null : money(l.amount), min_amount: l.min_amount == null ? null : money(l.min_amount), max_amount: l.max_amount == null ? null : money(l.max_amount),
    open: state.open && business.live,
    closed_reason: !business.live ? "This business is still testing. Payments open when it goes live." : state.open ? null : state.why,
    redirect_url: l.redirect_url ?? null,
  };
}
/** What the pay page is told about a payment it started: where to pay and whether the money has arrived. */
export function publicPaymentView(p: any, now = Date.now()) {
  const v = paymentView(p, now);
  const paid = ["held", "released", "disputed", "refunded"].includes(String(p.status));
  return { id: v.id, amount: v.amount, state: paid ? "paid" as const : v.status === "awaiting" ? "awaiting" as const : v.status === "expired" ? "expired" as const : v.status === "failed" ? "failed" as const : "preparing" as const, pay_to: v.pay_to, paid_at: v.paid_at };
}

const EVENT_TEXT = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);
/** A kept Connect alert as it is sent: only the named fields, whatever the stored copy holds. */
export function connectEvent(payload: any): { type: string; data: Record<string, unknown> } | null {
  const type = EVENT_TEXT(payload?.type, 60), d = payload?.data;
  if (!type || !/^connect\.(payment|payout|refund)\.[a-z_]+$/.test(type) || !d || typeof d !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const k of ["id", "link_id", "payment_id", "account_id", "batch_id", "reference", "idempotency_key", "amount", "fee", "net", "refunded", "currency", "status", "payment_status", "paid_at", "release_at", "released_at"]) {
    const t = d[k]; if (t === null || typeof t === "string") out[k] = t;
  }
  if (Array.isArray(d.shares)) out["shares"] = d.shares.filter((s: any) => typeof s?.account_id === "string" && typeof s?.amount === "string").map((s: any) => ({ account_id: s.account_id, amount: s.amount }));
  if (d.metadata && typeof d.metadata === "object" && !Array.isArray(d.metadata)) out["metadata"] = d.metadata;
  return { type, data: out };
}

/** How a bank's answer about a transfer we sent reads: done, refused, or not yet clear. */
export function sentState(d: any): "done" | "refused" | "unclear" {
  const s = String(d?.status ?? "").toLowerCase();
  if (d?.isReversed === true || /(fail|reject|cancel|declin|revers)/.test(s)) return "refused";
  if (/(success|completed|done|confirmed)/.test(s) || d?.responseCode === "00") return "done";
  return "unclear";
}
