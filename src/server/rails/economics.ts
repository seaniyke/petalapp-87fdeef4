/**
 * Rails economics — pure rules, no I/O.
 *
 * Every billable operation has a fee rule: flat + percent of amount, clamped
 * to [min, cap]. The numbers in force are the platform rows in `rails_fee_defaults`
 * (read by pricing.server.ts); DEFAULT_SCHEDULE below is only the fallback used when a row
 * is missing or unreadable. The fee is split: the partner keeps `revenue_share_pct` of
 * it, the platform keeps the rest. Conversions also carry a spread (bps) on
 * the provider rate. All money is handled as decimal strings via scaled
 * BigInt so kobo and satoshis never drift.
 */

import { z } from "zod";

export const OPERATIONS = [
  "virtual_account",
  "bank_transfer",
  "bank_deposit",
  "crypto_withdrawal",
  "crypto_deposit",
  "conversion",
  "crypto_buy",
  "crypto_sell",
  "vas_airtime",
  "vas_data",
  "vas_cable_tv",
  "vas_utility",
  "card_issuance",
  "card_topup",
  "card_purchase",
  "card_withdrawal",
  "usd_card_issuance",
  "usd_card_topup",
  "usd_card_withdrawal",
  "usd_account_opening",
  "usd_deposit",
  "usd_conversion",
  "partner_payout",
  "kyc_lookup",
  "kyc_verification",
  "support_resolution",
  "starting_credit",
  "cloud_day",
  "wallet_funding",
  "wallet_transfer",
  "savings_break",
  "akawo_keep",
  "wallet_receipt",
  "wallet_withdrawal",
  "connect_payment",
  "connect_payout",
  "reward_deposit",
] as const;
export type Operation = (typeof OPERATIONS)[number];

export type FeeRule = {
  flat?: string; // in the transaction currency
  percent?: number; // 1.5 = 1.5%
  min?: string;
  cap?: string;
  /** Conversions only: flat fee per buy/sell, in USDT; split with the partner by revenue share. */
  usdt_fee?: string;
  /** Conversions, platform rule only: the highest exchange fee (bps) a partner may add on top for itself. */
  partner_max_bps?: number;
  /** The highest fixed fee, in USDT, a partner may charge per swap instead of a percentage. */
  partner_max_usdt?: string;
  spread_bps?: number; // conversions only: markup on the provider rate (buys pay rate × (1+bps), sells get rate × (1−bps))
  /** Amount bands: the band with the highest `from` <= amount sets a fixed fee and the platform's fixed part of it. */
  tiers?: { from: string; fee: string; platform: string }[];
  /** Fixed partner share of this fee (%), overriding the partner's revenue share. */
  partner_pct?: number;
  /** Bill payments: the partner's share (%) of the provider's commission or collected discount. */
  commission_partner_pct?: number;
  /** Platform rule only: the fee and margin of this operation are never shared, whatever a partner's schedule says. */
  platform_only?: boolean;
  /** Assistant use: what is added (%) on top of the provider's cost when it is charged to a business's credit. */
  cost_markup_pct?: number;
  /** Assistant use: how many covered notices a business gets free each month before it is charged. */
  free_per_month?: number;
  /** The partner's own price on top of this rule, filled in by `effectiveSchedule` from its saved markups; never stored on a rule. */
  markup_flat?: string;
  markup_percent?: number;
};

const Dec = z.string().regex(/^\d+(\.\d+)?$/);
/** The one validated shape of a fee rule, for platform rows and partner overrides alike. */
export const FeeRuleZ = z.object({
  flat: Dec.optional(),
  percent: z.number().min(0).max(100).optional(),
  min: Dec.optional(),
  cap: Dec.optional(),
  usdt_fee: Dec.optional(),
  spread_bps: z.number().int().min(0).max(5000).optional(),
  partner_max_bps: z.number().int().min(0).max(5000).optional(),
  partner_max_usdt: Dec.optional(),
  tiers: z.array(z.object({ from: Dec, fee: Dec, platform: Dec })).max(20).optional(),
  partner_pct: z.number().min(0).max(100).optional(),
  commission_partner_pct: z.number().min(0).max(100).optional(),
  platform_only: z.boolean().optional(),
  cost_markup_pct: z.number().min(0).max(1000).optional(),
  free_per_month: z.number().int().min(0).max(100_000).optional(),
});

