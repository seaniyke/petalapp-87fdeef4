/**
 * Pure Maplerad USD card rules: request schemas, provider payloads and the
 * allow-listed projections partners see. Maplerad money is integer cents;
 * Rails money is decimal strings. No I/O here.
 */
import { z } from "zod";
import { declineReason, explainCardTransaction, explainDecline } from "./card-events";

const Usd = z.string().regex(/^\d+(\.\d{1,2})?$/, "amount in dollars, e.g. \"25.00\"");
const Key = z.string().min(8).max(100);

export const UsdCardInput = z.object({
  currency: z.string().transform((v) => v.toUpperCase()).pipe(z.literal("USD")),
  idempotency_key: Key,
  /** Name on the card (the agent's alias). Maplerad refuses special characters. */
  name: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9 ]+$/, "letters, numbers and spaces only"),
  brand: z.enum(["VISA", "MASTERCARD"]).default("VISA"),
  /** First load: Maplerad requires company cards to be funded when they are created. */
  amount: Usd,
});
export const UsdTopupInput = z.object({ amount: Usd, idempotency_key: Key });
export const UsdWithdrawInput = z.object({ amount: Usd.optional(), idempotency_key: Key });
export const UsdCardStatusInput = z.object({ status: z.enum(["active", "inactive", "terminated"]) });
export const UsdRateInput = z.object({ rate: z.string().regex(/^\d+(\.\d{1,4})?$/, "naira per dollar, e.g. \"1650.00\"") });

/** "25.50" → 2550. Exact: the schema allows at most two decimals. */
export function toCents(amount: string): number {
  const [i = "0", f = ""] = amount.split(".");
  return Number(i) * 100 + Number((f + "00").slice(0, 2));
}

/** 2550 → "25.50". Sign is dropped; direction is reported separately. */
export function fromCents(v: unknown): string {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : 0;
  return (Math.abs(Number.isFinite(n) ? Math.round(n) : 0) / 100).toFixed(2);
}

