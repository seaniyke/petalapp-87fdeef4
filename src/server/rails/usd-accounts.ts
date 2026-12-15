/**
 * Pure rules for USD accounts (Maplerad): a US account in the customer's own name that receives ACH and wire
 * payments. Request schemas, provider payloads and the allow-listed projections partners see. No I/O here.
 * The customer's BVN passes through to the provider and is never stored.
 */
import { z } from "zod";
import { fromUnits, toUnits } from "./economics";
import { fromCents } from "./usd-cards";

const Line = (max: number) => z.string().trim().min(2).max(max);

export const UsdAccountInput = z.object({
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD"),
  bvn: z.string().regex(/^\d{11}$/, "11 digits"),
  address: z.object({ street: Line(120), city: Line(60), state: Line(60), postal_code: z.string().trim().min(3).max(12) }),
  /** Where the customer lands after the identity check. */
  redirect_url: z.string().max(500).regex(/^https:\/\/[^\s]+$/, "an https address"),
});
export type UsdAccountInput = z.infer<typeof UsdAccountInput>;

export const UsdConvertInput = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "amount in dollars, e.g. \"250.00\""),
  idempotency_key: z.string().min(8).max(100),
});

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** A Nigerian number in any common form → the provider's country code + ten digits; null when it is not one. */
export function splitNgPhone(phone: unknown): { phone_country_code: string; phone_number: string } | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  const rest = digits.startsWith("234") ? digits.slice(3) : digits.startsWith("0") ? digits.slice(1) : digits;
  return /^\d{10}$/.test(rest) ? { phone_country_code: "+234", phone_number: rest } : null;
}

type Person = { first_name?: unknown; last_name?: unknown; email?: unknown; phone?: unknown };

/** POST /customers/enroll body; null when the Rails customer lacks a name, email or usable phone number. */
export function enrollPayload(c: Person, b: UsdAccountInput) {
  const phone = splitNgPhone(c.phone), first = str(c.first_name), last = str(c.last_name), email = str(c.email);
  if (!phone || !first || !last || !email) return null;
  const [y, m, d] = b.date_of_birth.split("-");
  return {
    first_name: first, last_name: last, email, country: "NG", identification_number: b.bvn, dob: `${d}-${m}-${y}`, phone,
    address: { street: b.address.street, city: b.address.city, state: b.address.state, country: "NG", postal_code: b.address.postal_code },
  };
}

export type UsdAccountStatus = "pending" | "action_required" | "active" | "failed" | "frozen" | "dormant" | "closed";

/** Status of an account request (GET /collections/virtual-account/status/:reference). Null = no change. */
export function requestStatus(v: unknown): "active" | "failed" | "action_required" | null {
  const s = str(v)?.toUpperCase();
  if (s === "APPROVED" || s === "SUCCESS" || s === "SUCCESSFUL" || s === "COMPLETED") return "active";
  if (s === "REJECTED" || s === "FAILED" || s === "DECLINED") return "failed";
  if (s === "CHANGE_REQUEST" || s === "CHANGE_REQUESTED" || s === "ACTION_REQUIRED") return "action_required";
  return null;
}

/** Status of an opened account (`account.status` alert). */
export function accountStatus(v: unknown): UsdAccountStatus | null {
  const s = str(v)?.toUpperCase();
  return s === "OPEN" ? "active" : s === "CLOSED" ? "closed" : s === "DORMANT" ? "dormant" : s === "FROZEN" ? "frozen" : null;
}

/** The provider's reasons for refusing or querying a request, as short plain strings. */
export function reasons(v: unknown): string[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
  return list.map(str).filter((x): x is string => x !== null).slice(0, 10).map((x) => x.slice(0, 300));
}

const OPEN_REQUEST = new Set(["pending", "action_required", "failed"]);

/** What a partner sees of an account record; provider references never leave Rails. */
export function publicUsdAccount(row: any) {
  return {
    id: row.id, customer_id: row.customer_id, currency: "usd", status: row.status,
    kyc_link: OPEN_REQUEST.has(row.status) ? row.kyc_link ?? null : null,
    decline_reasons: reasons(row.decline_reasons), created_at: row.created_at ?? null, updated_at: row.updated_at ?? null,
  };
}

