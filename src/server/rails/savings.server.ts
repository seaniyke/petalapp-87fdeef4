/**
 * Target savings for a business's customers: `/customers/:id/savings…`, the business's own read at
 * `/savings/goals`, and the one question every payment out of a saver's bank account asks first (`savingsRefusal`).
 *
 * The money stays in the customer's own account. The database decides what is set aside, whether more fits and
 * whether a payment still fits beside it (migration 0127); this file reads the bank's balance for it, pauses a card
 * that spends straight from the account before anything is set aside, and switches such a card back on only once
 * nothing is.
 */
import { AkawoCreateInput, SavingsAddInput, SavingsCreateInput, dayAllowed, lagosToday } from "@/lib/quarter-savings";
import { computeFee, fromUnits, markupOf, ruleFor, toUnits, type FeeSchedule } from "./economics";
import { safeHaven, sudo } from "./providers.server";
import { sudoDone } from "./cards";
import { pageLimit } from "@/lib/paging";
import { z } from "zod";

export type SavingsDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  db: () => Promise<any>;
  customerOf: (id: string) => Promise<any>;
  /** Writes one ledger row with the fee shared as the rules say. */
  record: (row: any) => Promise<any>;
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
};
type Partner = { id: string; fee_schedule: FeeSchedule };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATUS: Record<string, number> = { no_plan: 409, early_not_offered: 409, not_locked: 409, breaking: 409, fee_not_taken: 422, savings_off: 403, verify_first: 403, customer_on_hold: 403, not_found: 404, no_such_goal: 404, conflict: 409, card_pause_failed: 503, balance_unavailable: 503 };
const naira = (v: unknown): string => { const n = Number(v); return Number.isFinite(n) ? n.toFixed(2) : "0.00"; };

/** What the bank says is free in the account right now, in naira; null when it cannot be read. */
async function freeBalance(c: { safehaven_account_id?: string | null }): Promise<number | null> {
  if (!c.safehaven_account_id) return null;
  try {
    const r = await safeHaven("GET", `/accounts/${encodeURIComponent(c.safehaven_account_id)}`);
    const a = r.data?.data;
    if (!r.ok || !a || !Number.isFinite(Number(a.accountBalance))) return null;
    return Number(a.accountBalance) - (Number(a.lienBalance) || 0);
  } catch { return null; }
}

export type SavingsNo = { status: number; code: string; message: string };
/**
 * Asked before money leaves a customer's bank account. Nothing is read for a customer with nothing set aside.
 * For a saver the payment must fit in what is free after savings; when that cannot be checked the payment is
 * refused rather than let through. `balance` is the bank's free balance when the caller has just read it.
 */
export async function savingsRefusal(sb: any, c: { id?: string; safehaven_account_id?: string | null; savings_locked?: unknown } | null | undefined, need: bigint, key: string, balance?: number | null): Promise<SavingsNo | null> {
  if (!c?.id) return null;
  let locked = c.savings_locked;
  if (locked === undefined) {
    const { data, error } = await sb.from("rails_customers").select("savings_locked").eq("id", c.id).maybeSingle();
    if (error) return { status: 503, code: "savings_check_unavailable", message: "Your savings could not be checked. Nothing was sent." };
    locked = data?.savings_locked;
  }
  if (!(Number(locked) > 0)) return null;
  const free = balance ?? (await freeBalance(c));
  if (free === null || !Number.isFinite(free)) return { status: 503, code: "savings_check_unavailable", message: "Your balance could not be read. Nothing was sent." };
  const { data, error } = await sb.rpc("rails_savings_spend", { p_customer: c.id, p_key: key, p_amount: fromUnits(need, 2), p_balance: free.toFixed(2) });
  if (error || !data || typeof data.ok !== "boolean") return { status: 503, code: "savings_check_unavailable", message: "Your savings could not be checked. Nothing was sent." };
  if (data.ok) return null;
  return { status: 402, code: "savings_locked", message: `₦${naira(data.locked)} of this balance is set aside in savings. ₦${naira(data.free)} is free to spend. Nothing was sent.` };
}

