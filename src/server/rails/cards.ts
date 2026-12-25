/** Pure Sudo card mappers: Rails never returns full PAN/CVV (shown only through Sudo's vault). */
import { z } from "zod";

const Digits11 = z.string().regex(/^\d{11}$/);
export const CardholderInput = z.object({
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dob must be YYYY-MM-DD"),
  identity_type: z.enum(["BVN", "NIN"]).optional(),
  identity_number: Digits11.optional(),
  address: z.object({
    line1: z.string().min(1).max(120), line2: z.string().max(120).optional(),
    city: z.string().min(1).max(60), state: z.string().min(1).max(60),
    postal_code: z.string().min(1).max(12).default("100001"),
  }),
}).refine((b) => !b.identity_number === !b.identity_type, { message: "identity_type and identity_number go together", path: ["identity_type"] });
export type CardholderInput = z.input<typeof CardholderInput>;

export const CardInput = z.object({
  idempotency_key: z.string().min(8).max(100),
  brand: z.enum(["Verve", "AfriGo"]).optional(),
});

/** The brands a new naira card may be asked for now. AfriGo is paused (owner, 25 Dec 2026); cards already made keep working. */
export const CARD_BRANDS_OFFERED: readonly string[] = ["Verve"];
export const brandOffered = (brand: string | undefined): boolean => brand === undefined || CARD_BRANDS_OFFERED.includes(brand);
export const BRAND_REFUSAL = "AfriGo cards are not available at the moment. Ask for a Verve card.";

/** Money taken off a card. The fee comes out of the amount, so a card can be emptied to zero. */
export const CardWithdrawInput = z.object({
  amount: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, "amount in naira, e.g. \"5000.00\""),
  idempotency_key: z.string().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/),
}).strict();

export const CardTopupInput = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "amount in naira, e.g. \"5000.00\""),
  idempotency_key: z.string().min(8).max(100),
});

/** The Sudo account that holds a card's pre-funded balance. */
export function cardAccountId(d: any): string | null {
  const a = d?.account;
  return typeof a === "string" ? a : typeof a?._id === "string" ? a._id : null;
}

const figure = (n: number): string | null => (Number.isFinite(n) ? Math.max(0, n).toFixed(2) : null);
const given = (v: unknown): boolean => (typeof v === "number" || (typeof v === "string" && v.trim() !== ""));

/** What a card tied to a bank account can spend: the account's balance less what the bank is holding. Null when the bank gave no balance. */
export function bankSpendable(account: any): string | null {
  if (!given(account?.accountBalance)) return null;
  return figure(Number(account.accountBalance) - Number(account.lienBalance ?? 0));
}

/** What a prepaid card holds, from the provider's balance read for the card's own account (never the card or account list). */
export function providerSpendable(balance: any): string | null {
  return given(balance?.availableBalance) ? figure(Number(balance.availableBalance)) : null;
}

/** Cards that hold nothing to read: not made yet, or closed for good. */
const NO_BALANCE = new Set(["pending", "failed", "terminated", "canceled", "cancelled"]);
/** Whether a card's balance is worth asking for. */
export const readsBalance = (card: { status?: unknown }): boolean => !NO_BALANCE.has(String(card?.status ?? "").toLowerCase());

/** The `currency` filter on a card list: NGN or USD, anything else means every card. */
export function cardListCurrency(param: string | null | undefined): "NGN" | "USD" | null {
  const v = String(param ?? "").trim().toUpperCase();
  return v === "NGN" || v === "USD" ? v : null;
}

/** A card with what it can spend beside it: a two-decimal amount, or null when it could not be read. Never a guess. */
export function withBalance<T extends object>(card: T, balance: string | null | undefined): T & { balance: string | null } {
  return { ...card, balance: typeof balance === "string" && /^\d+\.\d{2}$/.test(balance) ? balance : null };
}

export const CardStatusInput = z.object({ status: z.enum(["active", "inactive"]) });