/** Agreed NGN bank-transfer bands (30 Nov 2026). */
export const BANK_TRANSFER_TIERS = [
  { from: "0", fee: "15", platform: "10" },
  { from: "5000", fee: "25", platform: "15" },
  { from: "20000", fee: "50", platform: "30" },
  { from: "1000000", fee: "100", platform: "50" },
];
export type FeeSchedule = Partial<Record<Operation, FeeRule>>;

/** Fallback platform rules (the database rows win); a partner's own schedule overrides per operation. */
export const DEFAULT_SCHEDULE: FeeSchedule = {
  virtual_account: { flat: "0" },
  bank_transfer: { tiers: BANK_TRANSFER_TIERS },
  bank_deposit: { flat: "0" }, // No deposit fee (13 Dec 2026).
  crypto_withdrawal: { flat: "0" },
  crypto_deposit: { flat: "0" },
  // Crypto (16 Dec 2026): the rate margin is the platform's only income, no flat fee; each partner adds its own exchange fee and keeps all of it.
  conversion: { spread_bps: 200, usdt_fee: "0", partner_max_bps: 500, partner_max_usdt: "5" },
  // Buying crypto with naira: priced by the conversion rule (rate margin + the partner's own exchange fee); no fee of its own.
  crypto_buy: { flat: "0" },
  crypto_sell: { flat: "0" },
  // Floor prices (17 Dec 2026): the platform's price is all the platform's; each partner adds its own price on top and keeps all of that.
  // Airtime and data carry no fee from anyone; the provider's commission is the one thing shared with the partner.
  vas_airtime: { flat: "0", commission_partner_pct: 50 },
  vas_data: { flat: "0", commission_partner_pct: 50 },
  vas_cable_tv: { flat: "50", partner_pct: 0 },
  vas_utility: { flat: "50", partner_pct: 0 },
  card_issuance: { flat: "500", partner_pct: 0 },
  // No fee on loading a naira card: it draws on the customer's own bank account (17 Dec 2026).
  card_topup: { flat: "0" },
  // Successful float-card purchases: ₦20 total, including the provider's charge and VAT; Quarter keeps the rest (24 Dec 2026).
  card_purchase: { flat: "20", partner_pct: 0, platform_only: true },
  // Taking money off a company-float card: ₦50 out of the amount taken, all Quarter's; a business adds its own on top (25 Dec 2026).
  card_withdrawal: { flat: "50", partner_pct: 0 },
  // USD cards (15 Dec 2026): rules are in dollars, charged in naira at the customer rate; fees and exchange margin are 100% platform.
  usd_card_issuance: { flat: "3", partner_pct: 0, platform_only: true }, // provider charges $2 per card; owner chose $3 on 17 Dec 2026
  usd_card_topup: { percent: 1.5, min: "0.50", partner_pct: 0, platform_only: true, spread_bps: 300 }, // spread_bps: exchange margin on loads
  usd_card_withdrawal: { flat: "0", partner_pct: 0, platform_only: true },
  // USD accounts: opening is taken once, in dollars, from the first payment received (17 Dec 2026).
  usd_account_opening: { flat: "3", partner_pct: 0, platform_only: true },
  // 1% of each dollar payment received, minimum $1 (15 Dec 2026); the provider's own charge is used when it is larger.
  usd_deposit: { percent: 1, min: "1", partner_pct: 0, platform_only: true },
  // Dollars paid out: the exchange margin (spread_bps) is untouched; a flat withdrawal fee in dollars comes off before the exchange (17 Dec 2026).
  usd_conversion: { flat: "1", partner_pct: 0, platform_only: true, spread_bps: 300 },
  // Partner cash-out of earnings to its own bank account, in naira, taken from the earnings on top of the amount.
  partner_payout: { flat: "500" },
  // Charged to the partner's credit. A BVN/NIN lookup is priced in naira, a document check in dollars.
  kyc_lookup: { flat: "100" },
  kyc_verification: { flat: "0.75" },
  // Assistant use is charged at what the provider's reserve covered plus a markup, after a free monthly allowance (17 Dec 2026).
  support_resolution: { flat: "0", cost_markup_pct: 50, free_per_month: 5 },
  // Free credit, in dollars, every new partner starts with.
  starting_credit: { flat: "2" },
  // Running a live business's app: dollars of credit for each day its customers use it; a quiet day is free (22 Dec 2026).
  cloud_day: { flat: "0.07" },
  // Wallet deposits (19 Dec 2026): owner's flat customer price, not an estimate of Safe Haven's cost.
  wallet_funding: { flat: "100", partner_pct: 0 },
  // Sending to another customer of the same business: the platform charges nothing; the business adds its own price and keeps all of it.
  wallet_transfer: { flat: "0" },
  // Opening a savings goal before its day (31 Dec 2026): the platform charges nothing; the business sets the fee and keeps all of it. No fee set means no early opening.
  savings_break: { flat: "0" },
  // The one day's amount an Akawo business keeps when a saver's card closes (31 Dec 2026): the platform charges nothing of it unless this rule is changed.
  akawo_keep: { flat: "0" },
  // The receiver's side of such a transfer, and a wallet's leftover moved to the customer's own new bank account: never charged.
  wallet_receipt: { flat: "0" },
  wallet_withdrawal: { flat: "0" },
  // Payment links and Quarter Connect (26 Dec 2026): 1% of each payment collected, at least ₦10 and at most ₦500, all Quarter's.
  connect_payment: { percent: 1, min: "10", cap: "500", partner_pct: 0 },
  // Paying a seller or the business out costs what a bank transfer of that size costs, all Quarter's.
  connect_payout: { tiers: BANK_TRANSFER_TIERS.map((t) => ({ ...t, platform: t.fee })), partner_pct: 0 },
  // Rewards (29 Dec 2026): 1% of every bank transfer a business sends into its rewards pool, all Quarter's. Moving earnings in is free.
  reward_deposit: { percent: 1, partner_pct: 0 },
};

