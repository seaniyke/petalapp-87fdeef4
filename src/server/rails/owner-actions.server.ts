/**
 * The changes Quarter's owner makes across businesses and customers. Every function here is called only after
 * the server function has checked the signed-in person is the platform owner, and every change is written to
 * `quarter_owner_actions` under that person. A customer's level is never set here: it only comes from checks.
 */
import { FeeRuleZ, OPERATIONS, ruleFor, type FeeRule, type Operation } from "./economics";
import { businessMove } from "./owner-actions";
import { platformSchedule, resetPricingCache } from "./pricing.server";

const fail = (code: string, message: string) => ({ ok: false as const, code, message });
async function note(sb: any, actor: string, action: string, ids: { partner_id?: string; customer_id?: string }, detail: unknown): Promise<void> {
  try { await sb.from("quarter_owner_actions").insert({ actor_user_id: actor, action, ...ids, detail }); } catch { /* the change itself stands */ }
}

/** Switches a business live, to test mode or off, and sets the share of fees it keeps. */
export async function changeBusiness(sb: any, actor: string, partnerId: string, input: unknown) {
  const { data: now, error } = await sb.from("rails_partners").select("id, status, revenue_share_pct").eq("id", partnerId).maybeSingle();
  if (error) return fail("not_read", "That business could not be read. Try again.");
  if (!now) return fail("not_found", "That business no longer exists.");
  const move = businessMove({ status: String(now.status), revenue_share_pct: Number(now.revenue_share_pct ?? 0) }, input);
  if (!move.ok) return move;
  // Only from the state the owner was looking at: two changes at once never overwrite each other.
  const { data: saved, error: failed } = await sb.from("rails_partners").update({ ...move.patch, updated_at: new Date().toISOString() }).eq("id", partnerId).eq("status", now.status).select("id, status, revenue_share_pct").maybeSingle();
  if (failed) return fail("not_saved", "That could not be saved. Try again.");
  if (!saved) return fail("changed", "This business changed a moment ago. Refresh and try again.");
  if (move.patch.status) await note(sb, actor, "business_status", { partner_id: partnerId }, { from: now.status, to: move.patch.status });
  if (move.patch.revenue_share_pct !== undefined) await note(sb, actor, "business_share", { partner_id: partnerId }, { from: Number(now.revenue_share_pct ?? 0), to: move.patch.revenue_share_pct });
  return { ok: true as const, status: String(saved.status), revenue_share_pct: Number(saved.revenue_share_pct ?? 0), wentLive: move.wentLive };
}

/** Puts a customer on hold (signed out everywhere, nothing sent or spent through Quarter) or releases them. */
export async function holdCustomer(sb: any, actor: string, customerId: string, hold: boolean, reason?: string) {
  const { data, error } = await sb.rpc("quarter_hold_customer", { p_actor: actor, p_customer: customerId, p_hold: hold, p_note: reason ?? null });
  if (error || !data) return fail("not_saved", "That could not be saved. Nothing changed.");
  if (data.ok !== true) {
    return data.code === "company_customer" ? fail("company_customer", "A business's own company customer cannot be put on hold. Switch the business off instead.")
      : fail("not_found", "That customer no longer exists.");
  }
  return { ok: true as const, held: data.held === true };
}

/** Quarter's own price for every operation, as it is charged now. */
export async function listPrices(sb: any) {
  resetPricingCache();
  const schedule = await platformSchedule(sb);
  const { data } = await sb.from("rails_fee_defaults").select("operation, updated_at");
  const at = new Map<string, string>((data ?? []).map((r: any) => [String(r.operation), String(r.updated_at ?? "")]));
  return OPERATIONS.map((op) => ({ operation: op as string, rule: JSON.parse(JSON.stringify(ruleFor(op, schedule))) as FeeRule, updated_at: at.get(op) ?? null }));
}

/** Saves one operation's price. The whole rule is replaced; it is in force within a minute. */
export async function savePrice(sb: any, actor: string, operation: string, rule: unknown) {
  if (!(OPERATIONS as readonly string[]).includes(operation)) return fail("unknown", "That price does not exist.");
  const parsed = FeeRuleZ.strict().safeParse(rule);
  if (!parsed.success) return fail("invalid", "One of those figures is not valid. Use plain numbers.");
  const next = parsed.data;
  if ((next.tiers ?? []).some((t) => Number(t.platform) > Number(t.fee))) return fail("invalid", "Quarter's part of a band cannot be more than the fee.");
  const before = ruleFor(operation as Operation, await platformSchedule(sb));
  const { error } = await sb.from("rails_fee_defaults").upsert({ operation, rule: next, updated_at: new Date().toISOString() }, { onConflict: "operation" });
  if (error) return fail("not_saved", "That price could not be saved. Nothing changed.");
  resetPricingCache();
  await note(sb, actor, "price", {}, { operation, from: before, to: next });
  return { ok: true as const, operation };
}
