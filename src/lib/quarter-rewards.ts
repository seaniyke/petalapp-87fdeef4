/**
 * Quarter Rewards: pure rules and shapes, no I/O, safe for pages and the server alike.
 *
 * A business keeps one rewards pool in naira. It fills it from its own earnings (free) or by bank transfer (Quarter
 * takes its deposit fee), and every cashback or invite reward is taken from that pool the moment it is given, so a
 * pool can never go below zero. What a payment earns is decided in the database (`rails_reward_award`), which is
 * the authority; `cashbackFor` here is the same sum, used to show an example and to play it in practice mode.
 */
import { z } from "zod";

export const REWARD_GROUPS = ["airtime", "data", "bills", "transfers", "cards", "crypto", "dollars"] as const;
export type RewardGroup = (typeof REWARD_GROUPS)[number];
export const GROUP_LABEL: Record<RewardGroup, string> = { airtime: "Airtime", data: "Data", bills: "TV and electricity", transfers: "Transfers", cards: "Card payments", crypto: "Crypto buys and sales", dollars: "Dollar card loads" };
/** How a payment kind is grouped; the database uses the same grouping. */
export const GROUP_OF: Record<string, RewardGroup> = {
  vas_airtime: "airtime", vas_data: "data", vas_cable_tv: "bills", vas_utility: "bills", bank_transfer: "transfers", wallet_transfer: "transfers", card_purchase: "cards",
  crypto_buy: "crypto", crypto_sell: "crypto", usd_card_topup: "dollars",
};
/** The services a group belongs to: a group shows only while the business offers that service. */
export const GROUP_PART: Partial<Record<RewardGroup, "cards" | "crypto">> = { cards: "cards", crypto: "crypto", dollars: "cards" };

export const REWARD_MODES = ["off", "share", "percent", "flat"] as const;
export type RewardMode = (typeof REWARD_MODES)[number];
export const MODE_LABEL: Record<RewardMode, string> = { off: "Off", share: "Share of what I earn", percent: "Percent of the payment", flat: "Fixed amount" };

/** Limits a business's own settings are held to. */
export const MAX_PERCENT = 20, MAX_FLAT_NGN = 5_000, MAX_REFERRAL_NGN = 20_000, MAX_BOOST = 5, MAX_HOLD_HOURS = 720, MIN_REDEEM_MAX = 10_000;
/** The most of its earning on a friend's payment a business may pass on, how long a streak may be, and promo code limits. */
export const MAX_ONGOING_PERCENT = 50, MAX_ONGOING_MONTHS = 36, MIN_STREAK_DAYS = 2, MAX_STREAK_DAYS = 30, MAX_PROMO_USES = 100_000, MAX_OPEN_PROMOS = 20;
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
  rules: z.object({ airtime: Rule, data: Rule, bills: Rule, transfers: Rule, cards: Rule, crypto: Rule, dollars: Rule }).partial(),
  /** The most one payment can earn, and the most one customer can earn in a month. */
  max_per_payment: optionalNaira, monthly_cap: optionalNaira,
  /** Payments smaller than this earn nothing. */
  min_payment: optionalNaira,
  /** A customer's first cashback is multiplied by this (1 = no boost). */
  first_boost: z.number().min(1).max(MAX_BOOST).optional(),
  min_level: z.number().int().min(0).max(3).optional(),
  /** A bonus for paying on this many days in a row. */
  streak: z.object({ on: z.boolean(), days: z.number().int().min(MIN_STREAK_DAYS).max(MAX_STREAK_DAYS), bonus: Naira.refine((v) => Number(v) <= MAX_FLAT_NGN, "that is more than a reward can be") }).strict().optional(),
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
  /**
   * Ongoing invite earnings: each time the friend pays, the customer who invited gets this percent of what the
   * business earned on that payment, for this many months after the invite (no months = for good).
   */
  ongoing: z.object({ on: z.boolean(), percent: z.number().min(0).max(MAX_ONGOING_PERCENT), months: z.number().int().min(1).max(MAX_ONGOING_MONTHS).nullable().optional(), monthly_cap: optionalNaira }).strict().optional(),
}).strict();
export const ProgramInput = z.object({
  /** Kept for older callers; rewards are on exactly when cashback or invites are. */
  enabled: z.boolean().optional(), cashback: CashbackZ, referral: ReferralZ,
  min_redeem: Naira.refine((v) => Number(v) <= MIN_REDEEM_MAX, `at most ${MIN_REDEEM_MAX}`),
  low_alert: Naira.optional(),
  /** The percent of future earnings sent into the pool by itself (0 = off). */
  auto_fund_pct: z.number().min(0).max(100).optional(),
}).strict();
/** The two switches a business flips under Services. */
export const SwitchInput = z.object({ cashback: z.boolean().optional(), referral: z.boolean().optional() }).strict().refine((b) => b.cashback !== undefined || b.referral !== undefined, "nothing to change");
export const PromoInput = z.object({
  code: z.string().transform((v) => v.trim().toUpperCase()).pipe(z.string().regex(/^[A-Z0-9]{4,16}$/, "4 to 16 letters and numbers")),
  amount: Naira.refine((v) => Number(v) > 0 && Number(v) <= MAX_FLAT_NGN, `between ₦1 and ₦${MAX_FLAT_NGN.toLocaleString("en-NG")}`),
  max_uses: z.number().int().min(1).max(MAX_PROMO_USES),
  ends_at: z.string().datetime({ offset: true }).nullable().optional(),
}).strict();
export type Cashback = z.infer<typeof CashbackZ>;
export type Referral = z.infer<typeof ReferralZ>;
export type Program = { enabled: boolean; cashback: Cashback; referral: Referral; min_redeem: string; low_alert: string; auto_fund_pct: number };
/** Rewards are on exactly when one of their two switches is. */
export const rewardsOn = (cashback: { on: boolean }, referral: { on: boolean }): boolean => cashback.on || referral.on;
/**
 * Cashback switched on with no rule yet starts by sharing half of what the business earns on everyday payments:
 * it can never give more than the business made.
 */