/** Pauses every active card that spends straight from the account. True only when each one is confirmed paused. */
export async function pauseForSavings(sb: any, customerId: string): Promise<boolean> {
  const { data, error } = await sb.from("rails_cards").select("id, sudo_card_id").eq("customer_id", customerId).eq("funding", "account").eq("status", "active");
  if (error) return false;
  let all = true;
  for (const card of data ?? []) {
    let r: any = null;
    try { r = await sudo("PUT", `/cards/${encodeURIComponent(card.sudo_card_id)}`, { status: "inactive" }); } catch { r = null; }
    if (!r || !sudoDone(r)) { all = false; continue; }
    const { error: e } = await sb.from("rails_cards").update({ status: "inactive", frozen_reason: "savings", updated_at: new Date().toISOString() }).eq("id", card.id);
    if (e) all = false;
  }
  return all;
}

/**
 * Switches back on the cards that were paused for savings, only once nothing is set aside. A card the customer or
 * the business froze themselves is never touched. A card the card maker would not switch on stays paused and is
 * tried again the next time this runs.
 */
export async function wakeAfterSavings(sb: any, customerId: string): Promise<void> {
  const { data, error } = await sb.rpc("rails_savings_wake_cards", { p_customer: customerId });
  if (error || !Array.isArray(data) || data.length === 0) return;
  for (const card of data) {
    let r: any = null;
    try { r = await sudo("PUT", `/cards/${encodeURIComponent(card.sudo_card_id)}`, { status: "active" }); } catch { r = null; }
    if (!r || !sudoDone(r)) await sb.from("rails_cards").update({ status: "inactive", frozen_reason: "savings", updated_at: new Date().toISOString() }).eq("id", card.id);
  }
  // Money set aside while the cards were being switched on pauses them again.
  const { data: locked } = await sb.rpc("rails_savings_locked", { p_customer: customerId });
  if (Number(locked) > 0) await pauseForSavings(sb, customerId);
}

/** After money was set aside: any account card the card maker still shows as active is paused again. */
async function confirmPaused(sb: any, customerId: string): Promise<void> {
  const { data } = await sb.from("rails_cards").select("id, sudo_card_id").eq("customer_id", customerId).eq("funding", "account").eq("frozen_reason", "savings");
  for (const card of data ?? []) {
    try {
      const live = await sudo("GET", `/cards/${encodeURIComponent(card.sudo_card_id)}`);
      if (live.ok && String(live.data?.data?.status) === "active") await sudo("PUT", `/cards/${encodeURIComponent(card.sudo_card_id)}`, { status: "inactive" });
    } catch { /* looked at again the next time savings are read */ }
  }
}

/**
 * What opening a goal early costs: the business's own price for it (nothing from Quarter unless its rule says so),
 * never more than what is in the goal. Nothing when the business has set no price, which means no early opening.
 */
export function earlyFee(saved: string, schedule: FeeSchedule): { fee: bigint; markup: bigint } {
  const rule = ruleFor("savings_break", schedule), had = toUnits(saved);
  const asked = computeFee(saved, rule), fee = asked > had ? had : asked;
  const own = markupOf(saved, rule);
  return { fee, markup: own > fee ? fee : own };
}
/**
 * What a business keeps when an Akawo card closes: one day's amount, never more than what is in the card. All of it
 * is the business's, less whatever the platform's own rule for it says (nothing by default).
 */
export function akawoFee(saved: string, keep: string, schedule: FeeSchedule): { fee: bigint; markup: bigint } {
  const had = toUnits(saved), day = toUnits(keep), fee = day > had ? had : day;
  const ours = computeFee(fromUnits(fee, 2), ruleFor("akawo_keep", schedule));
  return { fee, markup: fee - (ours > fee ? fee : ours) };
}
const breakRef = (txId: string) => `svb-${txId}`;

/** Ends a claimed early opening from what the bank says about its fee. An unclear answer changes nothing. */
async function finishBreak(sb: any, p: { id: string }, goal: { id: string; customer_id: string }, tx: any, outcome: "confirmed" | "failed" | "uncertain"): Promise<any | null> {
  if (outcome === "uncertain") return null;
  const { closeTx } = await import("./usd-cards.server");
  if (outcome === "failed") {
    if (tx) await closeTx(sb, tx, "failed", { reason: "fee_not_taken" });
    return (await sb.rpc("rails_savings_break_close", { p_partner: p.id, p_goal: goal.id, p_taken: false, p_tx: tx?.id ?? null })).data;
  }
  await closeTx(sb, tx, "successful", { fee_collection: "collected" }, breakRef(tx.id));
  const { data } = await sb.rpc("rails_savings_break_close", { p_partner: p.id, p_goal: goal.id, p_taken: true, p_tx: tx.id });
  await wakeAfterSavings(sb, goal.customer_id);
  return data;
}

