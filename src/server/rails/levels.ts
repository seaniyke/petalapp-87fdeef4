/**
 * Customer levels: what an individual customer has proved about themselves, and what each level unlocks.
 * Pure rules, no I/O.
 *
 *   0  Guest     registered, nothing proved: a wallet, no bank account
 *   1  Starter   BVN or NIN confirmed by the bank (a bank account exists)
 *   2  Verified  ID document, live selfie with face match, sanctions screening
 *   3  Full      proof of address
 *
 * A level is never set by hand: it is worked out from the evidence held for the customer. What each level
 * unlocks and its limits are editable rows (`rails_level_rules`); the values here are only the fallback.
 */
import { z } from "zod";
import { fromUnits, toUnits } from "./economics";

export const LEVELS = [0, 1, 2, 3] as const;
export type Level = (typeof LEVELS)[number];
export const PRODUCTS = ["bank_account", "bill_payments", "bank_transfer", "ngn_card", "crypto", "usd_account", "usd_card", "wallet_transfer", "own_bank_withdrawal"] as const;
export type Product = (typeof PRODUCTS)[number];

const Money = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/, 'naira as a decimal string, e.g. "50000"');
/** `null` on a limit means "no limit". */
export const LevelRuleZ = z.object({
  name: z.string().trim().min(2).max(40),
  products: z.array(z.enum(PRODUCTS)).max(PRODUCTS.length),
  single_transfer_ngn: Money.nullable(),
  daily_transfer_ngn: Money.nullable(),
  max_balance_ngn: Money.nullable(),
}).strict();
export type LevelRule = z.infer<typeof LevelRuleZ>;
export type LevelRules = Record<Level, LevelRule>;

/** Level 0 is a starter wallet: loaded by bank transfer, held up to its limit and spent on bills only (owner, 1 Jan 2027). Everything else needs a proof. */
const L0: Product[] = ["bill_payments"];
const L1: Product[] = ["bank_account", "bill_payments", "bank_transfer", "wallet_transfer", "usd_card", "ngn_card", "own_bank_withdrawal"];
const L2: Product[] = [...L1, "crypto"];
/** Fallback only, used for a level whose stored row is missing or invalid. Amounts follow what Kuda, Moniepoint and OPay publish (16 Dec 2026). */
export const DEFAULT_LEVELS: LevelRules = {
  0: { name: "Guest", products: L0, single_transfer_ngn: "0", daily_transfer_ngn: "0", max_balance_ngn: "100000" },
  1: { name: "Starter", products: L1, single_transfer_ngn: "50000", daily_transfer_ngn: "300000", max_balance_ngn: "300000" },
  2: { name: "Verified", products: L2, single_transfer_ngn: "100000", daily_transfer_ngn: "1000000", max_balance_ngn: "500000" },
  3: { name: "Full", products: [...L2, "usd_account"], single_transfer_ngn: "5000000", daily_transfer_ngn: "25000000", max_balance_ngn: null },
};

/** The three limits Quarter's owner edits on a level; what a level opens is not changed from that screen. */
export const LevelLimitsZ = z.object({ single_transfer_ngn: Money.nullable(), daily_transfer_ngn: Money.nullable(), max_balance_ngn: Money.nullable() }).strict();
export type LevelLimits = z.infer<typeof LevelLimitsZ>;

/**
 * The verified wallet: a customer whose ID check passed but who has no bank account (owner, 1 Jan 2027). Its
 * limits are the owner's, kept in `rails_tier_rules`; the figures here are only Quarter's starting guess.
 */
const Dollars = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, 'dollars as a decimal string, e.g. "500"');
export const WalletTierZ = z.object({
  max_balance_ngn: Money.nullable(), daily_wallet_transfer_ngn: Money.nullable(), daily_own_bank_ngn: Money.nullable(), daily_crypto_send_usd: Dollars.nullable(),
}).strict();
export type WalletTier = z.infer<typeof WalletTierZ>;
export const DEFAULT_WALLET_TIER: WalletTier = { max_balance_ngn: "500000", daily_wallet_transfer_ngn: "200000", daily_own_bank_ngn: "500000", daily_crypto_send_usd: "500" };
/** The stored verified-wallet limits; null when the row is missing or not valid (never silently the fallback). */
export function walletTierFromRow(row: unknown): WalletTier | null {
  const parsed = WalletTierZ.safeParse((row as { rule?: unknown } | null)?.rule);
  return parsed.success ? parsed.data : null;
}

/**
 * What a verified wallet opens. Buying and sending crypto and the naira card loaded from the wallet are added here
 * when each is built; nothing that sends money to another person's bank account ever is.
 */