/** Operations a partner may add its own price to. Airtime, data and the exchange rate are never among them. */
export const MARKUP_OPS = ["vas_cable_tv", "vas_utility", "card_issuance", "card_withdrawal", "usd_card_issuance", "usd_card_topup", "usd_account_opening", "usd_deposit", "usd_conversion", "wallet_transfer", "savings_break"] as const;
export type MarkupOp = (typeof MARKUP_OPS)[number];
export type Markup = { flat?: string; percent?: number };
export type Markups = Partial<Record<MarkupOp, Markup>>;
/** The currency each price is in, the most a partner may add, and whether a share of the amount makes sense for it. */
export const MARKUP_LIMITS: Record<MarkupOp, { currency: "ngn" | "usd"; max_flat: string; max_percent: number }> = {
  vas_cable_tv: { currency: "ngn", max_flat: "5000", max_percent: 5 },
  vas_utility: { currency: "ngn", max_flat: "5000", max_percent: 5 },
  card_issuance: { currency: "ngn", max_flat: "5000", max_percent: 0 },
  card_withdrawal: { currency: "ngn", max_flat: "1000", max_percent: 2 },
  usd_card_issuance: { currency: "usd", max_flat: "20", max_percent: 0 },
  usd_card_topup: { currency: "usd", max_flat: "20", max_percent: 5 },
  usd_account_opening: { currency: "usd", max_flat: "20", max_percent: 0 },
  usd_deposit: { currency: "usd", max_flat: "20", max_percent: 5 },
  usd_conversion: { currency: "usd", max_flat: "20", max_percent: 5 },
  wallet_transfer: { currency: "ngn", max_flat: "500", max_percent: 2 },
  savings_break: { currency: "ngn", max_flat: "5000", max_percent: 10 },
};

/** A partner's saved markups, made safe: unknown operations and empty entries dropped, each amount held to its limit. */
export function cleanMarkups(raw: unknown): Markups {
  const out: Markups = {};
  if (!raw || typeof raw !== "object") return out;
  for (const op of MARKUP_OPS) {
    const m = (raw as Record<string, unknown>)[op] as { flat?: unknown; percent?: unknown } | null | undefined;
    if (!m || typeof m !== "object") continue;
    const lim = MARKUP_LIMITS[op], entry: Markup = {};
    if (typeof m.flat === "string" && /^\d{1,7}(\.\d{1,2})?$/.test(m.flat) && toUnits(m.flat) > 0n) entry.flat = toUnits(m.flat) > toUnits(lim.max_flat) ? lim.max_flat : m.flat;
    const pct = typeof m.percent === "number" && Number.isFinite(m.percent) ? Math.round(m.percent * 100) / 100 : 0;
    if (pct > 0 && lim.max_percent > 0) entry.percent = Math.min(pct, lim.max_percent);
    if (entry.flat !== undefined || entry.percent !== undefined) out[op] = entry;
  }
  return out;
}