/**
 * Early openings whose fee had no clear answer are looked up at the bank under their own reference, never sent
 * again. One claimed with no ledger row after two minutes never reached the bank and is put back as locked.
 */
export async function settleBreaks(sb: any, filter: { customer?: string } = {}): Promise<void> {
  let q = sb.from("rails_savings_goals").select("id, partner_id, customer_id, break_tx, break_at, status").eq("break_state", "claimed").limit(20);
  if (filter.customer) q = q.eq("customer_id", filter.customer);
  const { data } = await q;
  const { bankTransferStatus } = await import("./bank-transfer.server");
  for (const g of data ?? []) {
    try {
      const p = { id: String(g.partner_id) };
      const { data: tx } = g.break_tx ? await sb.from("rails_transactions").select("*").eq("id", g.break_tx).maybeSingle() : { data: null };
      if (!tx) {
        if (g.break_at && Date.now() - Date.parse(String(g.break_at)) > 120_000) await finishBreak(sb, p, g, null, "failed");
        continue;
      }
      if (tx.status === "successful") { await finishBreak(sb, p, g, tx, "confirmed"); continue; }
      if (tx.status === "failed") { await sb.rpc("rails_savings_break_close", { p_partner: p.id, p_goal: g.id, p_taken: false, p_tx: tx.id }); continue; }
      // A goal that has since opened on its own day is no longer held by the claim; its fee is still looked up for a week, so one
      // the bank did take is booked once and one it refused is closed, and after that the claim is dropped with the row left for the owner.
      if (g.status === "released" && g.break_at && Date.now() - Date.parse(String(g.break_at)) > 7 * 86_400_000) { await sb.rpc("rails_savings_break_close", { p_partner: p.id, p_goal: g.id, p_taken: false, p_tx: tx.id }); continue; }
      const r = await safeHaven("POST", "/transfers/status", { paymentReference: breakRef(tx.id) });
      // Not found is not proof the fee was never taken: only the bank's own record of this payment decides.
      if (!r.ok || Number(r.data?.statusCode ?? 200) !== 200 || !r.data?.data) continue;
      const status = bankTransferStatus(r.data.data);
      if (status !== "pending") await finishBreak(sb, p, g, tx, status === "successful" ? "confirmed" : "failed");
    } catch { /* looked at again on the next read or tick */ }
  }
}

