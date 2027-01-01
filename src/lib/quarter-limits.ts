/**
 * The words and figures of the owner's Limits screen: how a limit is shown, and how what the owner types becomes
 * the figure that is saved. An empty box means "no limit"; the server checks every figure again.
 */
export type LimitField = { key: string; label: string; short: string; sign: "₦" | "$" };

export const LEVEL_FIELDS: readonly LimitField[] = [
  { key: "single_transfer_ngn", label: "Most sent at one time", short: "At one time", sign: "₦" },
  { key: "daily_transfer_ngn", label: "Most sent in a day", short: "In a day", sign: "₦" },
  { key: "max_balance_ngn", label: "Most the account can hold", short: "Can hold", sign: "₦" },
];
export const WALLET_FIELDS: readonly LimitField[] = [
  { key: "max_balance_ngn", label: "Most the wallet can hold", short: "Can hold", sign: "₦" },
  { key: "daily_wallet_transfer_ngn", label: "Most sent to other customers in a day", short: "To other customers, a day", sign: "₦" },
  { key: "daily_own_bank_ngn", label: "Most withdrawn to their own bank account in a day", short: "To their own bank, a day", sign: "₦" },
  { key: "daily_crypto_send_usd", label: "Most crypto sent out in a day", short: "Crypto sent out, a day", sign: "$" },
];

export const LEVEL_PROOF: Record<number, string> = {
  0: "Name, email and phone only",
  1: "BVN or NIN confirmed by the bank",
  2: "ID document and selfie checked",
  3: "Proof of address checked",
};
const OPENS: Record<string, string> = {
  bank_account: "Bank account", bill_payments: "Bills", bank_transfer: "Sending to any bank", wallet_transfer: "Sending to other customers",
  own_bank_withdrawal: "Withdrawing to their own bank", ngn_card: "Naira card", usd_card: "Dollar card", usd_account: "Dollar account", crypto: "Crypto",
};
/** What a level opens, in plain words, in one fixed order. */
export const opensLine = (products: readonly string[]): string => Object.keys(OPENS).filter((k) => products.includes(k)).map((k) => OPENS[k] as string).join(" · ");

const grouped = (v: string): string => {
  const [whole = "0", cents] = v.split(".");
  const n = whole.replace(/^0+(?=\d)/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return cents && Number(cents) > 0 ? `${n}.${cents.padEnd(2, "0")}` : n;
};
/** A saved limit as the screen shows it. */
export function limitText(value: string | null | undefined, sign: "₦" | "$" = "₦"): string {
  if (value === null || value === undefined) return "No limit";
  return Number(value) === 0 ? "None" : `${sign}${grouped(value)}`;
}

/** What was typed, as the figure to save: empty is no limit, commas and the sign are ignored, anything else odd is refused. */
export function limitValue(typed: string): { ok: true; value: string | null } | { ok: false } {
  const t = typed.replace(/[₦$,\s]/g, "");
  if (t === "") return { ok: true, value: null };
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return { ok: false };
  const [whole = "0", cents] = t.split(".");
  const w = whole.replace(/^0+(?=\d)/, "");
  return { ok: true, value: cents && Number(cents) > 0 ? `${w}.${cents}` : w };
}

export type LimitForm = Record<string, string>;
export const limitForm = (fields: readonly LimitField[], limits: Record<string, string | null | undefined>): LimitForm =>
  Object.fromEntries(fields.map((f) => [f.key, limits[f.key] ?? ""]));

/** The whole form as figures to save, or the first box that cannot be read. */
export function limitsFrom(fields: readonly LimitField[], form: LimitForm): { ok: true; limits: Record<string, string | null> } | { ok: false; message: string } {
  const limits: Record<string, string | null> = {};
  for (const f of fields) {
    const v = limitValue(form[f.key] ?? "");
    if (!v.ok) return { ok: false, message: `"${f.label}" is not a figure. Use plain numbers, or leave it empty for no limit.` };
    limits[f.key] = v.value;
  }
  return { ok: true, limits };
}
/** One line saying what is about to be saved. */
export const limitsLine = (fields: readonly LimitField[], limits: Record<string, string | null>): string =>
  fields.map((f) => `${f.short}: ${limitText(limits[f.key], f.sign)}`).join(" · ");
