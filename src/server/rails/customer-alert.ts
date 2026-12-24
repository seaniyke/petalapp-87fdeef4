/**
 * Alerts to a business's own customers — pure rules, no I/O. A payment that went through becomes one email
 * (money in, money out, a bill paid, a card, dollars, crypto); so does a card payment or refusal, a payment that
 * failed after it was accepted, and a decided identity check; a changed PIN always does. One event is one email,
 * named by the event's own id, and an alert never says more than the customer already sees on their own screen.
 */
import { lagosDate, nairaText, receiptReference } from "./credit-alert";

export type AlertKind = "money_in" | "money_out" | "bill" | "card" | "pin_changed" | "card_spend" | "card_declined" | "money_back" | "dollar" | "crypto" | "identity";
export type Alert = {
  kind: AlertKind; subject: string; title: string; lead: string;
  figure: { label: string; value: string; unit: string; tone: "plain" | "good" | "warn" | "bad" } | null;
  rows: [string, string][]; note: string | null;
};
type Tx = { id?: unknown; kind?: unknown; status?: unknown; currency?: unknown; amount?: unknown; fee?: unknown; customer_id?: unknown; created_at?: unknown; details?: any };

const BILLS: Record<string, string> = { vas_airtime: "Airtime", vas_data: "Data", vas_cable_tv: "TV subscription", vas_utility: "Electricity" };

/** One alert per payment, whichever path saw it go through. */
export const alertKey = (txId: string) => `qalert-${txId}`;
export const pinAlertKey = (customerId: string, at: number) => `qpin-${customerId}-${at}`;
export const cardPinAlertKey = (cardId: string, at: number) => `qcardpin-${cardId}-${at}`;

/** Alerts follow the business's switch; a changed PIN and a payment that did not go through are always told. */
export const mayAlert = (kind: AlertKind, enabled: unknown): boolean => kind === "pin_changed" || kind === "money_back" || enabled !== false;

/** One email per payment that failed after it was accepted, per card event, and per identity result. */
export const reversalKey = (txId: string) => `qback-${txId}`;
export const cardAlertKey = (cardId: string, declined: boolean, eventId: string) => `qcard-${declined ? "declined-" : ""}${cardId}-${eventId}`;
/** Every declined-payment email for one card starts with this, so repeats can be spaced out. */
export const cardDeclinePrefix = (cardId: string) => `qcard-declined-${cardId}-`;
export const identityAlertKey = (verificationId: string, status: string) => `qid-${verificationId}-${status}`;
/** A shop that keeps retrying a refused card produces one email per card in this many minutes. */
export const DECLINE_QUIET_MINUTES = 10;

