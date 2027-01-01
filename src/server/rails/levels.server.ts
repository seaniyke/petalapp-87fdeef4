/**
 * Customer levels with I/O: the editable rules, keeping each customer's stored level in step with the evidence,
 * the one gate every product route asks, and the partner/owner endpoints.
 */
import { fromUnits, toUnits } from "./economics";
import {
  DEFAULT_LEVELS, DEFAULT_WALLET_TIER, LEVELS, LevelRuleZ, asLevel, customerLevel, enforcedFor, evidenceOf, hasLevels, lagosDayStart, levelGate,
  levelRulesFromRows, publicLadder, publicLevel, publicWalletTier, rulesFor, walletTierFromRow, walletTierOf,
  type Evidence, type Level, type LevelRules, type Product, type Tier, type WalletTier,
} from "./levels";
import { fundingOf, walletGate } from "./wallet";

const TTL_MS = 60_000;
let cache: { at: number; rules: LevelRules } | null = null;
let tierCache: { at: number; tier: WalletTier } | null = null;
export const resetLevelCache = () => { cache = null; tierCache = null; };

/** The stored level rules, read at most once a minute per worker; null when they cannot be read. */
export async function storedRules(sb: any): Promise<LevelRules | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rules;
  try {
    const { data, error } = await sb.from("rails_level_rules").select("level, rule");
    if (!error && Array.isArray(data)) { cache = { at: Date.now(), rules: levelRulesFromRows(data) }; return cache.rules; }
  } catch { /* reported as unreadable */ }
  return null;
}
/** The rules to SHOW: an unreadable table falls back to the code rules. Never used to decide a refusal. */
export async function levelRules(sb: any): Promise<LevelRules> {
  return (await storedRules(sb)) ?? DEFAULT_LEVELS;
}

/** The owner's verified-wallet limits, read at most once a minute per worker; null when they cannot be read. */
export async function storedWalletTier(sb: any): Promise<WalletTier | null> {
  if (tierCache && Date.now() - tierCache.at < TTL_MS) return tierCache.tier;
  try {
    const { data, error } = await sb.from("rails_tier_rules").select("rule").eq("tier", "verified_wallet").maybeSingle();
    const tier = error ? null : walletTierFromRow(data);
    if (tier) { tierCache = { at: Date.now(), tier }; return tier; }
  } catch { /* reported as unreadable */ }
  return null;
}
/** The verified-wallet limits to SHOW. Never used to decide a refusal. */
export const shownWalletTier = async (sb: any): Promise<WalletTier> => (await storedWalletTier(sb)) ?? DEFAULT_WALLET_TIER;
/** A customer's level as a business sees it, with the figures in force now. */
export const shownLevel = async (sb: any, state: LevelState) => publicLevel(state.customer, state.evidence, await levelRules(sb), await shownWalletTier(sb));

export type LevelState = { customer: any; evidence: Evidence; level: Level | null; tier?: Tier | null };

/**
 * The rules that decide for this customer: the owner's level rules, with the verified wallet's own rule standing in
 * for a customer who holds one. Null when either cannot be read, so the caller refuses instead of guessing.
 */
export async function customerRules(sb: any, state: LevelState, rules: LevelRules | null): Promise<{ rules: LevelRules; wallet: WalletTier | null } | null> {
  if (!rules) return null;
  if (state.tier !== "verified_wallet") return { rules, wallet: null };
  const wallet = await storedWalletTier(sb);
  return wallet ? { rules: rulesFor(rules, wallet), wallet } : null;
}

/**
 * Works out a customer's level from what is held for them and saves it when it moved. The stored level is only a
 * copy for quick reads; this is the one place it is written after sign-up.
 */
export async function levelState(sb: any, customerId: string, known?: any): Promise<LevelState | null> {
  const customer = known ?? (await sb.from("rails_customers").select("*").eq("id", customerId).maybeSingle()).data;
  if (!customer) return null;
  const { data: rows } = await sb.from("rails_verifications").select("status, reason, result").eq("customer_id", customerId).eq("status", "verified");
  const evidence = evidenceOf(Array.isArray(rows) ? rows : []);
  const level = customerLevel(customer, evidence);
  const stored = level ?? 0;
  if (asLevel(customer.kyc_level) !== stored || customer.kyc_level == null) {
    await sb.from("rails_customers").update({ kyc_level: stored }).eq("id", customerId);
    customer.kyc_level = stored;
  }
  return { customer, evidence, level, tier: walletTierOf(customer, evidence) };
}

type Partner = { id: string; level_enforcement?: unknown; level_enforced_from?: unknown };
export type LevelDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: any) => Promise<T | Response>;
  db: () => Promise<any>;
};

/**
 * The gate: a refusal when levels block this customer from `product` (or from sending `amount`), otherwise null.
 * Nothing is read and nothing is refused while the partner's switch is off. When it is on and the check cannot be
 * made, the request is refused rather than let through.
 */
