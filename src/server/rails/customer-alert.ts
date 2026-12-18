/**
 * Alerts to a business's own customers — pure rules, no I/O. A payment that went through in naira becomes one
 * email (money in, money out, a bill paid, a card); a changed PIN always does. One payment is one email, named
 * by the payment's own id, and an alert never says more than the customer already sees on their own screen.
 */
import { lagosDate, nairaText, receiptReference } from "./credit-alert";

export type AlertKind = "money_in" | "money_out" | "bill" | "card" | "pin_changed";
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

/** Money and card alerts follow the business's switch; a changed PIN is always told. */
export const mayAlert = (kind: AlertKind, enabled: unknown): boolean => kind === "pin_changed" || enabled !== false;

const last4 = (v: unknown) => { const s = String(v ?? "").replace(/\D/g, ""); return s.length >= 4 ? `Account ending ${s.slice(-4)}` : null; };

/** The alert for one ledger row, or null when it calls for none (not through yet, not naira, no customer, not a kind customers are told about). */
export function alertFor(tx: Tx, businessName: string): Alert | null {
  if (tx.status !== "successful" || String(tx.currency ?? "").toLowerCase() !== "ngn" || !tx.customer_id || !tx.id) return null;
  const kind = String(tx.kind ?? ""), amount = Number(tx.amount ?? 0), fee = Number(tx.fee ?? 0);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const money = nairaText(amount);
  const tail: [string, string][] = [["Date", lagosDate(tx.created_at)], ["Reference", receiptReference(String(tx.id))]];
  // A fee is shown only when it was really taken from the customer.
  const feeRow: [string, string][] = Number.isFinite(fee) && fee > 0 && tx.details?.fee_collection === "collected" ? [["Fee", nairaText(fee)]] : [];

  if (kind === "bank_deposit" && amount > 0) return {
    kind: "money_in", subject: `${money} arrived in your ${businessName} account`, title: "Money arrived.", lead: `${money} was paid into your ${businessName} account.`,
    figure: { label: "Money in", value: money, unit: "naira", tone: "good" }, rows: [["Amount", money], ...tail], note: null,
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

/** The alert for a PIN that was just chosen (`first`) or changed. It never carries the PIN. */
export function pinAlert(first: boolean, businessName: string, at: unknown): Alert {
  return {
    kind: "pin_changed", subject: first ? `Your ${businessName} PIN is set` : `Your ${businessName} PIN was changed`,
    title: first ? "Your PIN is set." : "Your PIN was changed.",
    lead: first ? `You chose the PIN that approves payments from your ${businessName} account.` : `The PIN that approves payments from your ${businessName} account was changed.`,
    figure: null, rows: [["Date", lagosDate(at)]], note: "Your money cannot move without this PIN.",
  };
}
