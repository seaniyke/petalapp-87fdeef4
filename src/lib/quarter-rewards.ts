/**
 * Quarter Rewards: pure rules and shapes, no I/O, safe for pages and the server alike.
 *
 * A business keeps one rewards pool in naira. It fills it from its own earnings (free) or by bank transfer (Quarter
 * takes its deposit fee), and every cashback or invite reward is taken from that pool the moment it is given, so a
 * pool can never go below zero. What a payment earns is decided in the database (`rails_reward_award`), which is
 * the authority; `cashbackFor` here is the same sum, used to show an example and to play it in practice mode.
 */
import { z } from "zod";

export const REWARD_GROUPS = ["airtime", "data", "bills", "transfers", "cards"] as const;
export type RewardGroup = (typeof REWARD_GROUPS)[number];
export const GROUP_LABEL: Record<RewardGroup, string> = { airtime: "Airtime", data: "Data", bills: "TV and electricity", transfers: "Transfers", cards: "Card payments" };
/** How a payment kind is grouped; the database uses the same grouping. */
export const GROUP_OF: Record<string, RewardGroup> = {
  vas_airtime: "airtime", vas_data: "data", vas_cable_tv: "bills", vas_utility: "bills", bank_transfer: "transfers", wallet_transfer: "transfers", card_purchase: "cards",
};

export const REWARD_MODES = ["off", "share", "percent", "flat"] as const;
export type RewardMode = (typeof REWARD_MODES)[number];
export const MODE_LABEL: Record<RewardMode, string> = { off: "Off", share: "Share of what I earn", percent: "Percent of the payment", flat: "Fixed amount" };

/** Limits a business's own settings are held to. */
export const MAX_PERCENT = 20, MAX_FLAT_NGN = 5_000, MAX_REFERRAL_NGN = 20_000, MAX_BOOST = 5, MAX_HOLD_HOURS = 720, MIN_REDEEM_MAX = 10_000;
/** Bank-transfer deposits into the pool: whole naira, between these. */
export const FUND_MIN_NGN = 1_000, FUND_MAX_NGN = 2_000_000;
/** How long a deposit's temporary account stays open, and how many one business may open in an hour. */
export const FUND_MINUTES = 60, FUND_MAX_PER_HOUR = 6;