export async function handleSavings(req: Request, m: string, seg: string[], p: Partner, d: SavingsDeps): Promise<Response> {
  const id = seg[1] ?? "";
  if (!UUID.test(id) || seg.length > 5) return d.err(404, "not_found");
  const sb = await d.db(), today = lagosToday(Date.now());
  const customer = await d.customerOf(id);
  if (!customer) return d.err(404, "customer_not_found");
  const refuse = (code: string, extra: Record<string, unknown> = {}) => d.json({ error: code, ...extra }, STATUS[code] ?? 422);
  const sent = async <T,>(schema: z.ZodType<T>): Promise<T | null> => { try { const b = schema.safeParse(await req.json()); return b.success ? b.data : null; } catch { return null; } };

  if (seg.length === 3 && m === "GET") {
    const { data: on, error: e0 } = await sb.from("rails_partners").select("savings, akawo").eq("id", p.id).maybeSingle();
    if (e0) return d.err(503, "savings_unavailable");
    // A business that switched savings off still shows a customer what they set aside, so it can be opened on its day.
    if (!on?.savings && !on?.akawo && !(Number(customer.savings_locked) > 0)) return d.err(403, "savings_off");
    if (Number(customer.savings_locked) > 0) await settleBreaks(sb, { customer: id });
    // A goal whose day has come opens when it is looked at, and the cards paused for it come back.
    const { data: due } = await sb.from("rails_savings_goals").select("id").eq("partner_id", p.id).eq("customer_id", id).eq("status", "saving").lte("release_on", today);
    for (const g of due ?? []) {
      const r = await sb.rpc("rails_savings_release", { p_partner: p.id, p_customer: id, p_goal: g.id, p_today: today });
      // An Akawo card pays out through its kept day: taken once, then the rest opens.
      if (r.data?.error === "keep_first") await closeCard(req, seg, g.id, p, d).catch(() => undefined);
    }
    await wakeAfterSavings(sb, id);
    const { data, error } = await sb.rpc("rails_savings_mine", { p_partner: p.id, p_customer: id });
    if (error || !data || !Array.isArray(data.goals)) return d.err(503, "savings_unavailable");
    return d.json({ ...data, on: on?.savings === true, akawo: on?.akawo === true });
  }
  if (seg.length === 4 && seg[3] === "akawo" && m === "POST") {
    const b = await sent(AkawoCreateInput);
    if (!b) return d.err(422, "invalid");
    const r = await sb.rpc("rails_akawo_create", { p_partner: p.id, p_customer: id, p_name: b.name, p_amount: b.amount, p_days: b.days, p_today: today });
    if (r.error || !r.data) return d.err(503, "savings_unavailable");
    return r.data.ok === false ? refuse(String(r.data.error)) : d.json(r.data, 201);
  }
  if (seg.length === 3 && m === "POST") {
    const b = await sent(SavingsCreateInput);
    if (!b) return d.err(422, "invalid");
    if (!dayAllowed(b.release_on, today)) return d.err(422, "bad_date");
    const r = await sb.rpc("rails_savings_create", { p_partner: p.id, p_customer: id, p_name: b.name, p_target: b.target, p_release: b.release_on, p_every: b.every, p_amount: b.step, p_today: today });
    if (r.error || !r.data) return d.err(503, "savings_unavailable");
    return r.data.ok === false ? refuse(String(r.data.error)) : d.json(r.data, 201);
  }
  const goal = seg[3] ?? "";
  if (seg.length !== 5 || !UUID.test(goal)) return d.err(404, "not_found");
  // Opening early: what it costs (GET), and doing it (POST). Offered only where the business has set a price for it.
  if (seg[4] === "break" && (m === "GET" || m === "POST")) {
    const { data: g, error } = await sb.from("rails_savings_goals").select("id, customer_id, saved, status, release_on, break_state, kind, keep, keep_tries").eq("id", goal).eq("partner_id", p.id).eq("customer_id", id).maybeSingle();
    if (error) return d.err(503, "savings_unavailable");
    if (!g) return refuse("no_such_goal");
    if (g.break_state === "claimed" && g.status === "saving" && g.release_on > today) return m === "GET" ? refuse("breaking") : d.json({ status: "processing" }, 202);
    const akawo = g.kind === "akawo";
    // A goal is opened for a fee only before its day. An Akawo card always closes through its kept day, on its day too.
    if (g.status !== "saving" || !(Number(g.saved) > 0) || (g.release_on <= today && !akawo)) return refuse("not_locked");
    const saved = Number(g.saved).toFixed(2), cost = akawo ? akawoFee(saved, Number(g.keep).toFixed(2), p.fee_schedule) : earlyFee(saved, p.fee_schedule);
    if (cost.fee <= 0n) return refuse("early_not_offered");
    const fee = fromUnits(cost.fee, 2), get = fromUnits(toUnits(saved) - cost.fee, 2);
    if (m === "GET") return d.json({ saved, fee, get });
    if (customer.held_at) return refuse("customer_on_hold");
    const master = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "";
    if (!/^\d{10}$/.test(master) || !customer.safehaven_account_number) return d.err(503, "savings_unavailable");
    // Claimed first, so one goal is opened early once; then written down before the bank is asked for the fee.
    const claim = await sb.rpc("rails_savings_break_claim", { p_partner: p.id, p_customer: id, p_goal: goal, p_fee: fee, p_today: today });
    if (claim.error || !claim.data) return d.err(503, "savings_unavailable");
    if (claim.data.ok === false) return claim.data.error === "breaking" ? d.json({ status: "processing" }, 202) : refuse(String(claim.data.error));
    let tx: any;
    try {
      tx = await d.record({ kind: akawo ? "akawo_keep" : "savings_break", provider: "safehaven", customer_id: id, currency: "ngn", amount: "0", fee: cost.fee, markup: cost.markup, idempotency_key: `svb-${goal}-${crypto.randomUUID().slice(0, 8)}`, status: "pending", details: { goal_id: goal, saved } });
      // Without the row noted on the goal an unclear answer could not be looked up later, so the fee is not asked for.
      const marked = await sb.rpc("rails_savings_break_mark", { p_goal: goal, p_tx: tx.id });
      if (marked.error) { await (await import("./usd-cards.server")).closeTx(sb, tx, "failed", { reason: "not_sent" }); throw new Error("mark_failed"); }
    } catch {
      await sb.rpc("rails_savings_break_close", { p_partner: p.id, p_goal: goal, p_taken: false, p_tx: null });
      return d.err(503, "savings_unavailable");
    }
    let outcome: "confirmed" | "failed" | "uncertain";
    try { outcome = await d.transfer(customer.safehaven_account_number, master, cost.fee, breakRef(tx.id), akawo ? "Akawo card closed" : "Savings opened early"); } catch { outcome = "uncertain"; }
    const closed = await finishBreak(sb, p, { id: goal, customer_id: id }, tx, outcome).catch(() => null);
    if (outcome === "uncertain" || !closed) return d.json({ status: "processing" }, 202);
    return closed.ok ? d.json({ ok: true, status: "opened", fee, amount: get }, 201) : refuse("fee_not_taken");
  }
  if (m !== "POST") return d.err(404, "not_found");

  // The saver's own switch: follow the plan for me. Nothing is set aside here; the daily look does that.
  if (seg[4] === "auto") {
    const b = await sent(z.object({ on: z.boolean() }).strict());
    if (!b) return d.err(422, "invalid");
    const r = await sb.rpc("rails_savings_set_auto", { p_partner: p.id, p_customer: id, p_goal: goal, p_on: b.on });
    if (r.error || !r.data) return d.err(503, "savings_unavailable");
    return r.data.ok === false ? refuse(String(r.data.error)) : d.json({ ok: true, auto: r.data.auto === true });
  }
  if (seg[4] === "release") {
    const r = await sb.rpc("rails_savings_release", { p_partner: p.id, p_customer: id, p_goal: goal, p_today: today });
    if (r.error || !r.data) return d.err(503, "savings_unavailable");
    if (r.data.ok === false && r.data.error === "keep_first") return closeCard(req, seg, goal, p, d);
    // A card whose kept day is still being confirmed is being paid out: nothing more to do, and nothing to send again.
    if (r.data.ok === false && r.data.error === "breaking" && r.data.release_on === undefined) {
      const { data: g } = await sb.from("rails_savings_goals").select("kind, release_on").eq("id", goal).eq("partner_id", p.id).maybeSingle();
      if (g?.kind === "akawo" && g.release_on <= today) return d.json({ status: "processing" }, 202);
    }
    if (r.data.ok === false) return refuse(String(r.data.error), r.data.release_on ? { release_on: r.data.release_on } : {});
    await wakeAfterSavings(sb, id);
    return d.json({ ok: true, amount: naira(r.data.amount), locked: naira(r.data.locked) });
  }
  if (seg[4] !== "add") return d.err(404, "not_found");
  const b = await sent(SavingsAddInput.extend({ idempotency_key: z.string().min(8).max(100) }));
  if (!b) return d.err(422, "invalid");
  const balance = await freeBalance(customer);
  if (balance === null) return refuse("balance_unavailable");
  // The card that spends straight from this account is paused first, and only a confirmed pause lets money be set aside.
  const add = () => sb.rpc("rails_savings_add", { p_partner: p.id, p_customer: id, p_goal: goal, p_amount: b.amount, p_balance: balance.toFixed(2), p_key: b.idempotency_key, p_today: today });
  let paused = await pauseForSavings(sb, id);
  let r = paused ? await add() : null;
  if (r?.data?.ok === false && r.data.error === "card_active") { paused = await pauseForSavings(sb, id); r = paused ? await add() : null; }
  if (!paused || !r || r.error || !r.data || r.data.ok === false) {
    // Nothing was set aside: a card paused just now for it is switched back on.
    await wakeAfterSavings(sb, id);
    if (!paused) return refuse("card_pause_failed");
    if (!r || r.error || !r.data) return d.err(503, "savings_unavailable");
    return refuse(String(r.data.error), r.data.free ? { free: r.data.free } : {});
  }
  await confirmPaused(sb, id);
  return d.json({ ok: true, saved: naira(r.data.saved), locked: naira(r.data.locked), ...(r.data.replayed ? { replayed: true } : {}) }, r.data.replayed ? 200 : 201);
}