export const VERIFIED_WALLET_PRODUCTS: Product[] = ["bill_payments", "wallet_transfer", "own_bank_withdrawal", "usd_card"];
export const VERIFIED_WALLET_NAME = "Verified wallet";
/** The verified wallet written as a level's rule, so every gate that reads a level's rule reads it the same way. */
export const verifiedWalletRule = (t: WalletTier): LevelRule => ({
  name: VERIFIED_WALLET_NAME, products: VERIFIED_WALLET_PRODUCTS, single_transfer_ngn: null, daily_transfer_ngn: t.daily_wallet_transfer_ngn, max_balance_ngn: t.max_balance_ngn,
});
/** The rules as they apply to a verified-wallet customer: their own rule stands where the starter level's would. */
export const rulesFor = (rules: LevelRules, t: WalletTier): LevelRules => ({ ...rules, 0: verifiedWalletRule(t) });

const isLevel = (v: unknown): v is Level => typeof v === "number" && (LEVELS as readonly number[]).includes(v);
export const asLevel = (v: unknown): Level => (isLevel(v) ? v : 0);

/** Stored rows over the fallback; a row for an unknown level or with an invalid rule is skipped. */
export function levelRulesFromRows(rows: unknown): LevelRules {
  const out: LevelRules = { ...DEFAULT_LEVELS };
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    const level = (r as { level?: unknown } | null)?.level;
    const rule = LevelRuleZ.safeParse((r as { rule?: unknown } | null)?.rule);
    if (isLevel(level) && rule.success) out[level] = rule.data;
  }
  return out;
}

type CheckRow = { status?: unknown; reason?: unknown; result?: { checks?: Record<string, unknown> | null } | null };
export type Evidence = { identity: boolean; address: boolean };

/**
 * What the customer's verified checks prove. A part counts when the provider passed it; a part the provider left
 * for review counts only on a check the owner approved by hand. A failed part never counts.
 */
export function evidenceOf(rows: readonly CheckRow[] | null | undefined): Evidence {
  const out: Evidence = { identity: false, address: false };
  for (const row of rows ?? []) {
    if (row?.status !== "verified") continue;
    const owner = row.reason === "owner_approved";
    const checks = row.result?.checks ?? {};
    const ok = (k: string) => checks[k] === "passed" || (owner && checks[k] === "review");
    if (ok("document") && ok("liveness") && ok("face_match") && ok("sanctions")) out.identity = true;
    if (ok("address")) out.address = true;
  }
  return out;
}

type CustomerFacts = { account_type?: unknown; pooled?: unknown; country?: unknown; safehaven_account_number?: unknown };
const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;
/** Levels describe a person; a company or a pooled company customer has none. */
export const hasLevels = (c: CustomerFacts): boolean => (c.account_type ?? "individual") === "individual" && c.pooled !== true;
/** BVN and NIN exist only in Nigeria; elsewhere the ID document is the first proof. */
const needsBankIdentity = (c: CustomerFacts) => String(c.country ?? "NG").toUpperCase() === "NG";

/** The level the evidence supports. Each level needs the one before it. `null` when levels do not apply. */
export function customerLevel(c: CustomerFacts, ev: Evidence): Level | null {
  if (!hasLevels(c)) return null;
  const bank = filled(c.safehaven_account_number);
  if (needsBankIdentity(c) && !bank) return 0;
  if (!ev.identity) return bank ? 1 : 0;
  return ev.address ? 3 : 2;
}

export type Tier = "verified_wallet";
/**
 * A person whose ID check passed but who has no bank account holds a verified wallet. They stay at level 0 on the
 * ladder (no bank has confirmed a BVN or NIN), and the wallet's own rule decides what they may do.
 */
export const walletTierOf = (c: CustomerFacts, ev: Evidence): Tier | null => (customerLevel(c, ev) === 0 && ev.identity ? "verified_wallet" : null);

export type Requirement = "bvn_or_nin" | "id_document_and_selfie" | "proof_of_address";
/** What is still missing for the next level, and how it is collected. `null` at the top or when levels do not apply. */
export type OtherWay = { tier: Tier; requires: Requirement[]; via: "hosted_session" };
export function nextStep(c: CustomerFacts, ev: Evidence): { level: Level; requires: Requirement[]; via: "bank_identity" | "hosted_session"; or?: OtherWay } | null {
  const level = customerLevel(c, ev);
  if (level === null || level === 3) return null;
  // A starter has two ways up: the bank confirms a BVN or NIN (a bank account), or the ID check alone (a verified wallet).
  if (level === 0 && needsBankIdentity(c)) {
    return ev.identity ? { level: 2, requires: ["bvn_or_nin"], via: "bank_identity" }
      : { level: 1, requires: ["bvn_or_nin"], via: "bank_identity", or: { tier: "verified_wallet", requires: ["id_document_and_selfie"], via: "hosted_session" } };
  }
  if (!ev.identity) return { level: 2, requires: ["id_document_and_selfie"], via: "hosted_session" };
  return { level: 3, requires: ["proof_of_address"], via: "hosted_session" };
}

/** Whether a hosted session opened for `target` has nothing left to collect. */
export function targetMet(target: 2 | 3, ev: Evidence): boolean {
  return target === 2 ? ev.identity : ev.identity && ev.address;
}

