/**
 * Pure Sudo card activity mappers. Partners get an allow-listed projection only:
 * no cardholder identity, no account numbers, no raw provider payloads.
 */
type CardRef = { id: string; customer_id: string };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() && v.trim() !== "-" ? v.trim() : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && Number.isFinite(Number(v)) ? Number(v) : 0);
const money = (v: unknown): string => Math.abs(num(v)).toFixed(2);
const idOf = (v: any): string | null => str(v) ?? str(v?._id);

function merchantOf(o: any) {
  const m = o?.merchant;
  if (!m || typeof m !== "object" || !str(m.name)) return null;
  return { name: str(m.name), category: str(m.category), city: str(m.city), country: str(m.country) };
}

/** One card purchase, refund or fee, as shown in history and sent in alerts. */
export function cardTransaction(o: any, card: CardRef) {
  return {
    id: str(o?._id), card_id: card.id, customer_id: card.customer_id,
    type: str(o?.type) ?? "capture",
    direction: num(o?.amount) < 0 ? "debit" : "credit",
    amount: money(o?.amount), currency: (str(o?.currency) ?? "NGN").toLowerCase(), fee: money(o?.fee),
    merchant: merchantOf(o),
    channel: str(o?.transactionMetadata?.channel), reference: str(o?.transactionMetadata?.reference),
    created_at: str(o?.createdAt),
  };
}

/** Safe decline classification; the issuer's own wording is never forwarded. */
export function declineReason(o: any): string {
  const last = Array.isArray(o?.requestHistory) ? o.requestHistory[o.requestHistory.length - 1] : null;
  const text = [last?.narration, last?.reason, o?.narration, o?.reason].filter((v): v is string => typeof v === "string").join(" ").toLowerCase();
  if (/insufficient|no sufficient|not enough/.test(text)) return "Insufficient card balance.";
  if (/inactive|blocked|frozen|cancel|terminated|expired/.test(text)) return "Card is not active.";
  if (/limit/.test(text)) return "Spending limit exceeded.";
  if (/not[_ ]allowed|channel|category|restricted/.test(text)) return "Transaction not allowed on this card.";
  return "Card issuer declined the transaction.";
}

export type SudoCardEvent = {
  /** Sudo card id the event belongs to; events for cards Rails did not issue are ignored. */
  sudoCardId: string;
  /** New card status to save, when the event changes it. */
  status: string | null;
  /** Builds the partner notification once the Rails card is known. */
  build: (card: CardRef) => { type: string; data: Record<string, unknown> };
  /** What is kept in the event log (never the one-time code). */
  stored: (card: CardRef) => Record<string, unknown>;
};

/** Sudo webhook → partner event. Returns null for events Rails does not handle. */
export function sudoCardEvent(payload: any): SudoCardEvent | null {
  const type = str(payload?.type);
  const o = payload?.data?.object;
  if (!type || !o || typeof o !== "object") return null;
  const plain = (name: string, data: (c: CardRef) => Record<string, unknown>, sudoCardId: string | null, status: string | null = null): SudoCardEvent | null =>
    sudoCardId ? { sudoCardId, status, build: (c) => ({ type: name, data: data(c) }), stored: (c) => ({ type: name, data: data(c) }) } : null;

  if (type === "transaction.created") return plain("card.transaction.successful", (c) => cardTransaction(o, c), idOf(o.card));
  if (type === "transaction.refund") return plain("card.transaction.refunded", (c) => cardTransaction(o, c), idOf(o.card));
  if (type === "authorization.declined") {
    return plain("card.transaction.declined", (c) => ({
      id: str(o._id), card_id: c.id, customer_id: c.customer_id,
      amount: money(o.amount), currency: (str(o.currency) ?? "NGN").toLowerCase(),
      merchant: merchantOf(o), channel: str(o.transactionMetadata?.channel),
      status: "declined", reason: declineReason(o), created_at: str(o.createdAt),
    }), idOf(o.card));
  }
  if (type === "authorization.code") {
    const sudoCardId = idOf(o.card);
    const code = str(o.code) ?? (typeof o.code === "number" ? String(o.code) : null);
    if (!sudoCardId || !code) return null;
    const base = (c: CardRef) => ({ card_id: c.id, customer_id: c.customer_id });
    return {
      sudoCardId, status: null,
      build: (c) => ({ type: "card.authorization_code", data: { ...base(c), code } }),
      stored: (c) => ({ type: "card.authorization_code", data: base(c) }),
    };
  }
  if (type === "card.updated" || type === "card.terminated") {
    const status = str(o.status) ?? (type === "card.terminated" ? "terminated" : null);
    if (!status) return null;
    return plain("card.updated", (c) => ({ card_id: c.id, customer_id: c.customer_id, status }), idOf(o._id), status);
  }
  return null;
}

/** Sudo sends the dashboard token in the Authorization header (with or without "Bearer "). */
export function sudoWebhookToken(headerValue: string | null, queryToken: string | null): string {
  const h = (headerValue ?? "").trim();
  return (h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : h) || (queryToken ?? "");
}