/** The platform rules in force: stored rows over the fallback, one whole rule per operation. */
export function platformRules(stored: FeeSchedule | null | undefined): FeeSchedule {
  return { ...DEFAULT_SCHEDULE, ...(stored ?? {}) };
}

/** What a partner's customers are charged: its own rule for an operation, else the platform's, with the partner's own price added on top. */
export function effectiveSchedule(platform: FeeSchedule | null | undefined, partner: FeeSchedule | null | undefined, markups?: unknown): FeeSchedule {
  const out: FeeSchedule = { ...platformRules(platform), ...(partner ?? {}) };
  const own = cleanMarkups(markups);
  for (const op of MARKUP_OPS) {
    const { markup_flat: _f, markup_percent: _p, ...rule } = out[op] ?? {};
    const m = own[op];
    out[op] = m ? { ...rule, ...(m.flat !== undefined ? { markup_flat: m.flat } : {}), ...(m.percent !== undefined ? { markup_percent: m.percent } : {}) } : rule;
  }
  return out;
}

/** Exchange margin on dollars: loads ("buy") pay the provider rate plus it, payouts ("sell") get the rate minus it; 100% platform. */
export function usdSpreadBps(side: "buy" | "sell", platform?: FeeSchedule | null): number {
  return platformRules(platform)[side === "buy" ? "usd_card_topup" : "usd_conversion"]?.spread_bps ?? 0;
}

const SCALE = 8;
const ONE = 10n ** BigInt(SCALE);

export function toUnits(v: string | number): bigint {
  const s = typeof v === "number" ? v.toFixed(SCALE) : v.trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new Error(`invalid amount: ${s}`);
  const neg = s.startsWith("-");
  const [i = "0", f = ""] = (neg ? s.slice(1) : s).split(".");
  const u = BigInt(i) * ONE + BigInt((f + "0".repeat(SCALE)).slice(0, SCALE));
  return neg ? -u : u;
}

export function fromUnits(u: bigint, decimals = SCALE): string {
  const neg = u < 0n;
  const a = neg ? -u : u;
  // round half-up to `decimals`
  const drop = 10n ** BigInt(SCALE - decimals);
  const r = decimals < SCALE ? ((a + drop / 2n) / drop) * drop : a;
  const i = r / ONE;
  const f = (r % ONE).toString().padStart(SCALE, "0").slice(0, decimals);
  return (neg ? "-" : "") + i.toString() + (decimals > 0 ? "." + f : "");
}

const pctOf = (u: bigint, pct: number) => (u * BigInt(Math.round(pct * 10_000))) / 1_000_000n;

export function ruleFor(op: Operation, partner: FeeSchedule | null | undefined): FeeRule {
  // A partner rule replaces the default for that operation (a flat rule must not inherit default tiers).
  return { ...((partner ?? {})[op] ?? DEFAULT_SCHEDULE[op] ?? {}) };
}

export function tierFor(amount: string, rule: FeeRule) {
  const a = toUnits(amount);
  let hit: { from: string; fee: string; platform: string } | undefined;
  for (const t of rule.tiers ?? []) if (toUnits(t.from) <= a && (!hit || toUnits(t.from) > toUnits(hit.from))) hit = t;
  return hit;
}

/** Fixed split for tiered rules; null means split by revenue share. */
export function tierSplit(amount: string, rule: FeeRule, decimals = 2): Split | null {
  const t = tierFor(amount, rule);
  if (!t) return null;
  const fee = toUnits(t.fee), platform = toUnits(t.platform);
  return { fee: fromUnits(fee, decimals), partner_share: fromUnits(fee - platform, decimals), platform_share: fromUnits(platform, decimals) };
}

/** The partner's own price on top of a rule, for this amount. Zero unless `effectiveSchedule` put one on the rule. */
export function markupOf(amount: string, rule: FeeRule): bigint {
  const m = toUnits(rule.markup_flat ?? "0") + (rule.markup_percent ? pctOf(toUnits(amount), rule.markup_percent) : 0n);
  return m < 0n ? 0n : m;
}

