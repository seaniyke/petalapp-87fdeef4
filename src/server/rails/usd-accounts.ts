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
  /** Nigerian customers. */
  bvn: z.string().regex(/^\d{11}$/, "11 digits").optional(),
  /** Customers outside Nigeria: the ID number their own government issued (national ID, passport, tax number). */
  identification_number: z.string().trim().regex(/^[A-Za-z0-9\-/ ]{4,40}$/, "4 to 40 letters and digits").optional(),
  address: z.object({ street: Line(120), city: Line(60), state: Line(60), postal_code: z.string().trim().min(3).max(12) }),
  /** Where the customer lands after the identity check. */
  redirect_url: z.string().max(500).regex(/^https:\/\/[^\s]+$/, "an https address"),
});
export type UsdAccountInput = z.infer<typeof UsdAccountInput>;

export const PayoutType = z.enum(["bank", "mobile_money"]);
export type PayoutType = z.infer<typeof PayoutType>;

export const UsdConvertInput = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "amount in dollars, e.g. \"250.00\""),
  idempotency_key: z.string().min(8).max(100),
  /** Where the money goes. Left out, it goes to the customer's own Rails naira account. */
  destination: z.object({
    type: PayoutType,
    bank_code: z.string().trim().regex(/^[A-Za-z0-9]{2,10}$/),
    account_number: z.string().trim().regex(/^\d{6,20}$/, "digits only"),
  }).optional(),
});
export type PayoutDestination = NonNullable<z.infer<typeof UsdConvertInput>["destination"]>;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

type Corridor = {
  /** International dialling code, digits only. */
  dial: string;
  /** Currency dollars are paid out in. */
  currency: "NGN" | "KES" | "GHS" | "XAF" | "XOF";
  /** Who sends the payout: the platform's own naira account, or the dollar provider's local payouts. */
  via: "safehaven" | "maplerad";
  types: readonly PayoutType[];
  /** The provider's payout charge, taken from what the customer receives: percent of the amount sent, with a minimum. */
  charge: { percent: number; min: string };
  /** Per-payout limits in the local currency, by type. */
  limits: Partial<Record<PayoutType, { min: string; max: string }>>;
};

/**
 * Countries a USD account is opened in: only those with a way to take the money out. Charges and limits are the
 * provider's published payout terms (Dec 2026).
 */
export const USD_ACCOUNT_COUNTRIES: Record<string, Corridor> = {
  NG: { dial: "234", currency: "NGN", via: "safehaven", types: ["bank"], charge: { percent: 0, min: "0" }, limits: {} },
  KE: { dial: "254", currency: "KES", via: "maplerad", types: ["mobile_money", "bank"], charge: { percent: 3, min: "100" }, limits: { mobile_money: { min: "80", max: "250000" }, bank: { min: "100", max: "950000" } } },
  GH: { dial: "233", currency: "GHS", via: "maplerad", types: ["mobile_money", "bank"], charge: { percent: 3, min: "15" }, limits: { mobile_money: { min: "10", max: "15000" }, bank: { min: "10", max: "200000" } } },
  CM: { dial: "237", currency: "XAF", via: "maplerad", types: ["mobile_money"], charge: { percent: 3, min: "0" }, limits: { mobile_money: { min: "500", max: "500000" } } },
  CI: { dial: "225", currency: "XOF", via: "maplerad", types: ["mobile_money"], charge: { percent: 3, min: "0" }, limits: { mobile_money: { min: "100", max: "2000000" } } },
  BJ: { dial: "229", currency: "XOF", via: "maplerad", types: ["mobile_money"], charge: { percent: 3, min: "0" }, limits: { mobile_money: { min: "100", max: "2000000" } } },
};

export const countryOf = (c: { country?: unknown }): string => (typeof c.country === "string" && c.country.trim() ? c.country.trim().toUpperCase() : "NG");
export const corridorOf = (c: { country?: unknown }): Corridor | null => USD_ACCOUNT_COUNTRIES[countryOf(c)] ?? null;

/** A phone number in any common form → the provider's country code + national number; null when it is not from that country. */
export function splitPhone(phone: unknown, country: string): { phone_country_code: string; phone_number: string } | null {
  const dial = USD_ACCOUNT_COUNTRIES[country]?.dial;
  if (!dial) return null;
  const raw = String(phone ?? "").trim(), digits = raw.replace(/\D/g, "");
  const rest = digits.startsWith(dial) ? digits.slice(dial.length) : !raw.startsWith("+") && digits.startsWith("0") ? digits.slice(1) : null;
  if (rest === null) return null;
  return (country === "NG" ? /^\d{10}$/ : /^\d{7,12}$/).test(rest) ? { phone_country_code: `+${dial}`, phone_number: rest } : null;
}
export const splitNgPhone = (phone: unknown) => splitPhone(phone, "NG");

