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

export const CardTopupInput = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "amount in naira, e.g. \"5000.00\""),
  idempotency_key: z.string().min(8).max(100),
});

/** The Sudo account that holds a card's pre-funded balance. */
export function cardAccountId(d: any): string | null {
  const a = d?.account;
  return typeof a === "string" ? a : typeof a?._id === "string" ? a._id : null;
}

export const CardStatusInput = z.object({ status: z.enum(["active", "inactive"]) });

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

export function sudoCardPayload(sudoCustomerId: string, debitAccountId: string, fundingSourceId: string | null, brand?: string, link?: CardLink | null) {
  return {
    customerId: sudoCustomerId, type: "virtual", currency: "NGN", status: "active", issuerCountry: "NGA",
    debitAccountId, ...(fundingSourceId ? { fundingSourceId } : {}), ...(brand ? { brand } : {}),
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

/** Sudo refused the request outright, so no card exists and asking again differently cannot make two. */
export const cardRefused = (r: { ok: boolean; status: number }): boolean => !r.ok && (r.status === 400 || r.status === 422);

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
