/**
 * The dashboard's earnings screen: the periods a business can look at, the plain names of each service, and the
 * file it can download. Times follow Lagos (one hour ahead of UTC all year), where the banks are.
 */
export const PERIODS = ["today", "this_week", "last_week", "this_month", "last_month", "all"] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<Period, string> = { today: "Today", this_week: "This week", last_week: "Last week", this_month: "This month", last_month: "Last month", all: "All time" };
export const isPeriod = (v: unknown): v is Period => typeof v === "string" && (PERIODS as readonly string[]).includes(v);

/** One named month, such as 2026-11, for a question about a month that is neither this one nor the last. */
export type Month = `${number}-${number}`;
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
export const isMonth = (v: unknown): v is Month => typeof v === "string" && MONTH.test(v);
/** A period or a named month. */
export type When = Period | Month;
export const isWhen = (v: unknown): v is When => isPeriod(v) || isMonth(v);
const MONTH_NAME = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const whenLabel = (w: When): string => (isPeriod(w) ? PERIOD_LABEL[w] : `${MONTH_NAME[Number(w.slice(5)) - 1] ?? ""} ${w.slice(0, 4)}`);

const LAGOS = 3_600_000, DAY = 86_400_000;
/** The start (inclusive) and end (exclusive) of a period or named month; weeks start on Monday. `all` has neither. */
export function periodRange(period: When, now: number = Date.now()): { from?: string; to?: string } {
  if (period === "all") return {};
  if (isMonth(period)) {
    const y = Number(period.slice(0, 4)), m = Number(period.slice(5)) - 1;
    return { from: new Date(Date.UTC(y, m, 1) - LAGOS).toISOString(), to: new Date(Date.UTC(y, m + 1, 1) - LAGOS).toISOString() };
  }
  const local = new Date(now + LAGOS);
  const day = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const iso = (t: number) => new Date(t - LAGOS).toISOString();
  if (period === "today") return { from: iso(day) };
  const monday = day - ((local.getUTCDay() + 6) % 7) * DAY;
  if (period === "this_week") return { from: iso(monday) };
  if (period === "last_week") return { from: iso(monday - 7 * DAY), to: iso(monday) };
  const month = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1);
  if (period === "this_month") return { from: iso(month) };
  return { from: iso(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1)), to: iso(month) };
}

/** The services a business can filter by, in the words its owner uses. */
export const SERVICES = {
  transfers: ["bank_transfer"], deposits: ["bank_deposit"], wallet: ["wallet_funding", "wallet_transfer", "wallet_receipt", "wallet_withdrawal"], savings: ["savings_break", "akawo_keep"], airtime: ["vas_airtime"], data: ["vas_data"], tv: ["vas_cable_tv"], electricity: ["vas_utility"],
  crypto: ["conversion", "crypto_buy", "crypto_sell", "crypto_deposit", "crypto_withdrawal"], cards: ["card_issuance", "card_topup", "card_withdrawal", "usd_card_issuance", "usd_card_topup"],
  dollars: ["usd_account_opening", "usd_deposit", "usd_conversion"],
} as const;
export type Service = keyof typeof SERVICES;
export const SERVICE_LABEL: Record<Service, string> = { transfers: "Transfers", deposits: "Money in", wallet: "Wallet", savings: "Savings", airtime: "Airtime", data: "Data", tv: "TV", electricity: "Electricity", crypto: "Crypto", cards: "Cards", dollars: "Dollars" };
export const isService = (v: unknown): v is Service => typeof v === "string" && Object.hasOwn(SERVICES, v);
const KIND: Record<string, string> = {
  bank_transfer: "Transfer", bank_deposit: "Money in", vas_airtime: "Airtime", vas_data: "Data", vas_cable_tv: "TV subscription", vas_utility: "Electricity",
  conversion: "Crypto swap", crypto_buy: "Crypto bought", crypto_sell: "Crypto sold", crypto_deposit: "Crypto received", crypto_withdrawal: "Crypto sent", card_issuance: "Naira card", card_topup: "Naira card load", card_withdrawal: "Naira card withdrawal",
  usd_card_issuance: "Dollar card", usd_card_topup: "Dollar card load", usd_card_withdrawal: "Dollar card withdrawal", usd_account_opening: "Dollar account", usd_deposit: "Dollars received", usd_conversion: "Dollars paid out",
  virtual_account: "Account opened", wallet_funding: "Wallet loaded", wallet_transfer: "Sent in the app", savings_break: "Savings opened early", akawo_keep: "Akawo card closed", wallet_receipt: "Received in the app", wallet_withdrawal: "Wallet to bank", partner_payout: "Cash-out",
  connect_payment: "Payment collected", connect_payout: "Payout", connect_refund: "Payment sent back",
  reward_deposit: "Rewards deposit",
};
export const kindName = (kind: string): string => KIND[kind] ?? kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
/** Whether a statement line or payment belongs to a service filter. */
export const inService = (kind: string, service: Service | null | undefined): boolean => !service || (SERVICES[service] as readonly string[]).includes(kind);

export type ActivityRow = { id: string; kind: string; currency: string; amount: string; status: string; earned: string; created_at: string; fee?: string; customer_id?: string | null; customer_name?: string; customer_ref?: string };
const cell = (v: string) => {
  // A cell that starts like a formula is written as text, so a spreadsheet never runs it.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** The downloadable statement: one line per payment, newest first. */
export function activityCsv(rows: readonly ActivityRow[]): string {
  const lines = [["Date (UTC)", "Service", "Amount", "Currency", "Status", "Fee", "You earned", "Customer", "Your customer ID", "Reference"]];
  for (const r of rows) lines.push([r.created_at.slice(0, 19).replace("T", " "), kindName(r.kind), r.amount, r.currency.toUpperCase(), r.status, r.fee ?? "", r.earned, r.customer_name ?? "", r.customer_ref ?? "", r.id]);
  return lines.map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n";
}