/** Closes an Akawo card through the same door as opening a goal for a fee: the kept day is taken once, then the rest opens. */
function closeCard(req: Request, seg: string[], goal: string, p: Partner, d: SavingsDeps): Promise<Response> {
  return handleSavings(new Request(req.url, { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), "POST", [seg[0] ?? "customers", seg[1] ?? "", "savings", goal, "break"], p, d);
}

/** The business's own view of its customers' goals: `GET /savings/goals`, a page at a time. Read only. */
export async function handleSavingsDesk(req: Request, m: string, seg: string[], p: { id: string }, d: Pick<SavingsDeps, "json" | "err" | "db">): Promise<Response> {
  if (m !== "GET" || seg.length !== 2) return d.err(404, "not_found");
  const sb = await d.db();
  const q = new URL(req.url).searchParams, limit = pageLimit(q.get("limit")), offset = Math.max(0, Math.min(1_000_000, Math.trunc(Number(q.get("offset")) || 0)));
  const { data, error } = await sb.rpc("rails_savings_partner_goals", { p_partner: p.id, p_today: lagosToday(Date.now()), p_offset: offset, p_limit: limit });
  if (error || !data || !Array.isArray(data.goals)) return d.err(503, "savings_unavailable");
  return d.json({ ...data, limit, offset });
}

/** The watchdog's tick: goals whose day has come open by themselves, and the cards paused for them come back. */
export async function sweepSavings(sb: any): Promise<{ opened: number }> {
  await settleBreaks(sb).catch(() => undefined);
  // Goals whose saver asked for the plan to be followed: what is due is set aside through the business's own route,
  // which reads the balance, pauses an account card first and refuses what does not fit. One try per goal per day.
  try {
    const today = lagosToday(Date.now());
    const { data: plans } = await sb.rpc("rails_savings_auto_due", { p_today: today, p_limit: 20 });
    if (Array.isArray(plans) && plans.length) {
      const { handleRailsAsPartner } = await import("./router.server");
      for (const g of plans) {
        const amount = Math.trunc(Number(g.due));
        if (!(amount >= 100)) continue;
        try {
          await handleRailsAsPartner(String(g.partner_id), new Request("https://quarter.internal/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: String(Math.min(amount, 5_000_000)), idempotency_key: `auto-${g.id}-${today}` }) }), `/customers/${g.customer_id}/savings/${g.id}/add`);
        } catch { /* tried again tomorrow */ }
      }
    }
  } catch { /* next tick */ }
  // Akawo cards whose day has come: the kept day is asked for through the business's own route, once per look.
  try {
    const { data: cards } = await sb.rpc("rails_akawo_due", { p_today: lagosToday(Date.now()), p_limit: 20 });
    if (Array.isArray(cards) && cards.length) {
      const { handleRailsAsPartner } = await import("./router.server");
      for (const c of cards) {
        try { await handleRailsAsPartner(String(c.partner_id), new Request("https://quarter.internal/", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), `/customers/${c.customer_id}/savings/${c.id}/break`); } catch { /* next tick */ }
      }
    }
  } catch { /* next tick */ }
  const { data, error } = await sb.rpc("rails_savings_release_due", { p_today: lagosToday(Date.now()), p_limit: 50 });
  if (error || !Array.isArray(data)) return { opened: 0 };
  for (const row of data) { try { await wakeAfterSavings(sb, String(row.customer_id)); } catch { /* tried again when the customer opens their savings */ } }
  // Cards still paused for a customer with nothing set aside (a card maker that would not answer last time).
  const { data: waiting } = await sb.from("rails_cards").select("customer_id").eq("frozen_reason", "savings").eq("status", "inactive").limit(20);
  for (const id of new Set((waiting ?? []).map((w: any) => String(w.customer_id)))) { try { await wakeAfterSavings(sb, id as string); } catch { /* next tick */ } }
  return { opened: data.length };
}