export function starterCashback(cb: Cashback): Cashback {
  const has = REWARD_GROUPS.some((g) => { const r = cb.rules[g]; return r && r.mode !== "off" && r.value > 0; });
  if (has) return cb;
  const half = { mode: "share" as const, value: 50 };
  return { ...cb, rules: { ...cb.rules, airtime: half, data: half, bills: half, transfers: half, crypto: half } };
}

export const EMPTY_CASHBACK: Cashback = { on: false, rules: {} };
export const EMPTY_REFERRAL: Referral = { on: false, referrer: "500", friend: "500", min_level: 1, min_payment: "1000", hold_hours: 24, monthly_limit: 20 };
const two = (v: unknown, fallback: string): string => (typeof v === "number" || (typeof v === "string" && /^\d+(\.\d+)?$/.test(v)) ? Number(v).toFixed(2) : fallback);

/** A saved programme made safe to read: anything missing or malformed falls back to "off". */
export function cleanProgram(row: { enabled?: unknown; cashback?: unknown; referral?: unknown; min_redeem?: unknown; low_alert?: unknown; auto_fund_pct?: unknown } | null | undefined): Program {
  const cb = CashbackZ.safeParse(row?.cashback), rf = ReferralZ.safeParse(row?.referral);
  return {
    enabled: row?.enabled === true,
    cashback: cb.success ? cb.data : EMPTY_CASHBACK, referral: rf.success ? rf.data : EMPTY_REFERRAL,
    min_redeem: two(row?.min_redeem, "100.00"), low_alert: two(row?.low_alert, "2000.00"),
    auto_fund_pct: Number.isFinite(Number(row?.auto_fund_pct)) ? Math.min(100, Math.max(0, Number(row?.auto_fund_pct))) : 0,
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

/** What the customer who invited earns from one of their friend's payments, in kobo: a share of what the business earned, never more. */
export function commissionFor(ongoing: Referral["ongoing"], earnedKobo: number): number {
  if (!ongoing?.on || earnedKobo <= 0) return 0;
  const pct = Math.min(MAX_ONGOING_PERCENT, Math.max(0, ongoing.percent));
  return Math.max(0, Math.floor(Math.min((earnedKobo * pct) / 100, earnedKobo) + 1e-6));
}

const LAGOS_MS = 3_600_000, DAY_MS = 86_400_000;
const lagosDay = (ms: number): number => Math.floor((ms + LAGOS_MS) / DAY_MS);
/**
 * How far a customer is into a streak: the days in a row (Lagos days) with a payment, ending today or yesterday,
 * counted only after their last streak bonus. `paidAt` are the times of their payments.
 */
export function streakProgress(paidAt: readonly string[], days: number, lastBonusAt: string | null, now: number): { done: number; of: number; paid_today: boolean } {
  const today = lagosDay(now), after = lastBonusAt ? lagosDay(Date.parse(lastBonusAt)) : -Infinity;
  const have = new Set(paidAt.map((t) => lagosDay(Date.parse(t))).filter((d) => Number.isFinite(d) && d > after));
  let d = have.has(today) ? today : today - 1, done = 0;
  while (have.has(d) && done < days) { done += 1; d -= 1; }
  return { done, of: days, paid_today: have.has(today) };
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
    /** Sent by itself from the share of earnings the business chose. */
    auto: row.source === "earnings" && typeof row.idempotency_key === "string" && row.idempotency_key.startsWith("auto-"),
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
const ENTRY_WORD: Record<string, string> = { cashback: "Cashback", referral: "Invite reward", welcome: "Welcome reward", commission: "Invite earnings", streak: "Streak bonus", promo: "Promo code" };
/** One reward as the customer sees it. `moving` is whether the move it belongs to is still with the bank. */
export function publicEntry(e: any, now: number, moving = false) {
  const kind = String(e?.kind ?? ""), group = typeof e?.details?.group === "string" ? (e.details.group as string) : null;
  const state: RewardState = e?.status === "reversed" ? "taken_back" : e?.status === "redeemed" ? (moving ? "moving" : "moved")
    : typeof e?.available_at === "string" && Date.parse(e.available_at) > now ? "waiting" : "available";
  const who = typeof e?.details?.friend === "string" ? e.details.friend : typeof e?.details?.from === "string" ? e.details.from : null;
  return {
    id: String(e?.id ?? ""), kind: kind in ENTRY_WORD ? kind : "cashback", amount: two(e?.amount, "0.00"), state,
    title: kind === "cashback" && group && group in GROUP_LABEL ? `Cashback · ${GROUP_LABEL[group as RewardGroup]}` : kind === "referral" && who ? `You invited ${who}` : kind === "welcome" && who ? `Invited by ${who}`
      : kind === "commission" && who ? `${who} made a payment` : kind === "streak" && Number(e?.details?.days) > 0 ? `${Number(e.details.days)} days in a row` : kind === "promo" && typeof e?.details?.code === "string" ? `Code ${e.details.code}` : ENTRY_WORD[kind] ?? "Reward",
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
export function publicProgram(p: Program, also: { promo?: boolean } = {}) {
  const rules = REWARD_GROUPS.flatMap((g) => { const r = p.cashback.rules[g]; return p.cashback.on && r && r.mode !== "off" && r.value > 0 ? [{ group: g, label: GROUP_LABEL[g], mode: r.mode, value: r.value }] : []; });
  return {
    on: (p.enabled && (rules.length > 0 || p.referral.on)) || also.promo === true,
    cashback: p.enabled && rules.length ? { rules, first_boost: p.cashback.first_boost ?? 1 } : null,
    streak: p.enabled && p.cashback.on && p.cashback.streak?.on && Number(p.cashback.streak.bonus) > 0 ? { days: p.cashback.streak.days, bonus: two(p.cashback.streak.bonus, "0.00") } : null,
    referral: p.enabled && p.referral.on ? {
      you: two(p.referral.referrer, "0.00"), friend: two(p.referral.friend, "0.00"), min_payment: two(p.referral.min_payment ?? "0", "0.00"), hold_hours: p.referral.hold_hours ?? 24,
      ongoing: p.referral.ongoing?.on && p.referral.ongoing.percent > 0 ? { percent: p.referral.ongoing.percent, months: p.referral.ongoing.months ?? null } : null,
    } : null,
    /** Whether a promo code can be entered. */
    promo: also.promo === true,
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

/** A promo code as its business sees it. */
export function publicPromo(row: any, used: number, now: number) {
  const ended = typeof row?.ends_at === "string" && Date.parse(row.ends_at) <= now, max = Math.max(1, Math.floor(Number(row?.max_uses)) || 1);
  return {
    id: String(row?.id ?? ""), code: String(row?.code ?? ""), amount: two(row?.amount, "0.00"), max_uses: max, used,
    state: row?.active !== true ? ("off" as const) : ended ? ("ended" as const) : used >= max ? ("used_up" as const) : ("on" as const),
    ends_at: typeof row?.ends_at === "string" ? row.ends_at : null,
  };
}
export type PublicPromo = ReturnType<typeof publicPromo>;

/** A share link that opens WhatsApp with the words ready. */
export const whatsappLink = (text: string): string => `https://wa.me/?text=${encodeURIComponent(text)}`;

const REWARD_EVENT = /^reward\.(earned|taken_back|moved|move_failed|invite_joined|invite_rewarded)$/;
/** A kept reward alert as it is sent to a business's server: only the named fields, whatever the stored copy holds. */
export function rewardEvent(payload: any): { type: string; data: Record<string, unknown> } | null {
  const type = typeof payload?.type === "string" ? payload.type : "", d = payload?.data;
  if (!REWARD_EVENT.test(type) || !d || typeof d !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const k of ["id", "customer_id", "friend_id", "kind", "amount", "currency", "status", "destination", "available_at", "transaction_id", "created_at"]) {
    const v = d[k]; if (v === null || typeof v === "string") out[k] = v;
  }
  return { type, data: out };
}

/** Everything the business's Rewards screen is given. */
export type RewardsDesk = {
  program: Program; saved: boolean; live: boolean;
  pool: { balance: string; funded: string; given: string };
  stats: { cashback: string; referral: string; promo: string; moved: string; fee_paid: string; from_earnings: string; customers: number; invited: number; joined: number };
  promos: PublicPromo[];
  low: boolean; deposit_fee: DepositRule; limits: { min: number; max: number };
  fundings: PublicFunding[]; open: PublicFunding | null;
};
export type RewardActivity = PublicEntry & { customer_id: string; customer: string };
