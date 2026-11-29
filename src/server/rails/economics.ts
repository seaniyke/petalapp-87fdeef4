/**
 * Rails economics — pure rules, no I/O.
 *
 * Every billable operation has a fee rule: flat + percent of amount, clamped
 * to [min, cap]. The fee is split: the partner keeps `revenue_share_pct` of
 * it, the platform keeps the rest. Conversions also carry a spread (bps) on
 * the provider rate. All money is handled as decimal strings via scaled
 * BigInt so kobo and satoshis never drift.
 */

export const OPERATIONS = [
  "virtual_account",
  "bank_transfer",
  "bank_deposit",
  "crypto_withdrawal",
  "crypto_deposit",
  "conversion",
] as const;
export type Operation = (typeof OPERATIONS)[number];

export type FeeRule = {
  flat?: string; // in the transaction currency
  percent?: number; // 1.5 = 1.5%
  min?: string;
  cap?: string;
  spread_bps?: number; // conversions only: markup on the provider rate
};
export type FeeSchedule = Partial<Record<Operation, FeeRule>>;

/** Platform defaults; a partner's own schedule overrides per operation. */
export const DEFAULT_SCHEDULE: FeeSchedule = {
  virtual_account: { flat: "0" },
  bank_transfer: { flat: "25" },
  bank_deposit: { percent: 0.5, cap: "300" },
  crypto_withdrawal: { flat: "0" },
  crypto_deposit: { flat: "0" },
  conversion: { spread_bps: 100 },
};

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
  return { ...(DEFAULT_SCHEDULE[op] ?? {}), ...((partner ?? {})[op] ?? {}) };
}

export function computeFee(amount: string, rule: FeeRule): bigint {
  const a = toUnits(amount);
  let fee = toUnits(rule.flat ?? "0") + (rule.percent ? pctOf(a, rule.percent) : 0n);
  if (rule.min !== undefined && fee < toUnits(rule.min)) fee = toUnits(rule.min);
  if (rule.cap !== undefined && fee > toUnits(rule.cap)) fee = toUnits(rule.cap);
  return fee < 0n ? 0n : fee;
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
  if (c === "ngn") return 2;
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
