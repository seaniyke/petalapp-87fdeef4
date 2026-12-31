/**
 * Quarter's own prices as the owner edits them on screen: a plain name for each one, the money it is in, and
 * the way a filled-in form becomes the saved rule. Pure; the server checks every rule again before saving.
 */
export type Band = { from: string; fee: string; platform: string };
export type PriceRule = Record<string, unknown>;

export const PRICE_NAME: Record<string, string> = {
  virtual_account: "Opening a naira account", bank_transfer: "Bank transfer", bank_deposit: "Money received by bank",
  crypto_withdrawal: "Sending crypto out", crypto_deposit: "Crypto received", conversion: "Crypto swap", crypto_buy: "Buying crypto with naira", crypto_sell: "Selling crypto for naira",
  vas_airtime: "Airtime", vas_data: "Data", vas_cable_tv: "TV", vas_utility: "Electricity",
  card_issuance: "Naira card", card_topup: "Naira card load", card_withdrawal: "Naira card withdrawal",
  usd_card_issuance: "Dollar card", usd_card_topup: "Dollar card load", usd_card_withdrawal: "Dollar card withdrawal",
  usd_account_opening: "Opening a dollar account", usd_deposit: "Dollars received", usd_conversion: "Dollars paid out",
  partner_payout: "Business cash-out", kyc_lookup: "BVN or NIN lookup", kyc_verification: "Identity check",
  support_resolution: "Customer helper use", starting_credit: "Free starting credit", cloud_day: "Running a business's app, per day used",
  wallet_funding: "Wallet deposit", wallet_transfer: "In-app transfer", savings_break: "Savings goal opened early", akawo_keep: "Akawo card closed (the day you keep)", wallet_receipt: "In-app money received", wallet_withdrawal: "Wallet to bank",
  connect_payment: "Payment collected by a link or Connect", connect_payout: "Paying a seller or business out",
};
const DOLLAR = new Set(["usd_card_issuance", "usd_card_topup", "usd_card_withdrawal", "usd_account_opening", "usd_deposit", "usd_conversion", "kyc_verification", "starting_credit", "support_resolution", "cloud_day"]);
/** The sign in front of this price's amounts. */
export const priceSign = (operation: string): string => (DOLLAR.has(operation) ? "$" : operation === "conversion" || operation === "crypto_buy" || operation === "crypto_sell" ? "USDT " : "₦");

/** Every figure the owner can change, in the order shown. `platform_only` is fixed and never offered. */
export const PRICE_FIELDS = [
  { key: "flat", label: "Fixed fee", kind: "money" }, { key: "percent", label: "Percent of the amount", kind: "pct" },
  { key: "min", label: "Lowest fee", kind: "money" }, { key: "cap", label: "Highest fee", kind: "money" },
  { key: "spread_bps", label: "Margin on the rate (%)", kind: "bps" }, { key: "usdt_fee", label: "Fixed fee per swap (USDT)", kind: "text" },
  { key: "partner_max_bps", label: "Most a business may add (%)", kind: "bps" }, { key: "partner_max_usdt", label: "Most a business may add (USDT)", kind: "text" },
  { key: "partner_pct", label: "Business's share of this fee (%)", kind: "pct" }, { key: "commission_partner_pct", label: "Business's share of the commission (%)", kind: "pct" },
  { key: "cost_markup_pct", label: "Added on top of the cost (%)", kind: "pct" }, { key: "free_per_month", label: "Free each month", kind: "count" },
] as const;
export type PriceKey = (typeof PRICE_FIELDS)[number]["key"];
export type PriceForm = { values: Partial<Record<PriceKey, string>>; bands: Band[] | null; platformOnly: boolean };

const DEC = /^\d+(\.\d+)?$/;
/** A saved rule as the form shows it. A price with nothing set is offered a fixed fee. */
export function priceForm(rule: PriceRule): PriceForm {
  const values: Partial<Record<PriceKey, string>> = {};
  for (const f of PRICE_FIELDS) {
    const v = rule[f.key];
    if (v === undefined || v === null) continue;
    values[f.key] = f.kind === "bps" ? String(Number(v) / 100) : String(v);
  }
  const tiers = Array.isArray(rule["tiers"]) ? (rule["tiers"] as Band[]).map((t) => ({ from: String(t.from), fee: String(t.fee), platform: String(t.platform) })) : null;
  if (!tiers && Object.keys(values).length === 0) values.flat = "0";
  return { values, bands: tiers, platformOnly: rule["platform_only"] === true };
}

/** The form as a rule to save, or the reason it cannot be saved. An emptied figure is left out of the rule. */
export function priceRule(form: PriceForm): { ok: true; rule: PriceRule } | { ok: false; message: string } {
  const rule: PriceRule = {};
  for (const f of PRICE_FIELDS) {
    const raw = (form.values[f.key] ?? "").trim();
    if (raw === "") continue;
    if (!DEC.test(raw)) return { ok: false, message: `${f.label}: use a plain number.` };
    const n = Number(raw);
    if (f.kind === "money" || f.kind === "text") rule[f.key] = raw;
    else if (f.kind === "pct") { if (n > (f.key === "cost_markup_pct" ? 1000 : 100)) return { ok: false, message: `${f.label}: that is too high.` }; rule[f.key] = n; }
    else if (f.kind === "bps") { if (n > 50) return { ok: false, message: `${f.label}: at most 50.` }; rule[f.key] = Math.round(n * 100); }
    else { if (!Number.isInteger(n)) return { ok: false, message: `${f.label}: use a whole number.` }; rule[f.key] = n; }
  }
  if (form.bands) {
    if (form.bands.length === 0) return { ok: false, message: "Keep at least one band." };
    const bands = form.bands.map((b) => ({ from: b.from.trim(), fee: b.fee.trim(), platform: b.platform.trim() }));
    if (bands.some((b) => !DEC.test(b.from) || !DEC.test(b.fee) || !DEC.test(b.platform))) return { ok: false, message: "Every band needs three plain numbers." };
    if (bands.some((b) => Number(b.platform) > Number(b.fee))) return { ok: false, message: "Quarter's part of a band cannot be more than the fee." };
    if (new Set(bands.map((b) => Number(b.from))).size !== bands.length) return { ok: false, message: "Two bands start at the same amount." };
    rule["tiers"] = [...bands].sort((a, b) => Number(a.from) - Number(b.from));
  }
  if (form.platformOnly) rule["platform_only"] = true;
  return { ok: true, rule };
}

/** One line saying what a price is now. */
export function priceLine(operation: string, rule: PriceRule): string {
  const sign = priceSign(operation), parts: string[] = [];
  const tiers = Array.isArray(rule["tiers"]) ? (rule["tiers"] as Band[]) : null;
  if (tiers?.length) parts.push(`${sign}${tiers[0]?.fee ?? "0"} to ${sign}${tiers[tiers.length - 1]?.fee ?? "0"} by amount`);
  if (rule["flat"] !== undefined && Number(rule["flat"]) > 0) parts.push(`${sign}${String(rule["flat"])}`);
  if (rule["percent"] !== undefined && Number(rule["percent"]) > 0) parts.push(`${String(rule["percent"])}%`);
  if (rule["spread_bps"] !== undefined && Number(rule["spread_bps"]) > 0) parts.push(`${Number(rule["spread_bps"]) / 100}% on the rate`);
  if (rule["commission_partner_pct"] !== undefined) parts.push(`business keeps ${String(rule["commission_partner_pct"])}% of commission`);
  return parts.length ? parts.join(" · ") : "No charge";
}