export async function levelRefusal(sb: any, p: Partner, c: any, product: Product, d: Pick<LevelDeps, "json" | "err">, opts: { amount?: string; key?: string } = {}): Promise<Response | null> {
  if (!c || !enforcedFor(p, c)) return null;
  const state = await levelState(sb, c.id, c);
  if (!state || state.level === null) return null;
  // The owner's own rules decide; the code fallback could be looser than what the owner set.
  const rules = (await customerRules(sb, state, await storedRules(sb)))?.rules;
  if (!rules) return d.err(503, "limit_check_unavailable", "The customer's level rules could not be read. Nothing was done.");
  const refuse = (no: NonNullable<ReturnType<typeof levelGate>>) => d.json({ error: no.code, message: no.message, level: no.level, required_level: no.required_level }, 403);
  const amount = opts.amount === undefined ? undefined : toUnits(opts.amount);
  const no = levelGate(state.level, rules, product, amount);
  if (no) return refuse(no);
  const cap = rules[state.level].daily_transfer_ngn;
  if (amount === undefined || cap === null) return null;
  // The day's allowance is held in the database, one customer at a time, before any money moves: two transfers
  // sent together cannot both fit under the limit.
  if (!opts.key) return d.err(503, "limit_check_unavailable", "The customer's daily limit could not be checked. Nothing was sent.");
  const { data, error } = await sb.rpc("rails_reserve_daily_transfer", {
    p_partner: p.id, p_customer: c.id, p_key: opts.key, p_amount: fromUnits(amount, 2), p_cap: fromUnits(toUnits(cap), 2), p_since: lagosDayStart(Date.now()),
  });
  if (error || !data || typeof data.ok !== "boolean") return d.err(503, "limit_check_unavailable", "The customer's daily limit could not be checked. Nothing was sent.");
  if (data.ok) return null;
  const over = levelGate(state.level, rules, product, amount, toUnits(String(data.spent ?? "0")));
  return over ? refuse(over) : d.err(503, "limit_check_unavailable", "The customer's daily limit could not be checked. Nothing was sent.");
}

/**
 * The gate a wallet always passes, whatever the business's level switch says: a person with no bank account uses
 * `product` only when their own rule (a starter's, or a verified wallet's) opens it. Null for everyone else.
 */
export async function walletRefusal(sb: any, c: any, product: Product, d: Pick<LevelDeps, "json" | "err">): Promise<Response | null> {
  if (!c || fundingOf(c) !== "wallet") return null;
  const unread = () => d.err(503, "limit_check_unavailable", "The customer's level rules could not be read. Nothing was done.");
  const state = await levelState(sb, c.id, c);
  if (!state || state.level === null) return unread();
  const rules = (await customerRules(sb, state, await storedRules(sb)))?.rules;
  if (!rules) return unread();
  const no = walletGate(state.level, rules, product);
  return no ? d.json({ error: no.code, message: no.message, level: no.level, required_level: no.required_level }, 403) : null;
}

/** Gives back a held allowance after the bank definitely refused the transfer. A no-op while the switch is off. */
export async function releaseTransferHold(sb: any, p: Partner, key: string): Promise<void> {
  if (p.level_enforcement !== "new" && p.level_enforcement !== "all") return;
  await sb.from("rails_transfer_holds").update({ released_at: new Date().toISOString() }).eq("partner_id", p.id).eq("idempotency_key", key).then(() => undefined, () => undefined);
}

/**
 * Whether a customer being created may be given `product`, at the level they will actually have: 1 once the bank
 * has opened their account, 0 otherwise. Null while the partner's switch is off.
 */
export async function signupRefusal(sb: any, p: Partner, level: 0 | 1, product: Product, d: Pick<LevelDeps, "json" | "err">): Promise<Response | null> {
  if (p.level_enforcement !== "new" && p.level_enforcement !== "all") return null;
  const rules = await storedRules(sb);
  if (!rules) return d.err(503, "limit_check_unavailable", "The customer's level rules could not be read. Nothing was done.");
  const no = levelGate(level, rules, product);
  return no ? d.json({ error: no.code, message: no.message, level: no.level, required_level: no.required_level }, 403) : null;
}

/** Partner routes: the ladder and one customer's level. */
export async function handleLevels(m: string, seg: string[], p: Partner, customerOf: (id: string) => Promise<any | null>, d: LevelDeps): Promise<Response | null> {
  const sb = await d.db();
  if (m === "GET" && seg.length === 1 && seg[0] === "levels") {
    return d.json({ levels: publicLadder(await levelRules(sb)), verified_wallet: publicWalletTier(await shownWalletTier(sb)), enforcement: p.level_enforcement ?? "off" });
  }
  if (m !== "GET" || seg[0] !== "customers" || seg.length !== 3 || seg[2] !== "level") return null;
  const c = await customerOf(seg[1]!);
  if (!c) return d.err(404, "not_found");
  if (!hasLevels(c)) return d.err(422, "individuals_only", "Levels apply to individual customers.");
  const state = await levelState(sb, c.id, c);
  if (!state) return d.err(404, "not_found");
  return d.json({ customer_id: c.id, level: await shownLevel(sb, state), enforced: enforcedFor(p, c) });
}

/** Owner routes: read and change what each level unlocks and its limits. A change applies within a minute. */
export async function handleLevelAdmin(req: Request, m: string, seg: string[], d: LevelDeps): Promise<Response | null> {
  if (seg[1] !== "levels") return null;
  const sb = await d.db();
  if (m === "GET" && seg.length === 2) { resetLevelCache(); return d.json({ levels: publicLadder(await levelRules(sb)) }); }
  if (m === "PUT" && seg.length === 3) {
    const level = Number(seg[2]);
    if (!(LEVELS as readonly number[]).includes(level)) return d.err(404, "unknown_level");
    const b = await d.body<any>(req, LevelRuleZ);
    if (b instanceof Response) return b;
    const { error } = await sb.from("rails_level_rules").upsert({ level, rule: b, updated_at: new Date().toISOString() }, { onConflict: "level" });
    if (error) return d.err(500, "db_error", error.message);
    resetLevelCache();
    return d.json({ level, rule: b });
  }
  return null;
}