export function mapleradCardPayload(b: { name: string; brand?: string | undefined; amount: string }) {
  return { name: b.name.toUpperCase(), type: "VIRTUAL", brand: b.brand ?? "VISA", amount: toCents(b.amount), auto_approve: true, currency: "USD" };
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Maplerad says ACTIVE or DISABLED; Rails cards say active or inactive. */
export function cardStatus(v: unknown): string | null {
  const s = str(v)?.toUpperCase();
  return s === "ACTIVE" ? "active" : s === "DISABLED" ? "inactive" : s === "TERMINATED" ? "terminated" : null;
}

/** Why Rails froze a card by itself. A card frozen for this reason is reactivated by its next load. */
export const ZERO_BALANCE = "zero_balance";

/** Maplerad's card balance in cents; null when the answer carries none, which is never treated as empty. */
export function cardBalanceCents(d: any): number | null {
  const v = d?.balance;
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
}

export const autoFrozen = (card: { status?: unknown; frozen_reason?: unknown }): boolean => card.status === "inactive" && card.frozen_reason === ZERO_BALANCE;

/**
 * Keeps a card's frozen state in step with its balance: an active card with nothing on it is frozen (a decline
 * costs $0.50 and three in a row close the card for good), and a card Rails froze for that reason is released
 * once it holds money again. A card the partner froze is never released here.
 */
export function freezeAction(card: { status?: unknown; frozen_reason?: unknown }, balanceCents: number | null): "freeze" | "unfreeze" | null {
  if (balanceCents === null) return null;
  if (card.status === "active" && balanceCents <= 0) return "freeze";
  if (autoFrozen(card) && balanceCents > 0) return "unfreeze";
  return null;
}

/** Creation reference from POST /issuing/business (documented with a capital R). */
export function creationReference(data: any): string | null {
  return str(data?.data?.Reference) ?? str(data?.data?.reference);
}

/**
 * True only when the provider certainly did nothing: it refused the request, or
 * the request never left Rails. Timeouts and 5xx answers are uncertain, so money
 * is never refunded or re-sent on them.
 */
export function definiteRefusal(r: { status: number; data: any }): boolean {
  const own = r.data?.message;
  if (r.status === 503 && (own === "maplerad_not_configured" || own === "relay_not_configured")) return true;
  return r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
}

/** Fields saved on the Rails card once Maplerad has created it. Never the full number. */
export function mapleradCardRecord(d: any) {
  const expiry = /^(\d{2})\/(\d{2,4})$/.exec(str(d?.expiry) ?? "");
  return {
    provider_card_id: str(d?.id), masked_pan: str(d?.masked_pan), brand: str(d?.issuer),
    status: cardStatus(d?.status) ?? "active",
    expiry_month: expiry?.[1] ?? null, expiry_year: expiry?.[2] ?? null,
  };
}

/** Full card details for a partner allowed to read them. Returned once, never stored or logged. */
export function secureCard(d: any, cardId: string) {
  const a = d?.address ?? {};
  return {
    card_id: cardId, name: str(d?.name), number: str(d?.card_number), cvv: str(d?.cvv), expiry: str(d?.expiry),
    billing_address: { street: str(a.street), city: str(a.city), state: str(a.state), postal_code: str(a.postal_code), country: str(a.country) },
  };
}

type CardRef = { id: string; customer_id: string };

function merchantOf(o: any) {
  const m = o?.merchant;
  if (!m || typeof m !== "object" || !str(m.name)) return null;
  return { name: str(m.name), category: str(o?.card_acceptor_mcc), city: str(m.city), country: str(m.country) };
}

/** One card movement, in the same shape as naira card activity. */
export function usdCardTransaction(o: any, card: CardRef) {
  const credit = (str(o?.mode) ?? str(o?.entry) ?? "").toUpperCase() === "CREDIT";
  const type = (str(o?.type) ?? str(o?.description) ?? "transaction").toLowerCase(), amount = Number(fromCents(o?.amount)), fee = Number(fromCents(o?.fee)), merchant = merchantOf(o);
  // The provider reports a dollar card's fee beside the amount, not inside it, so the amount is explained on its own
  // and a fee is named after it; no total is claimed.
  const said = explainCardTransaction({ type: /refund|reversal/.test(type) ? "refund" : type, direction: credit ? "credit" : "debit", total: amount, purchase: amount, fee: 0, vat: 0, currency: "usd", merchant, channel: null });
  return {
    id: str(o?.id) ?? str(o?.reference), card_id: card.id, customer_id: card.customer_id,
    type,
    direction: credit ? "credit" : "debit",
    amount: fromCents(o?.amount), currency: "usd", purchase_amount: fromCents(o?.amount), fee: fromCents(o?.fee), vat: "0.00",
    merchant, channel: null, reference: str(o?.reference),
    explanation: fee > 0 ? `${said} A $${fee.toFixed(2)} card fee applied.` : said,
    created_at: str(o?.created_at),
  };
}

export type MapleradEvent =
  | { kind: "created"; reference: string; card: ReturnType<typeof mapleradCardRecord> }
  | { kind: "failed"; reference: string }
  | {
    kind: "activity"; cardId: string; status: string | null;
    build: (c: CardRef) => { type: string; data: Record<string, unknown> };
    stored: (c: CardRef) => { type: string; data: Record<string, unknown> };
  };

/** Maplerad webhook → what Rails does with it. Null for events Rails does not handle. */
export function mapleradEvent(input: any): MapleradEvent | null {
  // Some events arrive wrapped as { eventId, eventType, payload }.
  const p = input?.payload && typeof input.payload === "object" ? input.payload : input;
  const name = str(p?.event) ?? str(input?.eventType);
  if (!name || !p) return null;
  const plain = (cardId: string | null, type: string, data: (c: CardRef) => Record<string, unknown>, status: string | null = null): MapleradEvent | null =>
    cardId ? { kind: "activity", cardId, status, build: (c) => ({ type, data: data(c) }), stored: (c) => ({ type, data: data(c) }) } : null;

  if (name === "issuing.created.successful") {
    const reference = str(p.reference);
    const card = mapleradCardRecord(p.card);
    return reference && card.provider_card_id ? { kind: "created", reference, card } : null;
  }
  if (name === "issuing.created.failed") {
    const reference = str(p.reference);
    return reference ? { kind: "failed", reference } : null;
  }
  if (name === "issuing.transaction") {
    const type = (str(p.type) ?? "").toUpperCase();
    const ok = (str(p.status) ?? "").toUpperCase() === "SUCCESS";
    const cardId = str(p.card_id);
    if (type === "DECLINE" || (type === "AUTHORIZATION" && !ok)) {
      return plain(cardId, "card.transaction.declined", (c) => ({
        id: str(p.reference), card_id: c.id, customer_id: c.customer_id, amount: fromCents(p.amount), currency: "usd",
        merchant: merchantOf(p), channel: null, status: "declined", reason: declineReason({ narration: p.description }),
        explanation: explainDecline(Number(fromCents(p.amount)), "usd", declineReason({ narration: p.description })), created_at: str(p.created_at),
      }));
    }
    if (type === "AUTHORIZATION") return plain(cardId, "card.transaction.successful", (c) => usdCardTransaction(p, c));
    if (type === "REVERSAL" || type === "REFUND") return plain(cardId, "card.transaction.refunded", (c) => usdCardTransaction(p, c));
    if (type === "CROSS-BORDER") return plain(cardId, "card.charge", (c) => ({ card_id: c.id, customer_id: c.customer_id, amount: fromCents(p.amount), currency: "usd", reason: "cross_border" }));
    return null; // settlement, and the funding/withdrawal/termination Rails started itself
  }
  if (name === "issuing.charge") {
    return plain(str(p.card_id), "card.charge", (c) => ({ card_id: c.id, customer_id: c.customer_id, amount: fromCents(p.amount), currency: "usd", reason: "declined_transaction" }));
  }
  if (name === "issuing.terminated") {
    return plain(str(p.card_id), "card.updated", (c) => ({ card_id: c.id, customer_id: c.customer_id, status: "terminated" }), "terminated");
  }
  if (name === "issuing.activation") {
    const cardId = str(p.card_id);
    const code = str(p.activation_code) ?? (typeof p.activation_code === "number" ? String(p.activation_code) : null);
    if (!cardId || !code) return null;
    const base = (c: CardRef) => ({ card_id: c.id, customer_id: c.customer_id });
    return {
      kind: "activity", cardId, status: null,
      build: (c) => ({ type: "card.activation_code", data: { ...base(c), code } }),
      stored: (c) => ({ type: "card.activation_code", data: base(c) }),
    };
  }
  return null;
}

const b64 = (bytes: Uint8Array) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };

