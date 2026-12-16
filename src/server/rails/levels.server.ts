/**
 * Customer levels with I/O: the editable rules, keeping each customer's stored level in step with the evidence,
 * the one gate every product route asks, and the partner/owner endpoints.
 */
import { toUnits } from "./economics";
import {
  DEFAULT_LEVELS, LEVELS, LevelRuleZ, asLevel, customerLevel, enforcedFor, evidenceOf, hasLevels, lagosDayStart, levelGate,
  levelRulesFromRows, publicLadder, publicLevel, type Evidence, type Level, type LevelRules, type Product,
} from "./levels";

const TTL_MS = 60_000;
let cache: { at: number; rules: LevelRules } | null = null;
export const resetLevelCache = () => { cache = null; };

/** The level rules in force, read at most once a minute per worker; an unreadable table falls back to the code rules. */
export async function levelRules(sb: any): Promise<LevelRules> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rules;
  try {
    const { data, error } = await sb.from("rails_level_rules").select("level, rule");
    if (!error && Array.isArray(data)) { cache = { at: Date.now(), rules: levelRulesFromRows(data) }; return cache.rules; }
  } catch { /* fall back to the code rules */ }
  return DEFAULT_LEVELS;
}

export type LevelState = { customer: any; evidence: Evidence; level: Level | null };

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
  return { customer, evidence, level };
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
export async function levelRefusal(sb: any, p: Partner, c: any, product: Product, d: Pick<LevelDeps, "json" | "err">, opts: { amount?: string } = {}): Promise<Response | null> {
  if (!c || !enforcedFor(p, c)) return null;
  const state = await levelState(sb, c.id, c);
  if (!state || state.level === null) return null;
  const rules = await levelRules(sb);
  let amount: bigint | undefined, spent = 0n;
  if (opts.amount !== undefined) {
    amount = toUnits(opts.amount);
    if (rules[state.level].daily_transfer_ngn !== null) {
      const { data, error } = await sb.from("rails_transactions").select("amount").eq("customer_id", c.id).eq("kind", "bank_transfer")
        .neq("status", "failed").gte("created_at", lagosDayStart(Date.now())).limit(5000);
      if (error || !Array.isArray(data)) return d.err(503, "limit_check_unavailable", "The customer's daily limit could not be checked. Nothing was sent.");
      for (const r of data) spent += toUnits(String(r.amount ?? "0"));
    }
  }
  const no = levelGate(state.level, rules, product, amount, spent);
  return no ? d.json({ error: no.code, message: no.message, level: no.level, required_level: no.required_level }, 403) : null;
}

/** Whether a customer about to be created (level 1 at most) may be given `product` at sign-up. */
export async function signupRefusal(sb: any, p: Partner, product: Product, d: Pick<LevelDeps, "json">): Promise<Response | null> {
  if (p.level_enforcement !== "new" && p.level_enforcement !== "all") return null;
  const no = levelGate(1, await levelRules(sb), product);
  return no ? d.json({ error: no.code, message: no.message, level: no.level, required_level: no.required_level }, 403) : null;
}

/** Partner routes: the ladder and one customer's level. */
export async function handleLevels(m: string, seg: string[], p: Partner, customerOf: (id: string) => Promise<any | null>, d: LevelDeps): Promise<Response | null> {
  const sb = await d.db();
  if (m === "GET" && seg.length === 1 && seg[0] === "levels") {
    return d.json({ levels: publicLadder(await levelRules(sb)), enforcement: p.level_enforcement ?? "off" });
  }
  if (m !== "GET" || seg[0] !== "customers" || seg.length !== 3 || seg[2] !== "level") return null;
  const c = await customerOf(seg[1]!);
  if (!c) return d.err(404, "not_found");
  if (!hasLevels(c)) return d.err(422, "individuals_only", "Levels apply to individual customers.");
  const state = await levelState(sb, c.id, c);
  if (!state) return d.err(404, "not_found");
  return d.json({ customer_id: c.id, level: publicLevel(state.customer, state.evidence, await levelRules(sb)), enforced: enforcedFor(p, c) });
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
