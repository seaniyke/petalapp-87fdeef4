/**
 * Pure Sudo card activity mappers. Partners get an allow-listed projection only:
 * no cardholder identity, no account numbers, no raw provider payloads.
 */
type CardRef = { id: string; customer_id: string; /** Quarter's part of a float purchase's total processing fee. */ quarter_fee?: string };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() && v.trim() !== "-" ? v.trim() : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && Number.isFinite(Number(v)) ? Number(v) : 0);
const money = (v: unknown): string => Math.abs(num(v)).toFixed(2);
const idOf = (v: any): string | null => str(v) ?? str(v?._id);

/** Sudo also delivers refunds as transaction.created: positive amounts are credits. */
export const isCardRefund = (o: any): boolean => str(o?.type)?.toLowerCase() === "refund" || num(o?.amount) > 0;

export function merchantOf(o: any) {
  const m = o?.merchant;
  if (!m || typeof m !== "object" || !str(m.name)) return null;
  return { name: str(m.name), category: str(m.category), city: str(m.city), country: str(m.country) };
}

const grouped = (n: number): string => { const [whole = "0", part = "00"] = Math.abs(n).toFixed(2).split("."); return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${part}`; };
/** An amount in words a customer reads: "₦1,250.00", "$12.00", otherwise the figure and its currency code. */
export const words = (n: number, currency: string): string => (currency === "ngn" ? `₦${grouped(n)}` : currency === "usd" ? `$${grouped(n)}` : `${grouped(n)} ${currency.toUpperCase()}`);
/** One compact transaction summary; internal cost allocation never enters partner wording. */
export function explainCardTransaction(t: { type: string; direction: string; total: number; purchase: number; fee: number; vat: number; quarter?: number; currency: string; merchant: { name: string | null } | null; channel: string | null }): string {
  const w = (n: number) => words(n, t.currency);
  if (t.direction === "credit") return t.type === "refund" ? `${w(t.total)} returned to your card.` : `${w(t.total)} added to your card.`;
  const totalFee = t.fee + t.vat + Math.abs(t.quarter ?? 0);
  if (Math.abs(t.purchase + totalFee - t.total) >= 0.005) return `Total ${w(t.total)}.`;
  return `${w(t.purchase)} · Card fee ${w(totalFee)} · Total ${w(t.total)}.`;
}

/** What the shop asked for, without the card maker's own charges: its stated figure in the card's currency, otherwise the total less those charges. */
export function purchaseOf(o: any): number {
  const currency = (str(o?.currency) ?? "NGN").toLowerCase(), total = Math.abs(num(o?.amount));
  const same = !str(o?.merchantCurrency) || str(o?.merchantCurrency)!.toLowerCase() === currency;
  if (same && o?.merchantAmount !== undefined && o?.merchantAmount !== null && Math.abs(num(o.merchantAmount)) > 0) return Math.abs(num(o.merchantAmount));
  return Math.max(0, Math.round((total - Math.abs(num(o?.fee)) - Math.abs(num(o?.vat))) * 100) / 100);
}

/** One sentence for a refused payment. Only a naira card is told nothing was taken: a dollar card's provider may charge for a refusal. */
export function explainDecline(amount: number, currency: string, reason: string): string {
  return `${amount > 0 ? `A payment of ${words(amount, currency)}` : "A payment"} was not approved. ${reason}${currency === "ngn" ? " No money was taken." : ""}`;
}

/** One activity row per actual payment: amount = purchase_amount + combined fee.
 * Provider cost, tax and margin remain internal to settlement, never in this public projection.
 */
export function cardTransaction(o: any, card: CardRef) {
  const providerTotal = Math.abs(num(o?.amount)), fee = Math.abs(num(o?.fee)), vat = Math.abs(num(o?.vat));
  const type = str(o?.type) ?? "capture", direction = num(o?.amount) < 0 ? "debit" : "credit";
  const quarter = direction === "debit" ? Math.abs(num(card.quarter_fee)) : 0, total = providerTotal + quarter;
  const currency = (str(o?.currency) ?? "NGN").toLowerCase(), merchant = merchantOf(o), channel = str(o?.transactionMetadata?.channel);
  // The provider's own figure for the shop's part is used only when it is in the card's currency and adds up with its
  // charges to the provider's total; otherwise the shop's part is what is left after those charges. Quarter's fee is
  // added afterwards, so purchase_amount + fee + vat + quarter_fee = amount on a float purchase.
  const stated = o?.merchantAmount === undefined || o?.merchantAmount === null ? null : Math.abs(num(o.merchantAmount));
  const sameCurrency = !str(o?.merchantCurrency) || str(o?.merchantCurrency)!.toLowerCase() === currency;
  const purchase = stated !== null && sameCurrency && Math.abs(stated + fee + vat - providerTotal) < 0.005 ? stated : Math.max(0, Math.round((providerTotal - fee - vat) * 100) / 100);
  return {
    id: str(o?._id), card_id: card.id, customer_id: card.customer_id,
    type, direction,
    amount: total.toFixed(2), currency, purchase_amount: purchase.toFixed(2), fee: (fee + vat + quarter).toFixed(2),
    merchant, channel, reference: str(o?.transactionMetadata?.reference),
    explanation: explainCardTransaction({ type, direction, total, purchase, fee, vat, quarter, currency, merchant, channel }),
    created_at: str(o?.createdAt),
  };
}

/** The general partner ledger also lists float-card payments; never expose settlement allocation there. */
export function publicCardLedgerTransaction(row: Record<string, any>): Record<string, any> {
  if (row["kind"] === "card_withdrawal") { const { platform_share: _p, provider: _v, card_return_state: _s, card_return_from: _f, card_return_to: _t, card_return_checked_at: _c, ...rest } = row; return rest; }
  if (row["kind"] !== "card_purchase") return row;
  const { details, platform_share: _platform, provider: _provider, ...safe } = row;
  const providerAmount = Math.abs(num(row["amount"]));
  const margin = Math.abs(num(row["fee"]));
  const cost = Math.abs(num(details?.provider_fee)) + Math.abs(num(details?.provider_vat));
  return { ...safe, amount: (providerAmount + margin).toFixed(2), purchase_amount: Math.max(0, providerAmount - cost).toFixed(2), fee: (cost + margin).toFixed(2) };
}

/** Safe decline classification; the issuer's own wording is never forwarded. */
export function declineReason(o: any): string {
  const last = Array.isArray(o?.requestHistory) ? o.requestHistory[o.requestHistory.length - 1] : null;
  const text = [last?.narration, last?.reason, o?.narration, o?.reason].filter((v): v is string => typeof v === "string").join(" ").toLowerCase();
  if (/insufficient|no sufficient|not enough/.test(text)) return "Insufficient card balance.";
  if (/inactive|blocked|frozen|cancel|terminated|expired/.test(text)) return "Card is not active.";
  if (/limit/.test(text)) return "Spending limit exceeded.";
  if (/not[_ ]allowed|channel|category|restricted|spending[_ ]control/.test(text)) return "Transaction not allowed on this card.";
  if (/fraud/.test(text)) return "Stopped as a possible fraud attempt.";
  // What the shop sent did not match the card: the card maker's own check, named without its wording.
  const wrong = (v: unknown) => typeof v === "string" && /mis|no[_ ]?match|fail|incorrect|invalid/i.test(v);
  if (wrong(o?.verification?.pin)) return "Wrong card PIN.";
  if (wrong(o?.verification?.cvv)) return "Wrong security code.";
  if (wrong(o?.verification?.expiry)) return "Wrong expiry date.";
  return "Card issuer declined the transaction.";
}

type SudoCardEvent = {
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

  if (type === "transaction.created") return plain(isCardRefund(o) ? "card.transaction.refunded" : "card.transaction.successful", (c) => cardTransaction(o, c), idOf(o.card));
  if (type === "transaction.refund") return plain("card.transaction.refunded", (c) => cardTransaction(o, c), idOf(o.card));
  if (type === "authorization.declined") {
    return plain("card.transaction.declined", (c) => ({
      id: str(o._id), card_id: c.id, customer_id: c.customer_id,
      // The shop's amount: a refused payment carries no card fee, so the card maker's charges are left out of it.
      amount: (purchaseOf(o) || Math.abs(num(o.pendingRequest?.amount))).toFixed(2), currency: (str(o.currency) ?? "NGN").toLowerCase(),
      merchant: merchantOf(o), channel: str(o.transactionMetadata?.channel),
      status: "declined", reason: declineReason(o),
      // A refused naira payment takes nothing; a dollar card's provider may charge for the refusal, so that is not promised.
      explanation: explainDecline(purchaseOf(o) || Math.abs(num(o.pendingRequest?.amount)), (str(o.currency) ?? "NGN").toLowerCase(), declineReason(o)),
      created_at: str(o.createdAt),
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
