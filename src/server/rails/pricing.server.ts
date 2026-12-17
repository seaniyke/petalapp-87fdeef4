/**
 * The platform's fee rules in force: one row per operation in `rails_fee_defaults`, validated and merged over
 * the fallback in economics.ts. Read at most once a minute per worker; an unreadable table or an invalid row
 * falls back to the code rule for that operation, never to "no fee".
 */
import { FeeRuleZ, OPERATIONS, effectiveSchedule, platformRules, type FeeSchedule, type Operation } from "./economics";

const TTL_MS = 60_000;
let cache: { at: number; schedule: FeeSchedule } | null = null;
export const resetPricingCache = () => { cache = null; };

/** Stored rows → a schedule; rows for unknown operations or with an invalid rule are skipped. */
export function scheduleFromRows(rows: unknown): FeeSchedule {
  const out: FeeSchedule = {};
  if (!Array.isArray(rows)) return out;
  for (const r of rows) {
    const op = (r as { operation?: unknown } | null)?.operation;
    if (typeof op !== "string" || !(OPERATIONS as readonly string[]).includes(op)) continue;
    const rule = FeeRuleZ.safeParse((r as { rule?: unknown }).rule);
    if (rule.success) out[op as Operation] = JSON.parse(JSON.stringify(rule.data));
  }
  return out;
}

export async function platformSchedule(sb: any): Promise<FeeSchedule> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.schedule;
  let stored: FeeSchedule = {};
  let ok = false;
  try {
    const { data, error } = await sb.from("rails_fee_defaults").select("operation, rule");
    if (!error && Array.isArray(data)) { stored = scheduleFromRows(data); ok = true; }
  } catch { /* fall back to the code rules */ }
  const schedule = platformRules(stored);
  if (ok) cache = { at: Date.now(), schedule };
  return schedule;
}

/** A partner row with its charges resolved: `fee_schedule` is what its customers are charged (platform rules, its own overrides, its own prices on top); `platform_schedule` is the platform rules. Select `markups` with the row. */
export async function withPricing<T extends { fee_schedule?: FeeSchedule | null; revenue_share_pct?: unknown; markups?: unknown }>(sb: any, partner: T) {
  const platform_schedule = await platformSchedule(sb);
  return { ...partner, revenue_share_pct: Number(partner.revenue_share_pct ?? 0), platform_schedule, fee_schedule: effectiveSchedule(platform_schedule, partner.fee_schedule, partner.markups) };
}