const limit = (v: string | null) => (v === null ? null : fromUnits(toUnits(v), 2));
export function publicRule(level: Level, rule: LevelRule) {
  return {
    level, name: rule.name, unlocks: rule.products,
    limits: { single_transfer: limit(rule.single_transfer_ngn), daily_transfer: limit(rule.daily_transfer_ngn), max_balance: limit(rule.max_balance_ngn), currency: "ngn" },
  };
}
const REQUIRES: Record<Level, Requirement[]> = { 0: [], 1: ["bvn_or_nin"], 2: ["id_document_and_selfie"], 3: ["proof_of_address"] };
/** The whole ladder, for a partner to show in its own app. */
export const publicLadder = (rules: LevelRules) => LEVELS.map((l) => ({ ...publicRule(l, rules[l]), requires: REQUIRES[l] }));

/** The verified wallet as a partner shows it beside the ladder. */
export function publicWalletTier(t: WalletTier) {
  return {
    tier: "verified_wallet" as const, name: VERIFIED_WALLET_NAME, unlocks: VERIFIED_WALLET_PRODUCTS, requires: ["id_document_and_selfie"] as Requirement[],
    limits: { max_balance: limit(t.max_balance_ngn), daily_wallet_transfer: limit(t.daily_wallet_transfer_ngn), daily_own_bank_withdrawal: limit(t.daily_own_bank_ngn), currency: "ngn" },
  };
}

/** A customer's level as a partner sees it. A verified wallet is shown by its own name, unlocks and limits. */
export function publicLevel(c: CustomerFacts, ev: Evidence, rules: LevelRules, wallet: WalletTier = DEFAULT_WALLET_TIER) {
  const level = customerLevel(c, ev);
  if (level === null) return null;
  const next = nextStep(c, ev);
  const up = next ? { ...next, name: rules[next.level].name } : null;
  if (!walletTierOf(c, ev)) return { ...publicRule(level, rules[level]), next: up };
  const shown = publicRule(level, verifiedWalletRule(wallet));
  return { ...shown, tier: "verified_wallet" as const, limits: { ...shown.limits, daily_own_bank_withdrawal: limit(wallet.daily_own_bank_ngn) }, next: up };
}

export type Enforcement = "off" | "new" | "all";
/** Whether levels block this customer: never while off; with "new", only customers created after the switch. */
export function enforcedFor(p: { level_enforcement?: unknown; level_enforced_from?: unknown }, c: CustomerFacts & { created_at?: unknown }): boolean {
  if (!hasLevels(c)) return false;
  if (p.level_enforcement === "all") return true;
  if (p.level_enforcement !== "new") return false;
  const from = Date.parse(String(p.level_enforced_from ?? "")), made = Date.parse(String(c.created_at ?? ""));
  // An unreadable date counts as a new customer: the switch is on, so the doubt is not resolved in the open direction.
  return !Number.isFinite(from) || !Number.isFinite(made) || made >= from;
}

export type Refusal = { code: "level_required" | "transfer_limit_exceeded" | "daily_limit_exceeded"; message: string; level: Level; required_level: Level | null };
const naira = (units: bigint) => `₦${fromUnits(units, 2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/**
 * Why a customer at `level` may not use `product` (or move `amount` on top of `spentToday`), or null when they may.
 * `required_level` is the lowest level that would allow it; null when no level does.
 */
export function levelGate(level: Level, rules: LevelRules, product: Product, amount?: bigint, spentToday = 0n): Refusal | null {
  const above = LEVELS.filter((l) => l > level);
  if (!rules[level].products.includes(product)) {
    const need = LEVELS.find((l) => rules[l].products.includes(product)) ?? null;
    return { code: "level_required", level, required_level: need !== null && need > level ? need : null, message: need !== null && need > level ? `This needs level ${need} (${rules[need].name}).` : "This is not available on the customer's level." };
  }
  if (amount === undefined) return null;
  const cap = (l: Level, k: "single_transfer_ngn" | "daily_transfer_ngn") => (rules[l][k] === null ? null : toUnits(rules[l][k] as string));
  const single = cap(level, "single_transfer_ngn");
  if (single !== null && amount > single) {
    const need = above.find((l) => { const s = cap(l, "single_transfer_ngn"); return s === null || amount <= s; }) ?? null;
    return { code: "transfer_limit_exceeded", level, required_level: need, message: `Level ${level} (${rules[level].name}) can send up to ${naira(single)} at a time.` };
  }
  const daily = cap(level, "daily_transfer_ngn");
  if (daily !== null && spentToday + amount > daily) {
    const need = above.find((l) => { const d = cap(l, "daily_transfer_ngn"); return d === null || spentToday + amount <= d; }) ?? null;
    return { code: "daily_limit_exceeded", level, required_level: need, message: `Level ${level} (${rules[level].name}) can send up to ${naira(daily)} a day; ${naira(spentToday)} has gone out today.` };
  }
  return null;
}

/** The start of today in Lagos (UTC+1, no daylight saving): the day a daily limit counts over. */
export function lagosDayStart(nowMs: number): string {
  const shifted = new Date(nowMs + 3_600_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 3_600_000).toISOString();
}

