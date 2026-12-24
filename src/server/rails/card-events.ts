/**
 * Pure Sudo card activity mappers. Partners get an allow-listed projection only:
 * no cardholder identity, no account numbers, no raw provider payloads.
 */
type CardRef = { id: string; customer_id: string; /** Quarter's part of a float purchase's total processing fee. */ quarter_fee?: string };

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() && v.trim() !== "-" ? v.trim() : null);
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && Number.isFinite(Number(v)) ? Number(v) : 0);
const money = (v: unknown): string => Math.abs(num(v)).toFixed(2);
const idOf = (v: any): string | null => str(v) ?? str(v?._id);

function merchantOf(o: any) {
  const m = o?.merchant;
  if (!m || typeof m !== "object" || !str(m.name)) return null;
  return { name: str(m.name), category: str(m.category), city: str(m.city), country: str(m.country) };
}

const grouped = (n: number): string => { const [whole = "0", part = "00"] = Math.abs(n).toFixed(2).split("."); return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${part}`; };
/** An amount in words a customer reads: "₦1,250.00", "$12.00", otherwise the figure and its currency code. */
const words = (n: number, currency: string): string => (currency === "ngn" ? `₦${grouped(n)}` : currency === "usd" ? `$${grouped(n)}` : `${grouped(n)} ${currency.toUpperCase()}`);
/** How a payment was made, in plain words; unknown channels say nothing. */
const HOW: Record<string, string> = { web: "online", pos: "on a payment terminal", atm: "at a cash machine" };
/** A shop's name only when it reads as one: the card network sometimes sends a bare number. */
const shopName = (m: { name: string | null } | null): string | null => (m?.name && /[A-Za-z]/.test(m.name) ? m.name.slice(0, 60) : null);

/**
 * One sentence a business can show its customer as it is: what was paid, where, what the card provider added
 * (its charge and the VAT on that charge) and what left the card in all. Built only from the figures beside it.
 */
export function explainCardTransaction(t: { type: string; direction: string; total: number; purchase: number; fee: number; vat: number; quarter?: number; currency: string; merchant: { name: string | null } | null; channel: string | null }): string {
  const w = (n: number) => words(n, t.currency), shop = shopName(t.merchant), how = t.channel ? HOW[t.channel.toLowerCase()] : undefined, quarter = Math.abs(t.quarter ?? 0);
  if (t.direction === "credit") return t.type === "refund" ? `${w(t.total)} was returned to your card${shop ? ` by ${shop}` : ""}.` : `${w(t.total)} was added to your card.`;
  const totalFee = t.fee + t.vat + quarter;
  const extra = quarter > 0
    ? [`a ${w(totalFee)} total card processing fee${totalFee > 0 ? `, including ${t.fee > 0 ? `a ${w(t.fee)} provider charge` : "the provider's charge"}${t.vat > 0 ? ` and ${w(t.vat)} VAT` : ""}` : ""}`]
    : [...(t.fee > 0 ? [`a ${w(t.fee)} card processing fee`] : []), ...(t.vat > 0 ? [`${w(t.vat)} VAT`] : [])];
  // Figures that do not add up to the total are not broken down: only what left the card is said.
  if (Math.abs(t.purchase + totalFee - t.total) >= 0.005) return `${w(t.total)} left your card${shop ? ` for a payment to ${shop}` : ""}${how ? ` ${how}` : ""}.`;
  const first = t.purchase > 0 ? `You paid ${w(t.purchase)}${shop ? ` to ${shop}` : ""}${how ? ` ${how}` : ""}.` : "A card charge was taken.";
  if (!extra.length) return first;
  const added = `${extra.join(" and ")}${quarter > 0 ? "," : ""} ${extra.length > 1 ? "were" : "was"} added`;
  return `${first} ${added.charAt(0).toUpperCase()}${added.slice(1)}, so ${w(t.total)} left your card.`;
}

/** One sentence for a refused payment. Only a naira card is told nothing was taken: a dollar card's provider may charge for a refusal. */
export function explainDecline(amount: number, currency: string, reason: string): string {
  return `${amount > 0 ? `A payment of ${words(amount, currency)}` : "A payment"} was not approved. ${reason}${currency === "ngn" ? " No money was taken." : ""}`;
}

/**
 * One card purchase, refund or fee, as shown in history and sent in alerts. `amount` is everything that left (or
 * came back to) the card; `purchase_amount` is what the shop got, `fee` the card provider's charge for the payment
 * and `vat` the tax on that charge. A float purchase also carries `quarter_fee` and `total_fee`, so
 * purchase_amount + fee + vat + quarter_fee = amount. `explanation` says the same in words.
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
    amount: total.toFixed(2), currency, purchase_amount: purchase.toFixed(2), fee: fee.toFixed(2), vat: vat.toFixed(2),
    ...(quarter > 0 ? { quarter_fee: quarter.toFixed(2), total_fee: (fee + vat + quarter).toFixed(2) } : {}),
    merchant, channel, reference: str(o?.transactionMetadata?.reference),
    explanation: explainCardTransaction({ type, direction, total, purchase, fee, vat, quarter, currency, merchant, channel }),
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

  if (type === "transaction.created") return plain("card.transaction.successful", (c) => cardTransaction(o, c), idOf(o.card));
  if (type === "transaction.refund") return plain("card.transaction.refunded", (c) => cardTransaction(o, c), idOf(o.card));
  if (type === "authorization.declined") {
    return plain("card.transaction.declined", (c) => ({
      id: str(o._id), card_id: c.id, customer_id: c.customer_id,
      amount: money(o.amount), currency: (str(o.currency) ?? "NGN").toLowerCase(),
      merchant: merchantOf(o), channel: str(o.transactionMetadata?.channel),
      status: "declined", reason: declineReason(o),
      // A refused naira payment takes nothing; a dollar card's provider may charge for the refusal, so that is not promised.
      explanation: explainDecline(Math.abs(num(o.amount)) || Math.abs(num(o.pendingRequest?.amount)), (str(o.currency) ?? "NGN").toLowerCase(), declineReason(o)),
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