const grouped = (n: number, places: number) => { const [whole = "0", part = ""] = Math.abs(n).toFixed(places).split("."); return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${part ? `.${part}` : ""}`; };
/** "$1,250.00" */
export const usdText = (v: unknown): string => { const n = Number(v ?? 0); return `$${grouped(Number.isFinite(n) ? n : 0, 2)}`; };
/** "0.0125 BTC": up to eight places, without trailing zeros. */
export function coinText(v: unknown, coin: unknown): string {
  const n = Number(v ?? 0), [whole = "0", part = ""] = grouped(Number.isFinite(n) ? n : 0, 8).split(".");
  const rest = part.replace(/0+$/, "");
  return `${whole}${rest ? `.${rest}` : ""} ${String(coin ?? "").toUpperCase()}`.trim();
}
/** An amount in the words of its own currency. */
export const moneyText = (v: unknown, currency: unknown): string => {
  const cur = String(currency ?? "").toLowerCase();
  return cur === "ngn" ? nairaText(v) : cur === "usd" ? usdText(v) : coinText(v, cur);
};
const positive = (v: unknown): number | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null; };
const word = (v: unknown, max = 60): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

const last4 = (v: unknown) => { const s = String(v ?? "").replace(/\D/g, ""); return s.length >= 4 ? `Account ending ${s.slice(-4)}` : null; };

/** The alert for one ledger row, or null when it calls for none (not through yet, not naira, no customer, not a kind customers are told about). */
export function alertFor(tx: Tx, businessName: string): Alert | null {
  if (tx.status !== "successful" || !tx.customer_id || !tx.id) return null;
  const kind = String(tx.kind ?? ""), amount = Number(tx.amount ?? 0), fee = Number(tx.fee ?? 0);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const other = dollarAlert(tx, businessName) ?? cryptoAlert(tx, businessName);
  if (other) return other;
  if (String(tx.currency ?? "").toLowerCase() !== "ngn") return null;
  const money = nairaText(amount);
  const tail: [string, string][] = [["Date", lagosDate(tx.created_at)], ["Reference", receiptReference(String(tx.id))]];
  // A fee is shown only when it was really taken from the customer.
  const feeRow: [string, string][] = Number.isFinite(fee) && fee > 0 && tx.details?.fee_collection === "collected" ? [["Fee", nairaText(fee)]] : [];

  if (kind === "bank_deposit" && amount > 0) return {
    kind: "money_in", subject: `${money} arrived in your ${businessName} account`, title: "Money arrived.", lead: `${money} was paid into your ${businessName} account.`,
    figure: { label: "Money in", value: money, unit: "naira", tone: "good" }, rows: [["Amount", money], ...tail], note: null,
  };
  // A wallet: money loaded by bank transfer, received from another customer, or sent to one.
  if (kind === "virtual_account" && tx.details?.funding === "wallet" && amount > fee) {
    const kept = nairaText(amount - (Number.isFinite(fee) && fee > 0 ? fee : 0));
    return {
      kind: "money_in", subject: `${kept} added to your ${businessName} wallet`, title: "Money added.", lead: `${kept} was added to your ${businessName} wallet.`,
      figure: { label: "Money in", value: kept, unit: "naira", tone: "good" }, rows: [["Paid in", money], ...(fee > 0 ? [["Fee", nairaText(fee)] as [string, string]] : []), ["Added", kept], ...tail], note: null,
    };
  }
  if (kind === "wallet_receipt" && amount > 0) return {
    kind: "money_in", subject: `${money} was sent to you on ${businessName}`, title: "Money received.", lead: `Another ${businessName} customer sent you ${money}.`,
    figure: { label: "Money in", value: money, unit: "naira", tone: "good" }, rows: [["Amount", money], ...tail], note: null,
  };
  if (kind === "wallet_transfer" && amount > 0) return {
    kind: "money_out", subject: `You sent ${money} on ${businessName}`, title: "Your money was sent.", lead: `${money} went to another ${businessName} customer.`,
    figure: { label: "Money out", value: money, unit: "naira", tone: "plain" }, rows: [["Amount", money], ...feeRow, ...tail], note: null,
  };
  if (kind === "bank_transfer" && amount > 0) {
    const to = last4(tx.details?.beneficiary);
    return {
      kind: "money_out", subject: `You sent ${money} from ${businessName}`, title: "Your transfer was sent.", lead: `${money} left your ${businessName} account.`,
      figure: { label: "Money out", value: money, unit: "naira", tone: "plain" }, rows: [["Amount", money], ...feeRow, ...(to ? [["To", to] as [string, string]] : []), ...tail], note: null,
    };
  }
  const bill = BILLS[kind];
  if (bill && amount > 0) return {
    kind: "bill", subject: `${bill} paid: ${money}`, title: `${bill} paid.`, lead: `${money} was paid for ${bill.toLowerCase()} from your ${businessName} account.`,
    figure: { label: bill, value: money, unit: "naira", tone: "plain" }, rows: [["Paid for", bill], ["Amount", money], ...feeRow, ...tail], note: null,
  };
  if (kind === "card_issuance") return {
    kind: "card", subject: `Your ${businessName} card is ready`, title: "Your card is ready.", lead: `Your new ${businessName} naira card is ready to use. Load it, then pay online with it.`,
    figure: null, rows: [...feeRow, ...tail], note: null,
  };
  if (kind === "card_topup" && amount > 0) return {
    kind: "card", subject: `${money} loaded on your ${businessName} card`, title: "Your card was loaded.", lead: `${money} moved from your ${businessName} account onto your card.`,
    figure: { label: "Card loaded", value: money, unit: "on your card", tone: "good" }, rows: [["Amount", money], ...feeRow, ...tail], note: null,
  };
  return null;
}

const stamp = (tx: Tx): [string, string][] => [["Date", lagosDate(tx.created_at)], ["Reference", receiptReference(String(tx.id))]];

/** Dollars paid into a dollar account, or dollars withdrawn from it. */
function dollarAlert(tx: Tx, businessName: string): Alert | null {
  if (String(tx.currency ?? "").toLowerCase() !== "usd") return null;
  const kind = String(tx.kind ?? ""), amount = positive(tx.amount), fee = positive(tx.fee) ?? 0;
  if (!amount) return null;
  if (kind === "usd_deposit") {
    const kept = fee < amount ? amount - fee : 0, from = word(tx.details?.payer?.name), bank = word(tx.details?.payer?.bank);
    if (kept <= 0) return null;
    return {
      kind: "dollar", subject: `${usdText(kept)} arrived in your ${businessName} dollar account`, title: "Dollars arrived.", lead: `${usdText(kept)} was added to your ${businessName} dollar balance.`,
      figure: { label: "Dollars in", value: usdText(kept), unit: "added to your balance", tone: "good" },
      rows: [["Paid in", usdText(amount)], ...(fee > 0 ? [["Fee", usdText(fee)] as [string, string]] : []), ["Added to your balance", usdText(kept)], ...(from ? [["From", from] as [string, string]] : []), ...(bank ? [["Their bank", bank] as [string, string]] : []), ...stamp(tx)],
      note: null,
    };
  }
  if (kind === "usd_conversion") {
    const got = positive(tx.details?.receives?.amount), cur = word(tx.details?.receives?.currency, 6), rate = positive(tx.details?.rate);
    const paid = got && cur ? moneyText(got, cur) : null, to = word(tx.details?.destination?.account, 24);
    return {
      kind: "dollar", subject: `Your ${usdText(amount)} withdrawal from ${businessName} was paid`, title: "Your dollars were paid out.",
      lead: paid ? `${usdText(amount)} from your ${businessName} dollar balance was paid to you as ${paid}.` : `${usdText(amount)} from your ${businessName} dollar balance was paid out to you.`,
      figure: { label: "Dollars out", value: usdText(amount), unit: paid ? `paid to you as ${paid}` : "paid out", tone: "plain" },
      rows: [["Exchanged", usdText(amount)], ...(fee > 0 ? [["Withdrawal fee", usdText(fee)] as [string, string]] : []), ...(paid ? [["You received", paid] as [string, string]] : []), ...(rate && cur ? [["Rate", `${moneyText(rate, cur)} per $1`] as [string, string]] : []), ...(to ? [["To", to] as [string, string]] : []), ...stamp(tx)],
      note: null,
    };
  }
  return null;
}

/** A swap between a coin and naira (or two coins), or coins bought with naira. */
function cryptoAlert(tx: Tx, businessName: string): Alert | null {
  const kind = String(tx.kind ?? ""), cur = String(tx.currency ?? "").toLowerCase();
  let gave: number | null, gaveIn: string | null, got: number | null, gotIn: string | null, rate: string | null = null;
  if (kind === "conversion") {
    gave = positive(tx.details?.from_amount); gaveIn = word(tx.details?.from_currency, 10)?.toLowerCase() ?? null; got = positive(tx.amount); gotIn = cur || null;
  } else if (kind === "crypto_buy" && cur === "ngn") {
    gave = positive(tx.amount); gaveIn = "ngn"; got = positive(tx.details?.coins); gotIn = word(tx.details?.coin, 10)?.toLowerCase() ?? null;
    const fixed = positive(tx.details?.rate);
    if (fixed && gotIn) rate = `${nairaText(fixed)} per 1 ${gotIn.toUpperCase()}`;
  } else if (kind === "crypto_sell" && cur === "ngn") {
    gave = positive(tx.details?.coins); gaveIn = word(tx.details?.coin, 10)?.toLowerCase() ?? null; got = positive(tx.amount); gotIn = "ngn";
    const fixed = positive(tx.details?.rate);
    if (fixed && gaveIn) rate = `${nairaText(fixed)} per 1 ${gaveIn.toUpperCase()}`;
  } else return null;
  if (!gave || !got || !gaveIn || !gotIn || gaveIn === gotIn) return null;
  // A rate is shown only where one side is naira, as naira for one coin.
  if (!rate && gotIn === "ngn") rate = `${nairaText(got / gave)} per 1 ${gaveIn.toUpperCase()}`;
  if (!rate && gaveIn === "ngn") rate = `${nairaText(gave / got)} per 1 ${gotIn.toUpperCase()}`;
  const paid = moneyText(gave, gaveIn), received = moneyText(got, gotIn), bought = gaveIn === "ngn";
  return {
    kind: "crypto", subject: bought ? `You bought ${received} with ${businessName}` : `You exchanged ${paid} for ${received}`,
    title: bought ? "Your crypto is in your wallet." : "Your exchange is done.", lead: `${paid} became ${received} in your ${businessName} account.`,
    figure: { label: "You received", value: gotIn === "ngn" || gotIn === "usd" ? received : coinText(got, ""), unit: gotIn === "ngn" ? "naira" : gotIn.toUpperCase(), tone: "good" },
    rows: [["You paid", paid], ["You received", received], ...(rate ? [["Rate", rate] as [string, string]] : []), ...stamp(tx)], note: null,
  };
}

/**
 * The alert for a payment that was accepted and later did not go through (the row moved from waiting to
 * failed). A payment refused on the spot gets none: the customer saw that on their screen.
 */
export function reversalFor(tx: Tx, businessName: string): Alert | null {
  if (tx.status !== "failed" || !tx.customer_id || !tx.id) return null;
  const kind = String(tx.kind ?? ""), cur = String(tx.currency ?? "").toLowerCase(), amount = positive(tx.amount);
  if (!amount) return null;
  if (kind === "bank_transfer" && cur === "ngn") {
    const money = nairaText(amount), to = last4(tx.details?.beneficiary);
    return {
      kind: "money_back", subject: `Your ${money} transfer from ${businessName} did not go through`, title: "Your transfer did not go through.",
      // Only the amount sent is said to come back: a fee already taken is shown as taken, never promised back.
      lead: `The bank did not complete your ${money} transfer from your ${businessName} account. The ${money} is returned to your account.`,
      figure: { label: "Not sent", value: money, unit: "naira", tone: "bad" },
      rows: [["Amount", money], ...(positive(tx.fee) && tx.details?.fee_collection === "collected" ? [["Fee charged", nairaText(tx.fee)] as [string, string]] : []), ...(to ? [["To", to] as [string, string]] : []), ...stamp(tx)],
      note: `Check your balance. If the money is not back within a day, contact ${businessName}.`,
    };
  }
  if (kind === "usd_conversion" && cur === "usd") {
    const money = usdText(amount);
    return {
      kind: "money_back", subject: `Your ${money} withdrawal from ${businessName} was not paid`, title: "Your withdrawal was not paid.",
      lead: `Your ${money} withdrawal could not be paid out, so the dollars are back in your ${businessName} dollar balance. No fee was taken.`,
      figure: { label: "Not paid", value: money, unit: "back in your balance", tone: "bad" }, rows: [["Amount", money], ...stamp(tx)], note: "You can try again from your account.",
    };
  }
  return null;
}

type CardEvent = { type?: unknown; data?: Record<string, any> | null };
/**
 * The alert for something that happened on a card: a payment, a refund or a refused payment. `ending` is the
 * card's last four digits when known. One-time codes, card charges and status changes get none.
 */
export function cardAlert(event: CardEvent, businessName: string, ending: string | null): Alert | null {
  const type = String(event.type ?? ""), d = event.data ?? {}, amount = positive(d["amount"]);
  if (!amount) return null;
  // A shop name made only of digits is a reference number, which tells the cardholder nothing.
  const named = word(d["merchant"]?.name, 50), shop = named && /[a-z]/i.test(named) ? named : null;
  const money = moneyText(amount, d["currency"]);
  const card = ending ? `Card ending ${ending}` : null, at = shop ? ` at ${shop}` : "";
  const rows = (first: [string, string][]): [string, string][] => [...first, ...(shop ? [["Where", shop] as [string, string]] : []), ...(card ? [["Card", card] as [string, string]] : []), ["Date", lagosDate(d["created_at"])]];
  if (type === "card.transaction.declined") {
    const reason = word(d["reason"], 80) ?? "Card issuer declined the transaction.";
    return {
      kind: "card_declined", subject: `Your ${businessName} card was declined${at}`, title: "Your card was declined.", // A refused dollar payment can carry a charge, so only a naira card is told nothing was taken.
      lead: `A payment of ${money}${at} with your ${businessName} card did not go through. ${String(d["currency"] ?? "").toLowerCase() === "ngn" ? "No money was taken." : "The shop was not paid. A small charge may apply for a refused payment."}`,
      figure: { label: "Declined", value: money, unit: shop ?? "card payment", tone: "bad" }, rows: rows([["Amount", money], ["Why", reason]]),
      note: /balance/i.test(reason) ? "Load your card, then try the payment again." : /not active/i.test(reason) ? "Open your account to check your card." : null,
    };
  }
  if (type === "card.transaction.refunded") return {
    kind: "card_spend", subject: `${money} returned to your ${businessName} card`, title: "Money came back to your card.", lead: `${money}${shop ? ` from ${shop}` : ""} was returned to your ${businessName} card.`,
    figure: { label: "Returned", value: money, unit: shop ?? "to your card", tone: "good" }, rows: rows([["Amount", money]]), note: null,
  };
  // A payment is something a shop took: money added to the card by its owner is told by the card-loaded email.
  if (type === "card.transaction.successful" && (d["direction"] === "debit" || named)) {
    // One payment, one email: what the shop took, one card fee, and the total. Nothing about how the fee is made up.
    const bought = positive(d["purchase_amount"]), fee = positive(d["fee"]);
    const split = bought && fee && Math.abs(bought + fee - amount) < 0.005;
    const paid = split ? moneyText(bought, d["currency"]) : money;
    return {
      kind: "card_spend", subject: `You paid ${paid}${at}`, title: "You paid with your card.", lead: `${paid} was paid${at} with your ${businessName} card.`,
      figure: { label: "Card payment", value: money, unit: split ? "total with card fee" : shop ?? "card payment", tone: "plain" },
      rows: rows(split ? [["Amount", paid], ["Card fee", moneyText(fee, d["currency"])], ["Total", money]] : [["Amount", money]]),
      note: `If this was not you, freeze the card in your account and contact ${businessName}.`,
    };
  }
  return null;
}

const WHY: Record<string, string> = {
  name_mismatch: "The name on the document is not the name on your account.", name_unreadable: "The name on the document could not be read.",
  owner_declined: "The document could not be accepted.",
};
/** The alert for an identity check that was decided: confirmed, or not accepted. A check still being looked at gets none. */
export function identityAlert(status: unknown, reason: unknown, businessName: string, at: unknown): Alert | null {
  if (status === "verified") return {
    kind: "identity", subject: `Your identity is confirmed with ${businessName}`, title: "Your identity is confirmed.",
    lead: `Your ${businessName} account is verified. Your new limits show in your account.`, figure: null, rows: [["Result", "Confirmed"], ["Date", lagosDate(at)]], note: null,
  };
  if (status === "declined") return {
    kind: "identity", subject: `We could not confirm your identity with ${businessName}`, title: "We could not confirm your identity.",
    lead: `Your identity check with ${businessName} was not accepted. ${(typeof reason === "string" && WHY[reason]) || "The photo or document could not be accepted."}`,
    figure: null, rows: [["Result", "Not confirmed"], ["Date", lagosDate(at)]],
    note: "You can try again from your account. Use a clear photo of a valid ID, in good light, and the same name as on your account.",
  };
  return null;
}

/** The alert for a PIN that was just chosen (`first`) or changed. It never carries the PIN. */
export function pinAlert(first: boolean, businessName: string, at: unknown): Alert {
  return {
    kind: "pin_changed", subject: first ? `Your ${businessName} PIN is set` : `Your ${businessName} PIN was changed`,
    title: first ? "Your PIN is set." : "Your PIN was changed.",
    lead: first ? `You chose the PIN that approves payments from your ${businessName} account.` : `The PIN that approves payments from your ${businessName} account was changed.`,
    figure: null, rows: [["Date", lagosDate(at)]], note: "Your money cannot move without this PIN.",
  };
}

/** The alert for a card whose own PIN was just changed. It never carries the PIN. */
export function cardPinAlert(businessName: string, ending: string | null, at: unknown): Alert {
  return {
    kind: "pin_changed", subject: `Your ${businessName} card PIN was changed`,
    title: "Your card PIN was changed.",
    lead: `The PIN that approves payments made with your ${businessName} card was changed.`,
    figure: null, rows: [...(ending ? [["Card", `Card ending ${ending}`] as [string, string]] : []), ["Date", lagosDate(at)]],
    note: "If this wasn't you, freeze the card from your account straight away.",
  };
}