const CardPin = z.string().regex(/^\d{4}$/, "a 4-digit card PIN");
/** A change of the card's own PIN: the PIN it has now and the one it should have. Neither is ever stored or logged. */
export const CardPinInput = z.object({ old_pin: CardPin, new_pin: CardPin })
  .refine((b) => b.old_pin !== b.new_pin, { message: "new_pin must be different from old_pin", path: ["new_pin"] });
export const sudoPinPayload = (b: { old_pin: string; new_pin: string }) => ({ oldPin: b.old_pin, newPin: b.new_pin });

/** Whether the PIN the card was made with has been replaced: Sudo's own true/false, or null when it did not say. */
export const pinChanged = (d: any): boolean | null => (typeof d?.isDefaultPINChanged === "boolean" ? d.isDefaultPINChanged : null);

type Customer = { first_name: string; last_name: string; email: string; phone: string; external_ref: string };

function intlPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.startsWith("234") ? `+${d}` : d.startsWith("0") ? `+234${d.slice(1)}` : `+${d}`;
}

export function sudoCardholderPayload(c: Customer, b: CardholderInput) {
  const name = `${c.first_name} ${c.last_name}`.trim();
  return {
    type: "individual", name, phoneNumber: intlPhone(c.phone), emailAddress: c.email, status: "active",
    individual: {
      firstName: c.first_name, lastName: c.last_name, dob: b.dob,
      ...(b.identity_type && b.identity_number ? { identity: { type: b.identity_type, number: b.identity_number } } : {}),
    },
    billingAddress: {
      line1: b.address.line1, ...(b.address.line2 ? { line2: b.address.line2 } : {}),
      city: b.address.city, state: b.address.state, country: "NG", postalCode: b.address.postal_code ?? "100001",
    },
  };
}

/** The customer's own bank account a card should spend from (Sudo: "map card to existing account"). */
export type CardLink = { accountNumber: string; bankCode: string };

/** Sudo refuses a card request that names no brand, so one is always sent. */
export const DEFAULT_CARD_BRAND = "Verve";

export function sudoCardPayload(sudoCustomerId: string, debitAccountId: string, fundingSourceId: string | null, brand?: string, link?: CardLink | null) {
  return {
    customerId: sudoCustomerId, type: "virtual", currency: "NGN", status: "active", issuerCountry: "NGA",
    debitAccountId, ...(fundingSourceId ? { fundingSourceId } : {}), brand: brand ?? DEFAULT_CARD_BRAND,
    ...(link ? { accountNumber: link.accountNumber, bankCode: link.bankCode } : {}),
  };
}

/**
 * How a card is paid for, read from the account Sudo really attached to it: "account" only when that account is the
 * customer's own bank account, otherwise "prepaid" (the card holds its own loaded balance). Never assumed from what was asked.
 */
export function cardFunding(account: any, customerAccountNumber: string | null | undefined): "account" | "prepaid" {
  const n = typeof account?.accountNumber === "string" ? account.accountNumber : null;
  return n && customerAccountNumber && n === customerAccountNumber ? "account" : "prepaid";
}

/** Sudo can answer 200/201 and still refuse in the body ({ statusCode: 400, message }), so the body is read too. */
const bodyStatus = (d: any): number | null => (typeof d?.statusCode === "number" ? d.statusCode : null);
const definite = (n: number | null): boolean => n === 400 || n === 422;

/** Sudo did what was asked: a good HTTP answer whose body does not carry a refusal. */
export const sudoDone = (r: { ok: boolean; data?: any }): boolean => r.ok && !((bodyStatus(r.data) ?? 0) >= 400);

/** Sudo refused the request outright, so no card exists and asking again differently cannot make two. */
export const cardRefused = (r: { ok: boolean; status: number; data?: any }): boolean => (r.ok ? definite(bodyStatus(r.data)) : definite(r.status));