/** What the customer pays for an operation: the rule's fee, clamped to its minimum and cap, plus the partner's own price. */
export function computeFee(amount: string, rule: FeeRule): bigint {
  const a = toUnits(amount), own = markupOf(amount, rule);
  if (rule.tiers?.length) { const t = tierFor(amount, rule); return (t ? toUnits(t.fee) : 0n) + own; }
  let fee = toUnits(rule.flat ?? "0") + (rule.percent ? pctOf(a, rule.percent) : 0n);
  if (rule.min !== undefined && fee < toUnits(rule.min)) fee = toUnits(rule.min);
  if (rule.cap !== undefined && fee > toUnits(rule.cap)) fee = toUnits(rule.cap);
  return (fee < 0n ? 0n : fee) + own;
}

/** Adds the partner's own price to a split of the platform's fee: the whole of it is the partner's. */
export function addMarkup(split: Split, markup: bigint, decimals = 2): Split {
  if (markup <= 0n) return split;
  return { fee: fromUnits(toUnits(split.fee) + markup, decimals), partner_share: fromUnits(toUnits(split.partner_share) + markup, decimals), platform_share: split.platform_share };
}

export type Split = { fee: string; partner_share: string; platform_share: string };

export function splitFee(fee: bigint, revenueSharePct: number, decimals = 2): Split {
  const pct = Math.min(100, Math.max(0, revenueSharePct));
  const partner = pctOf(fee, pct);
  return {
    fee: fromUnits(fee, decimals),
    partner_share: fromUnits(partner, decimals),
    platform_share: fromUnits(fee - partner, decimals),
  };
}

export function decimalsFor(currency: string): number {
  const c = currency.toLowerCase();
  if (c === "ngn" || c === "usd") return 2;
  if (c === "btc") return 8;
  if (c === "usdt" || c === "usdc") return 6;
  return 8;
}

/**
 * Applies the spread to a provider quote. The customer always gets the
 * provider amount minus spread; the spread (in the receiving currency) is the
 * fee, split like any other.
 */
export function applySpread(receiveAmount: string, spreadBps: number): { customerReceives: bigint; spread: bigint } {
  const r = toUnits(receiveAmount);
  const spread = (r * BigInt(Math.max(0, Math.round(spreadBps)))) / 10_000n;
  return { customerReceives: r - spread, spread };
}

/** Overall status: only the products the customer asked for count. */
export function customerStatus(bankOk: boolean, cryptoWanted: boolean, cryptoOk: boolean): string {
  if (!cryptoWanted) return bankOk ? "active" : "pending";
  if (bankOk && cryptoOk) return "active";
  return bankOk || cryptoOk ? "partial" : "pending";
}

/** Fiat currencies; a conversion from one of these is a crypto buy. */
export function isFiat(currency: string): boolean {
  return currency.toLowerCase() === "ngn";
}

/**
 * Buy/sell markup on a market rate (fiat per coin): buyers pay rate + bps,
 * sellers receive rate − bps.
 */
export function markupRate(rate: string, side: "buy" | "sell", bps: number): bigint {
  const r = toUnits(rate);
  const b = BigInt(Math.max(0, Math.round(bps)));
  return side === "buy" ? (r * (10_000n + b)) / 10_000n : (r * (10_000n - b)) / 10_000n;
}

/**
 * Applies the buy/sell markup to a provider conversion amount. Buying crypto
 * with fiat: the coin price is raised by bps, so the customer gets amount ÷ (1+bps).
 * Selling crypto (or crypto→crypto): the rate is cut by bps, so amount × (1−bps).
 * The difference, in the receiving currency, is the fee.
 */
export function applyConversionMarkup(receiveAmount: string, fromCurrency: string, bps: number): { customerReceives: bigint; spread: bigint } {
  const r = toUnits(receiveAmount);
  const b = BigInt(Math.max(0, Math.round(bps)));
  const customerReceives = isFiat(fromCurrency) ? (r * 10_000n) / (10_000n + b) : (r * (10_000n - b)) / 10_000n;
  return { customerReceives, spread: r - customerReceives };
}