const Naira = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, "an amount in naira, e.g. \"500\"");
const optionalNaira = Naira.nullable().optional();
const Rule = z.object({ mode: z.enum(REWARD_MODES), value: z.number().min(0).max(MAX_FLAT_NGN) }).refine(
  (r) => r.mode === "off" || (r.mode === "flat" ? r.value <= MAX_FLAT_NGN : r.mode === "share" ? r.value <= 100 : r.value <= MAX_PERCENT),
  "that is more than a reward can be",
);
export const CashbackZ = z.object({
  on: z.boolean(),
  rules: z.object({ airtime: Rule, data: Rule, bills: Rule, transfers: Rule, cards: Rule }).partial(),
  /** The most one payment can earn, and the most one customer can earn in a month. */
  max_per_payment: optionalNaira, monthly_cap: optionalNaira,
  /** Payments smaller than this earn nothing. */
  min_payment: optionalNaira,
  /** A customer's first cashback is multiplied by this (1 = no boost). */
  first_boost: z.number().min(1).max(MAX_BOOST).optional(),
  min_level: z.number().int().min(0).max(3).optional(),
  starts_at: z.string().datetime({ offset: true }).nullable().optional(), ends_at: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();
export const ReferralZ = z.object({
  on: z.boolean(),
  /** What the customer who invited gets, and what their friend gets. */
  referrer: Naira.refine((v) => Number(v) <= MAX_REFERRAL_NGN, "that is more than an invite reward can be"),
  friend: Naira.refine((v) => Number(v) <= MAX_REFERRAL_NGN, "that is more than an invite reward can be"),
  /** The friend must reach this level (never below 1: a confirmed bank account) and make one payment of at least this much. */
  min_level: z.number().int().min(1).max(3).optional(), min_payment: optionalNaira,
  /** How long the reward waits before it can be moved, and how many friends one customer is rewarded for in a month. */
  hold_hours: z.number().int().min(0).max(MAX_HOLD_HOURS).optional(), monthly_limit: z.number().int().min(1).max(500).optional(),
}).strict();
export const ProgramInput = z.object({
  enabled: z.boolean(), cashback: CashbackZ, referral: ReferralZ,
  min_redeem: Naira.refine((v) => Number(v) <= MIN_REDEEM_MAX, `at most ${MIN_REDEEM_MAX}`),
  low_alert: Naira.optional(),
}).strict();
export type Cashback = z.infer<typeof CashbackZ>;
export type Referral = z.infer<typeof ReferralZ>;
export type Program = { enabled: boolean; cashback: Cashback; referral: Referral; min_redeem: string; low_alert: string };

export const EMPTY_CASHBACK: Cashback = { on: false, rules: {} };
export const EMPTY_REFERRAL: Referral = { on: false, referrer: "500", friend: "500", min_level: 1, min_payment: "1000", hold_hours: 24, monthly_limit: 20 };
const two = (v: unknown, fallback: string): string => (typeof v === "number" || (typeof v === "string" && /^\d+(\.\d+)?$/.test(v)) ? Number(v).toFixed(2) : fallback);

/** A saved programme made safe to read: anything missing or malformed falls back to "off". */
export function cleanProgram(row: { enabled?: unknown; cashback?: unknown; referral?: unknown; min_redeem?: unknown; low_alert?: unknown } | null | undefined): Program {
  const cb = CashbackZ.safeParse(row?.cashback), rf = ReferralZ.safeParse(row?.referral);
  return {
    enabled: row?.enabled === true,
    cashback: cb.success ? cb.data : EMPTY_CASHBACK, referral: rf.success ? rf.data : EMPTY_REFERRAL,
    min_redeem: two(row?.min_redeem, "100.00"), low_alert: two(row?.low_alert, "2000.00"),
  };
}

const kobo = (v: string | null | undefined): number | null => (typeof v === "string" && /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null);
export type CashbackFacts = { group: RewardGroup; amount: number; earned: number; first: boolean; usedThisMonth: number; level: number; now?: number };
/**
 * What one payment earns, in kobo (all inputs in kobo). The same sum as the database's: mode, first-payment
 * boost, never more than was earned in share mode, the per-payment cap, the monthly cap, rounded down to a kobo.
 */
export function cashbackFor(cb: Cashback, f: CashbackFacts): number {
  if (!cb.on) return 0;
  const now = f.now ?? Date.now();
  if (cb.starts_at && now < Date.parse(cb.starts_at)) return 0;
  if (cb.ends_at && now >= Date.parse(cb.ends_at)) return 0;
  if (f.level < (cb.min_level ?? 0) || f.amount < (kobo(cb.min_payment) ?? 0)) return 0;
  const rule = cb.rules[f.group];
  if (!rule || rule.mode === "off") return 0;
  let out = rule.mode === "flat" ? rule.value * 100 : rule.mode === "percent" ? (f.amount * rule.value) / 100 : (f.earned * rule.value) / 100;
  if (out > 0 && f.first && (cb.first_boost ?? 1) > 1) out *= cb.first_boost ?? 1;
  if (rule.mode === "share") out = Math.min(out, f.earned);
  const cap = kobo(cb.max_per_payment), month = kobo(cb.monthly_cap);
  if (cap !== null) out = Math.min(out, cap);
  if (month !== null) out = Math.min(out, month - f.usedThisMonth);
  // A hair under a whole kobo from the division is still that kobo.
  return Math.max(0, Math.floor(out + 1e-6));
}

export type DepositRule = { flat?: string; percent?: number; min?: string; cap?: string };
/** What a bank-transfer deposit costs and adds, in kobo: the fee is rounded up to a kobo and never the whole deposit. */
export function depositSplit(amountKobo: number, rule: DepositRule | null | undefined): { fee: number; net: number } {
  let fee = (kobo(rule?.flat) ?? 0) + Math.ceil((amountKobo * (rule?.percent ?? 0)) / 100 - 1e-6);
  const min = kobo(rule?.min), cap = kobo(rule?.cap);
  if (min !== null && fee < min) fee = min;
  if (cap !== null && fee > cap) fee = cap;
  fee = Math.max(0, Math.min(fee, amountKobo));
  return { fee, net: amountKobo - fee };
}

export const FundInput = z.object({
  source: z.enum(["earnings", "transfer"]),
  amount: Naira,
  idempotency_key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
}).refine((b) => b.source === "earnings" || /^\d+(\.0{1,2})?$/.test(b.amount), { message: "A bank transfer is in whole naira.", path: ["amount"] });

export type FundingState = "opening" | "waiting" | "added" | "checking" | "expired" | "failed";
export function fundingState(row: { status?: unknown; expires_at?: unknown; created_at?: unknown }, now: number): FundingState {
  const s = String(row.status ?? "");
  if (s === "settled") return "added";
  if (s === "review") return "checking";
  if (s === "pending") return typeof row.expires_at === "string" && Date.parse(row.expires_at) <= now ? "expired" : "waiting";
  if (s === "provisioning") return typeof row.created_at === "string" && Date.parse(row.created_at) < now - 120_000 ? "failed" : "opening";
  return "failed";
}
/** A deposit as the business sees it: the account to pay while it is open, never the bank's internal references. */
export function publicFunding(row: any, now: number) {
  const state = fundingState(row, now), show = state === "waiting";
  return {
    id: String(row.id), source: row.source === "earnings" ? ("earnings" as const) : ("transfer" as const), state,
    amount: two(row.amount, "0.00"), fee: two(row.fee, "0.00"), net: two(row.net, "0.00"),
    account_number: show && typeof row.account_number === "string" ? row.account_number : null,
    account_name: show && typeof row.account_name === "string" && row.account_name ? row.account_name : null,
    bank: "Safe Haven MFB",
    expires_at: typeof row.expires_at === "string" ? row.expires_at : null,
    at: typeof row.paid_at === "string" ? row.paid_at : typeof row.created_at === "string" ? row.created_at : null,
  };
}
export type PublicFunding = ReturnType<typeof publicFunding>;
/** An open request for the same amount is given back instead of opening a second account, while it has time left. */
export function fundingReusable(row: { status?: unknown; expires_at?: unknown; amount?: unknown; account_number?: unknown; source?: unknown }, amount: string, now: number): boolean {
  return row.source === "transfer" && row.status === "pending" && typeof row.account_number === "string" && Number(row.amount) === Number(amount)
    && typeof row.expires_at === "string" && Date.parse(row.expires_at) > now + 10 * 60_000;
}

export type RewardState = "waiting" | "available" | "moving" | "moved" | "taken_back";
const ENTRY_WORD: Record<string, string> = { cashback: "Cashback", referral: "Invite reward", welcome: "Welcome reward" };
/** One reward as the customer sees it. `moving` is whether the move it belongs to is still with the bank. */
export function publicEntry(e: any, now: number, moving = false) {
  const kind = String(e?.kind ?? ""), group = typeof e?.details?.group === "string" ? (e.details.group as string) : null;
  const state: RewardState = e?.status === "reversed" ? "taken_back" : e?.status === "redeemed" ? (moving ? "moving" : "moved")
    : typeof e?.available_at === "string" && Date.parse(e.available_at) > now ? "waiting" : "available";
  const who = typeof e?.details?.friend === "string" ? e.details.friend : typeof e?.details?.from === "string" ? e.details.from : null;
  return {
    id: String(e?.id ?? ""), kind: kind in ENTRY_WORD ? kind : "cashback", amount: two(e?.amount, "0.00"), state,
    title: kind === "cashback" && group && group in GROUP_LABEL ? `Cashback · ${GROUP_LABEL[group as RewardGroup]}` : kind === "referral" && who ? `You invited ${who}` : kind === "welcome" && who ? `Invited by ${who}` : ENTRY_WORD[kind] ?? "Reward",
    at: typeof e?.created_at === "string" ? e.created_at : null,
    available_at: state === "waiting" ? String(e.available_at) : null,
    reference: typeof e?.details?.reference === "string" ? e.details.reference : null,
  };
}
export type PublicEntry = ReturnType<typeof publicEntry>;

/** The link a customer shares: the business's own bank address with their code. */
export const inviteLink = (bankUrl: string, code: string): string => `${bankUrl.replace(/\/+$/, "")}?ref=${encodeURIComponent(code)}`;
export const inviteCode = (v: unknown): string | null => { const c = typeof v === "string" ? v.trim().toUpperCase() : ""; return /^[A-Z0-9]{6,10}$/.test(c) ? c : null; };

/** What the customer's app is told about the programme: only what is on, in words it can show. */
export function publicProgram(p: Program) {
  const rules = REWARD_GROUPS.flatMap((g) => { const r = p.cashback.rules[g]; return p.cashback.on && r && r.mode !== "off" && r.value > 0 ? [{ group: g, label: GROUP_LABEL[g], mode: r.mode, value: r.value }] : []; });
  return {
    on: p.enabled && (rules.length > 0 || p.referral.on),
    cashback: p.enabled && rules.length ? { rules, first_boost: p.cashback.first_boost ?? 1 } : null,
    referral: p.enabled && p.referral.on ? { you: two(p.referral.referrer, "0.00"), friend: two(p.referral.friend, "0.00"), min_payment: two(p.referral.min_payment ?? "0", "0.00"), hold_hours: p.referral.hold_hours ?? 24 } : null,
    min_redeem: p.min_redeem,
  };
}
export type PublicProgram = ReturnType<typeof publicProgram>;

/** A cashback rule in a few words, for the customer: "2% back", "₦20 back", "a share back". */
export function ruleWords(r: { mode: string; value: number }): string {
  if (r.mode === "percent") return `${r.value}% back`;
  if (r.mode === "flat") return `₦${r.value.toLocaleString("en-NG")} back`;
  return "Cashback";
}
/** Whether the pool is low enough to tell the owner: below the line they set, while rewards are on. */
export const poolIsLow = (balance: number, lowAlert: number, enabled: boolean): boolean => enabled && balance < lowAlert;

/** Everything the business's Rewards screen is given. */
export type RewardsDesk = {
  program: Program; saved: boolean; live: boolean;
  pool: { balance: string; funded: string; given: string };
  stats: { cashback: string; referral: string; moved: string; fee_paid: string; from_earnings: string; customers: number; invited: number; joined: number };
  low: boolean; deposit_fee: DepositRule; limits: { min: number; max: number };
  fundings: PublicFunding[]; open: PublicFunding | null;
};
export type RewardActivity = PublicEntry & { customer_id: string; customer: string };