type Person = { first_name?: unknown; last_name?: unknown; email?: unknown; phone?: unknown; country?: unknown };

/** The ID number the provider is given: the BVN in Nigeria, the customer's own national number elsewhere. */
export function identificationNumber(c: Person, b: UsdAccountInput): string | null {
  return (countryOf(c) === "NG" ? b.bvn : b.identification_number?.replace(/\s+/g, "")) ?? null;
}

/** POST /customers/enroll body; null when the Rails customer lacks a name, email, usable phone number or ID number. */
export function enrollPayload(c: Person, b: UsdAccountInput) {
  const country = countryOf(c);
  const phone = splitPhone(c.phone, country), first = str(c.first_name), last = str(c.last_name), email = str(c.email), id = identificationNumber(c, b);
  if (!phone || !first || !last || !email || !id) return null;
  const [y, m, d] = b.date_of_birth.split("-");
  return {
    first_name: first, last_name: last, email, country, identification_number: id, dob: `${d}-${m}-${y}`, phone,
    address: { street: b.address.street, city: b.address.city, state: b.address.state, country, postal_code: b.address.postal_code },
  };
}

const nameTokens = (v: unknown) => String(v ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z ]/g, " ").split(/\s+/).filter((x) => x.length >= 2);

/** Whether a bank's account name belongs to the customer: at least two of their names (or their only one) appear in it. */
export function sameHolder(c: Person, accountName: unknown): boolean {
  const mine = [...new Set([...nameTokens(c.first_name), ...nameTokens(c.last_name)])], theirs = new Set(nameTokens(accountName));
  if (!mine.length) return false;
  return mine.filter((x) => theirs.has(x)).length >= Math.min(2, mine.length);
}

/** An account or phone number as stored on the ledger: the last four digits only. */
export const maskAccount = (n: string) => `${"*".repeat(Math.max(0, n.length - 4))}${n.slice(-4)}`;

const CENT = toUnits("0.01");
const floorCents = (u: bigint) => (u / CENT) * CENT;

/** Local currency per dollar from a provider quote (USD → `currency`); null for any other or malformed quote. */
export function localBaseRate(quote: any, currency: string): string | null {
  if (String(quote?.source?.currency ?? "").toUpperCase() !== "USD" || String(quote?.target?.currency ?? "").toUpperCase() !== currency) return null;
  const s = Number(quote?.source?.amount), t = Number(quote?.target?.amount);
  const rate = s > 0 && t > 0 ? t / s : Number(quote?.rate);
  return Number.isFinite(rate) && rate > 0 ? rate.toFixed(6) : null;
}

/**
 * What a local payout of `amountUsd` delivers. The customer's rate is the provider rate less the margin; the
 * provider's payout charge comes out of that, so `receive + charge` never exceeds what the dollars buy.
 * `need` is the local money the platform must hold to send it.
 */
export function localPayout(amountUsd: string, base: string, bps: number, corridor: Corridor, type: PayoutType) {
  const usd = toUnits(amountUsd), b = toUnits(base);
  const rate = (b * BigInt(10_000 - bps)) / 10_000n;
  const gross = floorCents((usd * rate) / toUnits("1"));
  const pct = BigInt(Math.round(corridor.charge.percent * 100)); // hundredths of a percent
  let receive = floorCents((gross * 10_000n) / (10_000n + pct));
  let charge = gross - receive;
  const min = toUnits(corridor.charge.min);
  if (charge < min) { charge = min; receive = gross - min; }
  const limit = corridor.limits[type];
  const inRange = receive > 0n && (!limit || (receive >= toUnits(limit.min) && receive <= toUnits(limit.max)));
  return { usd, rate: fromUnits(rate, 4), receive, charge, need: receive + charge, inRange, limit: limit ?? null };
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
  | { kind: "deposit"; transactionId: string }
  | { kind: "payout"; transferId: string; status: "successful" | "failed" };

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
  // The outcome of a local payout; only one Rails sent is acted on.
  if (name === "transfer.successful" || name === "transfer.failed") {
    const id = str(p.id);
    return id ? { kind: "payout", transferId: id, status: name === "transfer.successful" ? "successful" : "failed" } : null;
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