/**
 * Conversion ledger split: the rate spread is 100% platform (3 Dec 2026); a flat USDT fee, when one is set, is
 * shared by the partner's revenue share; the partner's own exchange fee is 100% the partner's (16 Dec 2026).
 */
export function conversionSplit(spread: bigint, flatFee: bigint, revenueSharePct: number, decimals = 2, partnerFee = 0n): Split {
  const pct = Math.min(100, Math.max(0, revenueSharePct));
  const partner = pctOf(flatFee, pct) + partnerFee;
  return {
    fee: fromUnits(spread + flatFee + partnerFee, decimals),
    partner_share: fromUnits(partner, decimals),
    platform_share: fromUnits(spread + flatFee + partnerFee - partner, decimals),
  };
}

/** The highest exchange fee a partner may add to a swap, from the platform rule. */
export const partnerFeeCapBps = (platform?: FeeSchedule | null): number => platformRules(platform).conversion?.partner_max_bps ?? 0;
/** The partner's own exchange fee in force: what it asked for, never above the platform's cap. */
export function partnerExchangeBps(asked: unknown, platform?: FeeSchedule | null): number {
  const n = Math.round(Number(asked));
  return Number.isFinite(n) && n > 0 ? Math.min(n, partnerFeeCapBps(platform)) : 0;
}