/**
 * Why a PIN change did not happen. A plain refusal means the card still has its old PIN (`incorrect_card_pin` when Sudo
 * names the old PIN, otherwise `card_pin_not_changed`); a timeout, a busy answer or a server fault is `card_pin_unconfirmed`,
 * because the card may have either PIN.
 */
export function pinRefusal(r: { ok: boolean; status: number; data?: any }): "incorrect_card_pin" | "card_pin_not_changed" | "card_pin_unconfirmed" {
  const st = r.ok ? bodyStatus(r.data) : r.status;
  if (st === null || st < 400 || st >= 500 || st === 408 || st === 409 || st === 429) return "card_pin_unconfirmed";
  const said = typeof r.data?.message === "string" ? r.data.message : "";
  return /\b(old|current)\s*pin\b/i.test(said) ? "incorrect_card_pin" : "card_pin_not_changed";
}

const scrub = (t: string) => t.replace(/\S+@\S+/g, "[email]").replace(/\d{6,}/g, "[number]");

/**
 * What a failed Sudo answer may say about itself: statuses and Sudo's own words with numbers and emails removed, never the
 * raw answer. `note` is for the log (a list of field complaints is joined); `message` is what the caller may be shown and is
 * only Sudo's single sentence, because a field list describes our request, not the customer's.
 */
export function sudoFailure(r: { status: number; data?: any }): { http: number; body_status: number | null; note: string; message: string | null } {
  const raw = r.data?.message;
  const parts = (Array.isArray(raw) ? raw : [raw]).filter((x): x is string => typeof x === "string" && x.length > 0);
  return {
    http: r.status, body_status: bodyStatus(r.data),
    note: scrub(parts.join("; ")).slice(0, 400),
    message: typeof raw === "string" && raw ? scrub(raw).slice(0, 200) : null,
  };
}

/** The business's standing funding source on Sudo (GET /fundingsources), used when none is set for cards. */
export function defaultFundingSourceId(list: any): string | null {
  const rows: any[] = Array.isArray(list?.data) ? list.data : [];
  const hit = rows.find((f) => f?.type === "default" && f?.status === "active" && f?.isDefault === true && f?.isDeleted !== true);
  return typeof hit?._id === "string" ? hit._id : null;
}

const s = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : null);

/** Sudo card → stored/public card. Only the masked PAN ever leaves Rails. */
export function cardRecord(d: any) {
  return {
    sudo_card_id: s(d?._id) ?? "",
    provider: "sudo", provider_card_id: s(d?._id),
    brand: s(d?.brand),
    masked_pan: s(d?.maskedPan),
    expiry_month: s(d?.expiryMonth),
    expiry_year: s(d?.expiryYear),
    status: s(d?.status) ?? "active",
    currency: s(d?.currency) ?? "NGN",
    type: s(d?.type) ?? "virtual",
  };
}

export function publicCard(row: any) {
  const { id, customer_id, brand, masked_pan, expiry_month, expiry_year, status, currency, type, created_at } = row;
  // frozen_reason "zero_balance": the card was frozen because it is empty and is reactivated by its next load.
  // funding "account": the card spends straight from the customer's bank account and is never loaded; "prepaid": it holds its own balance;
  // "float": it spends the balance Quarter keeps for it, loaded from the business's company float.
  return { id, customer_id, name: row.card_name ?? null, brand, masked_pan, expiry_month, expiry_year, status, frozen_reason: row.frozen_reason ?? null, currency, type, funding: row.funding === "account" ? "account" : row.funding === "float" ? "float" : "prepaid", created_at };
}

/** First active NGN settlement account from GET /accounts (Sudo `data` array). */
export function ngnSettlementAccountId(list: any): string | null {
  const rows: any[] = Array.isArray(list?.data) ? list.data : [];
  const hit = rows.find((a) => String(a?.currency).toUpperCase() === "NGN" && (a?.type === "account" || !a?.type) && a?.status !== "inactive")
    ?? rows.find((a) => String(a?.currency).toUpperCase() === "NGN");
  return hit?._id ?? null;
}