/**
 * Maplerad signs webhooks the Svix way: HMAC-SHA256 over "id.timestamp.body" with the
 * base64 part of the whsec_ secret; the header lists space-separated "v1,<base64>" values.
 */
export async function verifySvix(secret: string, h: { id: string | null; timestamp: string | null; signature: string | null }, body: string, nowMs = Date.now(), toleranceSec = 300): Promise<boolean> {
  if (!secret.startsWith("whsec_") || !h.id || !h.timestamp || !h.signature) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > toleranceSec) return false;
  let decoded: string;
  try { decoded = atob(secret.slice(6)); } catch { return false; }
  if (!decoded) return false;
  const keyBytes = new Uint8Array(new ArrayBuffer(decoded.length));
  for (let i = 0; i < decoded.length; i++) keyBytes[i] = decoded.charCodeAt(i);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${h.id}.${h.timestamp}.${body}`))));
  let match = false;
  for (const part of h.signature.split(" ")) {
    const [version, sig = ""] = part.split(",");
    if (version !== "v1" || sig.length !== expected.length) continue;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff === 0) match = true;
  }
  return match;
}

/**
 * Naira per dollar from a Maplerad FX quote (`POST /fx/quote`). The quote's `rate` is target-per-source, so an
 * NGN → USD quote is inverted; the amounts (kobo and cents) are the fallback when `rate` is missing.
 */
export function fxBaseRate(quote: any): string | null {
  const side = (o: any) => ({ currency: String(o?.currency ?? "").toUpperCase(), amount: Number(o?.amount) });
  const a = side(quote?.source), b = side(quote?.target);
  if (!((a.currency === "NGN" && b.currency === "USD") || (a.currency === "USD" && b.currency === "NGN"))) return null;
  const raw = Number(quote?.rate);
  let rate = Number.isFinite(raw) && raw > 0 ? (raw < 1 ? 1 / raw : raw) : NaN;
  if (!Number.isFinite(rate)) {
    const ngn = a.currency === "NGN" ? a.amount : b.amount, usd = a.currency === "USD" ? a.amount : b.amount;
    rate = ngn > 0 && usd > 0 ? ngn / usd : NaN;
  }
  // Naira per dollar is never below 1; anything else is a malformed quote.
  return Number.isFinite(rate) && rate > 1 ? rate.toFixed(4) : null;
}