/** The highest fixed fee, in USDT, a partner may charge per swap. */
export const partnerFeeCapUsdt = (platform?: FeeSchedule | null): string => platformRules(platform).conversion?.partner_max_usdt ?? "0";
/** The partner's fixed swap fee in force, in USDT ("0.00" when none), never above the platform's limit. */
export function partnerExchangeUsdt(asked: unknown, platform?: FeeSchedule | null): string {
  const s = typeof asked === "number" && Number.isFinite(asked) && asked >= 0 ? asked.toFixed(2) : String(asked ?? "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) return "0.00";
  const u = toUnits(s), cap = toUnits(partnerFeeCapUsdt(platform));
  return fromUnits(u > cap ? cap : u, 2);
}
/** A partner's own swap fee: a fixed USDT amount when it set one (owner decision 17 Dec 2026), otherwise its percentage. Never both. */
export function partnerExchange(bps: unknown, usdt: unknown, platform?: FeeSchedule | null): { bps: number; usdt: string } {
  const fixed = partnerExchangeUsdt(usdt, platform);
  return toUnits(fixed) > 0n ? { bps: 0, usdt: fixed } : { bps: partnerExchangeBps(bps, platform), usdt: "0.00" };
}

/**
 * The one price of a swap, for the quote and for the settled swap alike. From the provider's amount: the platform's
 * rate margin comes off first, then any flat fee, then the partner's own exchange fee: a share of what is left, or
 * its fixed amount (`partnerFlat`, already in the receiving currency).
 * `belowFee` means a fixed fee would swallow the whole amount: a quote refuses, a settled swap drops that fixed fee.
 */
export function priceConversion(receiveAmount: string, fromCurrency: string, rule: FeeRule, flat: bigint, partnerBps: number, partnerFlat = 0n) {
  const { customerReceives, spread } = applyConversionMarkup(receiveAmount, fromCurrency, rule.spread_bps ?? 0);
  const belowFee = flat > 0n && flat >= customerReceives;
  const flatFee = belowFee ? 0n : flat;
  const afterFlat = customerReceives - flatFee;
  const share = (afterFlat * BigInt(Math.max(0, Math.round(partnerBps)))) / 10_000n;
  const tooBig = partnerFlat > 0n && partnerFlat + share >= afterFlat;
  const partnerFee = share + (partnerFlat > 0n && !tooBig ? partnerFlat : 0n);
  return { net: afterFlat - partnerFee, spread, flatFee, partnerFee, belowFee: belowFee || tooBig };
}

/** A shown buy or sell price with both the platform's margin and the partner's exchange fee in it, so it matches what a swap gives. */
export function customerRate(rate: string, side: "buy" | "sell", bps: number, partnerBps: number): bigint {
  const m = markupRate(rate, side, bps), f = BigInt(Math.min(9_999, Math.max(0, Math.round(partnerBps))));
  return side === "buy" ? (m * 10_000n + (10_000n - f) - 1n) / (10_000n - f) : (m * (10_000n - f)) / 10_000n;
}

/** Value of `usdt` USDT in `currency`, from a USDT price in that currency (1 when the currency is USDT). */
export function usdtFeeIn(currency: string, usdt: string, usdtPriceInCurrency: string | null): bigint {
  const fee = toUnits(usdt);
  if (currency.toLowerCase() === "usdt") return fee;
  if (!usdtPriceInCurrency) return 0n;
  return (fee * toUnits(usdtPriceInCurrency)) / ONE;
}

/** Share of Safe Haven's bill commission each partner gets (%), from the platform rule (airtime 50/50, 3 Dec 2026). */
export function vasCommissionPct(op: Operation, platform?: FeeSchedule | null): number {
  return platformRules(platform)[op]?.commission_partner_pct ?? 0;
}

export function vasCommissionSplit(op: Operation, commission: bigint, decimals = 2, platform?: FeeSchedule | null): Split {
  return splitFee(commission, vasCommissionPct(op, platform), decimals);
}

/**
 * Discount Safe Haven keeps off a bill (full value delivered, less debited).
 * Customers always pay full face value, so we collect this difference (4 Dec 2026).
 */
export function vasDiscount(amount: string, debited: unknown): bigint {
  if (debited == null || !/^\d+(\.\d+)?$/.test(String(debited))) return 0n;
  const diff = toUnits(amount) - toUnits(String(debited));
  return diff > 0n ? diff : 0n;
}

/** Float-card processing, USD card fees, exchange margin and USD account fees are never shared, whatever a partner's own schedule or revenue share says. */
const ALWAYS_PLATFORM_ONLY: readonly Operation[] = ["card_purchase", "usd_card_issuance", "usd_card_topup", "usd_card_withdrawal", "usd_deposit", "usd_conversion"];
/** Dollar card and dollar account income is platform-only whatever any stored rule says; a platform rule can mark more operations with `platform_only`. */
export const isPlatformOnly = (op: Operation, platform?: FeeSchedule | null): boolean => ALWAYS_PLATFORM_ONLY.includes(op) || platformRules(platform)[op]?.platform_only === true;

/** The naira-per-dollar rate a customer gets: provider rate plus the margin when loading ("buy"), minus it when withdrawing ("sell"). */
export function usdCustomerRate(base: string, side: "buy" | "sell", bps: number = usdSpreadBps(side)): string {
  const b = toUnits(base), f = BigInt(Math.max(0, Math.round(bps)));
  return fromUnits(side === "buy" ? (b * (10_000n + f) + 9_999n) / 10_000n : (b * (10_000n - f)) / 10_000n, 4);
}

/** Dollars → naira at a naira-per-dollar rate, to the kobo: rounded up when collecting, down when paying back. */
export function usdToNgn(usd: bigint, rate: string, round: "up" | "down" = "up"): bigint {
  const raw = (usd * toUnits(rate)) / ONE;
  const kobo = ONE / 100n;
  return ((raw + (round === "up" ? kobo - 1n : 0n)) / kobo) * kobo;
}

/** The fee terms shown with a swap quote, as kept beside it: the confirmation prices with these and nothing newer. */
export function quoteTerms(rule: FeeRule, flat: bigint, ownBps: number, ownFlat: bigint, usdt: string) {
  return { spread_bps: rule.spread_bps ?? 0, flat: flat.toString(), own_bps: ownBps, own_flat: ownFlat.toString(), usdt };
}
/** Kept quote terms read back; null when they are not whole, so a damaged record is never half-used. */
export function readQuoteTerms(v: unknown): { rule: FeeRule; flat: bigint; ownBps: number; ownFlat: bigint; usdt: string } | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const t = v as Record<string, unknown>;
  const whole = (x: unknown): x is string => typeof x === "string" && /^\d{1,40}$/.test(x);
  const bps = (x: unknown, max: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= max;
  const spread = t["spread_bps"], own = t["own_bps"], flat = t["flat"], ownFlat = t["own_flat"];
  if (!bps(spread, 5000) || !bps(own, 10_000) || !whole(flat) || !whole(ownFlat)) return null;
  return { rule: { spread_bps: spread }, flat: BigInt(flat), ownBps: own, ownFlat: BigInt(ownFlat), usdt: typeof t["usdt"] === "string" ? t["usdt"] : "0.00" };
}