/** The receiving details a customer gives to a payer, one entry per payment route (ACH, FEDWIRE, SWIFT…). */
export function accountDetails(d: any) {
  const routes: any[] = Array.isArray(d?.iban) ? d.iban : [];
  return {
    account_name: str(d?.account_name), account_number: str(d?.account_number), bank_name: str(d?.bank_name),
    consent_required: d?.require_consent === true && d?.consented !== true, consent_url: str(d?.consent_url),
    instructions: routes.map((r) => ({
      type: str(r?.instruction_type), bank_name: str(r?.bank_name), routing_number: str(r?.routing_number), swift_code: str(r?.swift_code),
      account_number: str(r?.account_number), account_name: str(r?.account_name), account_type: str(r?.account_type), memo: str(r?.memo),
      bank_address: str(r?.institution_address), account_holder_address: str(r?.account_holder_address),
    })).filter((r) => r.type && r.account_number),
  };
}

export type UsdAccountEvent =
  | { kind: "request"; reference: string; status: "active" | "failed" | "action_required"; accountId: string | null; reasons: string[] }
  | { kind: "status"; accountId: string; status: UsdAccountStatus }
  | { kind: "deposit"; transactionId: string };

/** Maplerad account alerts → what Rails does with them. Null for everything else (cards are handled separately). */
export function usdAccountEvent(input: any): UsdAccountEvent | null {
  const p = input?.payload && typeof input.payload === "object" ? input.payload : input;
  const name = str(p?.event) ?? str(input?.eventType);
  if (!name || !p) return null;
  const why = reasons(p.decline_reason ?? p.Decline_reason);
  const reference = str(p.reference);
  if (name === "account.creation.successful") return reference ? { kind: "request", reference, status: "active", accountId: str(p.id), reasons: [] } : null;
  if (name === "account.creation.failed") return reference ? { kind: "request", reference, status: "failed", accountId: null, reasons: why } : null;
  if (name === "account.creation.change_request") return reference ? { kind: "request", reference, status: "action_required", accountId: null, reasons: why } : null;
  if (name === "account.status") {
    const accountId = str(p.id), status = accountStatus(p.status);
    return accountId && status ? { kind: "status", accountId, status } : null;
  }
  // A payment into any account of the business; only a verified dollar payment into a Rails account counts.
  if (name === "collection.successful") { const id = str(p.id); return id ? { kind: "deposit", transactionId: id } : null; }
  return null;
}

/** A verified transaction (GET /transactions/verify/:id) as a dollar payment received; null for anything else. */
export function usdDeposit(t: any) {
  const accountId = str(t?.account_id), cents = Number(t?.amount);
  if ((str(t?.status) ?? "").toUpperCase() !== "SUCCESS" || (str(t?.entry) ?? "").toUpperCase() !== "CREDIT") return null;
  if ((str(t?.currency) ?? "").toUpperCase() !== "USD" || !accountId || !Number.isFinite(cents) || cents <= 0) return null;
  const s = t?.source ?? {};
  return {
    accountId, amount: fromCents(cents), providerFee: fromCents(t?.fee),
    payer: { name: str(s.account_name) ?? str(s.sender_name), bank: str(s.bank_name) },
    rail: (str(s.payment_rail) ?? str(t?.channel))?.toLowerCase() ?? null, created_at: str(t?.created_at),
  };
}

/**
 * The fee kept from a payment received: the fee rule, or the provider's own charge when that is larger, and never
 * more than the payment. The customer is credited amount − fee, so the balance never exceeds what actually arrived.
 */
export function depositFee(amount: string, ruleFee: bigint, providerFee: string): bigint {
  const a = toUnits(amount), p = toUnits(providerFee);
  const fee = ruleFee > p ? ruleFee : p;
  return fee > a ? a : fee;
}

/** Dollar balance for display: the ledger figure, never below zero. */
export const publicUsdBalance = (units: bigint | null) => (units === null ? null : { currency: "usd", available: fromUnits(units > 0n ? units : 0n, 2) });
