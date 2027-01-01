/**
 * Quarter Rewards — the routes and background work. Rules and shapes are in `src/lib/quarter-rewards.ts`; what a
 * payment earns, the pool's balance and every move of a reward are decided in the database (migration 0109):
 *
 *  - The pool is `rails_reward_pool`: settled fundings (after Quarter's fee) less every reward that still stands.
 *    It is filled from the business's own earnings (`rails_reward_fund_from_earnings`, under the cash-out lock) or
 *    by bank transfer into a fixed-amount temporary account that settles into the platform account and counts
 *    only through `rails_reward_confirm_funding`, from the bank's own record, once.
 *  - Rewards are given by the ledger trigger (`rails_reward_on_tx` → `rails_reward_award`) when a payment is
 *    successful, never from here, and never when the pool cannot cover them.
 *  - A customer moves what is available into their own balance through `rails_reward_redeem` (set aside first).
 *    A wallet is credited in that step; a bank account is paid afterwards under the move's own reference, an
 *    unclear answer is only looked up, and a refusal waits and is tried again: a move is never shown as failed
 *    unless it could not be sent many times, when the rewards go back to the customer.
 *  - Rewards are on exactly when cashback or invites are (`rewardsOn`): the two switches under Services and the
 *    rules screen both save through here, so the database's `enabled` never disagrees with them.
 *  - Promo codes, the share of earnings sent in by itself and cashback on a card that spends from a bank account
 *    are each one database step under the pool's lock (migration 0112); alerts for a business's own server are
 *    kept by the database in `rails_reward_events` and sent from here through the `rewardEvent` allow-list.
 */
import type { z } from "zod";
import {
  FUND_MAX_NGN, FUND_MAX_PER_HOUR, FUND_MINUTES, FUND_MIN_NGN, FundInput, MAX_OPEN_PROMOS, ProgramInput, PromoInput, SwitchInput, cleanProgram, depositSplit, fundingReusable, inviteCode, poolIsLow,
  publicEntry, publicFunding, publicProgram, publicPromo, GROUP_OF, rewardEvent, rewardsOn, starterCashback, streakProgress, type DepositRule, type PublicEntry,
} from "@/lib/quarter-rewards";
import { verifiedPayment } from "./collections.server";
import { sentState } from "./connect";
import { ruleFor, toUnits, type FeeSchedule } from "./economics";
import { hmacHex, safeEqual, safeHaven, safeHavenBaseUrl } from "./providers.server";

type Outcome = "confirmed" | "failed" | "uncertain";
type Partner = { id: string; status: string; fee_schedule: FeeSchedule; platform_schedule?: FeeSchedule };
export type RewardDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: z.ZodType<T>) => Promise<T | Response>;
  db: () => Promise<any>;
  customerOf: (p: any, id: string) => Promise<any | null>;
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<Outcome>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOT_NOW = "Deposits can't be taken right now. Try again in a little while.";
const reply = (data: unknown, status: number) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const money = (v: unknown): string => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "0.00");
const naira = (kobo: number): string => (kobo / 100).toFixed(2);
/** How many times a refused move to a bank account is tried before the rewards go back to the customer. */
const MAX_SEND_ATTEMPTS = 12;
const moveRef = (row: { id: string; details?: any }) => { const n = Math.floor(Number(row.details?.attempt)) || 0; return n > 0 ? `reward-${row.id}-${n}` : `reward-${row.id}`; };

/** Quarter's fee on a bank-transfer deposit: always the platform's own rule, whatever a business's schedule says. */
export function depositRule(p: Pick<Partner, "platform_schedule">): DepositRule {
  const r = ruleFor("reward_deposit", p.platform_schedule ?? null);
  return { ...(r.flat !== undefined ? { flat: r.flat } : {}), ...(r.percent !== undefined ? { percent: r.percent } : {}), ...(r.min !== undefined ? { min: r.min } : {}), ...(r.cap !== undefined ? { cap: r.cap } : {}) };
}

async function programOf(sb: any, partnerId: string) {
  const { data, error } = await sb.from("rails_reward_programs").select("*").eq("partner_id", partnerId).maybeSingle();
  return error ? null : { row: data ?? null, program: cleanProgram(data) };
}

/** Everything the business's Rewards screen shows. */
async function overview(sb: any, p: Partner, d: RewardDeps): Promise<Response> {
  const now = Date.now();
  const [prog, stats, fundings, promos] = await Promise.all([
    programOf(sb, p.id),
    sb.rpc("rails_reward_stats", { p_partner: p.id }),
    sb.from("rails_reward_fundings").select("*").eq("partner_id", p.id).in("status", ["settled", "pending", "review"]).order("created_at", { ascending: false }).limit(12),
    promoList(sb, p.id, now),
  ]);
  if (!prog || stats.error || fundings.error || !promos) return d.err(503, "rewards_unavailable");
  const s = stats.data ?? {}, rows: any[] = fundings.data ?? [];
  const open = rows.find((r) => r.source === "transfer" && r.status === "pending" && !r.dismissed_at && publicFunding(r, now).state === "waiting") ?? null;
  return d.json({
    program: prog.program, saved: Boolean(prog.row), live: p.status === "active",
    pool: { balance: money(s.balance), funded: money(s.funded), given: money(s.given) },
    stats: {
      cashback: money(s.cashback), referral: money(s.referral), promo: money(s.promo), moved: money(s.moved), fee_paid: money(s.fee_paid), from_earnings: money(s.from_earnings),
      customers: Number(s.customers ?? 0), invited: Number(s.invited ?? 0), joined: Number(s.joined ?? 0),
    },
    low: poolIsLow(Number(s.balance ?? 0), Number(prog.program.low_alert), prog.program.enabled),
    deposit_fee: depositRule(p), limits: { min: FUND_MIN_NGN, max: FUND_MAX_NGN },
    fundings: rows.filter((r) => r.status === "settled" || r.status === "review").map((r) => publicFunding(r, now)),
    open: open ? publicFunding(open, now) : null,
    promos,
  });
}

/** A business's promo codes, newest first, each with how many customers used it. */
async function promoList(sb: any, partnerId: string, now: number) {
  const { data, error } = await sb.from("rails_reward_promos").select("*").eq("partner_id", partnerId).order("created_at", { ascending: false }).limit(50);
  if (error) return null;
  const rows: any[] = data ?? [];
  const counts = await Promise.all(rows.map((r) => sb.from("rails_reward_entries").select("id", { count: "exact", head: true }).eq("promo_id", r.id).neq("status", "reversed")));
  return rows.map((r, i) => publicPromo(r, counts[i]?.count ?? 0, now));
}
/** Whether a customer of this business has a code they could enter right now. */
async function hasOpenPromo(sb: any, partnerId: string): Promise<boolean> {
  const { data } = await sb.from("rails_reward_promos").select("id").eq("partner_id", partnerId).eq("active", true).or(`ends_at.is.null,ends_at.gt.${new Date().toISOString()}`).limit(1);
  return (data ?? []).length > 0;
}

/** Saves the programme. Rewards are on exactly when one of the two switches is; a changed share of earnings starts counting from now. */
async function writeProgram(sb: any, partnerId: string, was: { row: any } | null, next: { cashback: unknown; referral: unknown; min_redeem?: string; low_alert?: string; auto_fund_pct?: number }) {
  const cb = next.cashback as { on: boolean }, rf = next.referral as { on: boolean };
  const pct = next.auto_fund_pct, changed = pct !== undefined && Number(was?.row?.auto_fund_pct ?? 0) !== pct;
  return sb.from("rails_reward_programs").upsert({
    partner_id: partnerId, enabled: rewardsOn(cb, rf), cashback: next.cashback, referral: next.referral,
    ...(next.min_redeem !== undefined ? { min_redeem: next.min_redeem } : {}), ...(next.low_alert !== undefined ? { low_alert: next.low_alert } : {}),
    ...(changed ? { auto_fund_pct: pct, auto_fund_from: pct > 0 ? new Date().toISOString() : null } : {}),
    updated_at: new Date().toISOString(),
  }, { onConflict: "partner_id" }).select("*").single();
}

/**
 * Rewards switched on by a live business that did not launch with them are added by invoice first. Rewards that
 * are already on, a business still testing and one that went live before services were priced are never stopped.
 */
async function unpaid(sb: any, partnerId: string, was: { program: { cashback: { on: boolean }; referral: { on: boolean } } }, cashback: unknown, referral: unknown, d: RewardDeps): Promise<Response | null> {
  if (rewardsOn(was.program.cashback, was.program.referral) || !rewardsOn(cashback as { on: boolean }, referral as { on: boolean })) return null;
  const { serviceLocked, LOCKED_WORDS } = await import("./launch-price.server");
  const locked = await serviceLocked(sb, partnerId, ["rewards"]);
  if (locked === null) return d.err(503, "rewards_unavailable");
  return locked.length ? d.err(402, "upgrade_needed", LOCKED_WORDS(locked)) : null;
}

/** One of the two switches under Services. Everything else in the programme stays as it was. */
async function saveSwitches(req: Request, sb: any, p: Partner, d: RewardDeps): Promise<Response> {
  const b = await d.body(req, SwitchInput);
  if (b instanceof Response) return b;
  const was = await programOf(sb, p.id);
  if (!was) return d.err(503, "rewards_unavailable");
  const cashback = b.cashback === undefined ? was.program.cashback : b.cashback ? starterCashback({ ...was.program.cashback, on: true }) : { ...was.program.cashback, on: false };
  const referral = b.referral === undefined ? was.program.referral : { ...was.program.referral, on: b.referral };
  const stop = await unpaid(sb, p.id, was, cashback, referral, d);
  if (stop) return stop;
  const { data, error } = await writeProgram(sb, p.id, was, { cashback, referral });
  if (error || !data) return d.err(503, "rewards_unavailable");
  return d.json({ program: cleanProgram(data), saved: true });
}

async function createPromo(req: Request, sb: any, p: Partner, d: RewardDeps): Promise<Response> {
  const b = await d.body(req, PromoInput);
  if (b instanceof Response) return b;
  if (b.ends_at && Date.parse(b.ends_at) <= Date.now()) return d.err(422, "invalid_dates", "The end date has already passed.");
  const { count, error: countError } = await sb.from("rails_reward_promos").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("active", true);
  if (countError) return d.err(503, "rewards_unavailable");
  if ((count ?? 0) >= MAX_OPEN_PROMOS) return d.err(422, "too_many_codes", `You can keep ${MAX_OPEN_PROMOS} codes switched on. Switch one off first.`);
  const { data, error } = await sb.from("rails_reward_promos").insert({ partner_id: p.id, code: b.code, amount: b.amount, max_uses: b.max_uses, ends_at: b.ends_at ?? null }).select("*").single();
  if (error?.code === "23505") return d.err(409, "code_taken", "You already have a code with that name.");
  if (error || !data) return d.err(503, "rewards_unavailable");
  return d.json({ promo: publicPromo(data, 0, Date.now()) }, 201);
}

async function saveProgram(req: Request, sb: any, p: Partner, d: RewardDeps): Promise<Response> {
  const b = await d.body(req, ProgramInput);
  if (b instanceof Response) return b;
  const cb = b.cashback;
  if (cb.starts_at && cb.ends_at && Date.parse(cb.ends_at) <= Date.parse(cb.starts_at)) return d.err(422, "invalid_dates", "The end date is before the start date.");
  const was = await programOf(sb, p.id);
  if (!was) return d.err(503, "rewards_unavailable");
  const stop = await unpaid(sb, p.id, was, b.cashback, b.referral, d);
  if (stop) return stop;
  const { data, error } = await writeProgram(sb, p.id, was, {
    cashback: b.cashback, referral: b.referral, min_redeem: b.min_redeem,
    ...(b.low_alert !== undefined ? { low_alert: b.low_alert } : {}), ...(b.auto_fund_pct !== undefined ? { auto_fund_pct: b.auto_fund_pct } : {}),
  });
  if (error || !data) return d.err(503, "rewards_unavailable");
  return d.json({ program: cleanProgram(data), saved: true });
}

/** Opens (or gives back) the temporary account a bank-transfer deposit is paid into. */
async function startTransfer(sb: any, p: Partner, amount: string, key: string) {
  const fail = (status: number, code: string, message: string) => ({ ok: false as const, status, code, message });
  const whole = Math.round(Number(amount)), now = Date.now();
  if (whole < FUND_MIN_NGN || whole > FUND_MAX_NGN) return fail(422, "invalid_amount", `Send between ₦${FUND_MIN_NGN.toLocaleString("en-NG")} and ₦${FUND_MAX_NGN.toLocaleString("en-NG")}.`);
  const settlement = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "", secret = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  if (!/^\d{10}$/.test(settlement) || secret.length < 16) return fail(503, "not_configured", NOT_NOW);
  const split = depositSplit(whole * 100, depositRule(p));
  if (split.net <= 0) return fail(422, "invalid_amount", "That amount is too small.");

  const { data: recent, error: readError } = await sb.from("rails_reward_fundings").select("*").eq("partner_id", p.id).eq("source", "transfer")
    .gte("created_at", new Date(now - 3_600_000).toISOString()).order("created_at", { ascending: false }).limit(20);
  if (readError) return fail(503, "unavailable", NOT_NOW);
  const rows: any[] = recent ?? [];
  const same = rows.find((r) => r.idempotency_key === key) ?? rows.find((r) => fundingReusable(r, String(whole), now));
  if (same) {
    if (same.dismissed_at) await sb.from("rails_reward_fundings").update({ dismissed_at: null, updated_at: new Date().toISOString() }).eq("id", same.id);
    return { ok: true as const, funding: publicFunding(same, now) };
  }
  if (rows.length >= FUND_MAX_PER_HOUR) return fail(429, "too_many", "You have opened several payment accounts in the last hour. Use one of them, or try again later.");

  // Reserved before the bank is asked, so a repeat of the same press can never open a second account.
  const { data: row, error: reserved } = await sb.from("rails_reward_fundings")
    .insert({ partner_id: p.id, source: "transfer", amount: naira(whole * 100), fee: naira(split.fee), net: naira(split.net), idempotency_key: key }).select("*").single();
  if (reserved || !row) {
    if (reserved?.code !== "23505") return fail(503, "unavailable", NOT_NOW);
    const { data: old } = await sb.from("rails_reward_fundings").select("*").eq("partner_id", p.id).eq("idempotency_key", key).maybeSingle();
    return old ? { ok: true as const, funding: publicFunding(old, now) } : fail(503, "unavailable", NOT_NOW);
  }
  const token = await hmacHex(secret, `reward-funding:${row.id}`);
  let result;
  try {
    result = await safeHaven("POST", "/virtual-accounts", {
      validFor: FUND_MINUTES * 60, amountControl: "Fixed", amount: whole,
      // Fixed, server-made address and settlement account: nothing here comes from the page.
      callbackUrl: `https://api.custardai.dev/api/public/rails/webhooks/reward-fundings?id=${row.id}&token=${encodeURIComponent(token)}`,
      externalReference: row.id,
      settlementAccount: { bankCode: safeHavenBaseUrl().includes("sandbox") ? "999240" : "090286", accountNumber: settlement },
    });
  } catch {
    await sb.from("rails_reward_fundings").update({ status: "unknown", updated_at: new Date().toISOString() }).eq("id", row.id);
    return fail(502, "bank_unreachable", "The bank did not answer. Nothing was charged; try again.");
  }
  const v = result.data?.data;
  const valid = result.ok && (!result.data?.statusCode || result.data.statusCode === 200) && typeof v?._id === "string"
    && /^\d{10}$/.test(v?.accountNumber ?? "") && Number.isFinite(Date.parse(v?.expiryDate));
  if (!valid) {
    await sb.from("rails_reward_fundings").update({ status: result.ok || result.status >= 500 || result.status === 408 ? "unknown" : "failed", updated_at: new Date().toISOString() }).eq("id", row.id);
    return fail(502, "bank_refused", "The bank could not open a payment account. Nothing was charged; try again.");
  }
  const { data: saved, error: saveError } = await sb.from("rails_reward_fundings")
    .update({ status: "pending", provider_account_id: v._id, account_number: v.accountNumber, account_name: String(v.accountName ?? ""), expires_at: v.expiryDate, updated_at: new Date().toISOString() })
    .eq("id", row.id).select("*").single();
  // The account exists but could not be saved: it is never shown, so nobody can pay into it.
  if (saveError || !saved) return fail(503, "unavailable", NOT_NOW);
  return { ok: true as const, funding: publicFunding(saved, Date.now()) };
}

/** Asks the bank whether a deposit was paid and, when it was, adds it to the pool (once, in the database). */
export async function reconcileFunding(sb: any, row: any): Promise<{ outcome: "settled" | "waiting" | "unavailable"; row: any }> {
  if (!row?.provider_account_id || row.status !== "pending") return { outcome: row?.status === "settled" || row?.status === "review" ? "settled" : "waiting", row };
  let result;
  try { result = await safeHaven("GET", `/virtual-accounts/${encodeURIComponent(row.provider_account_id)}/transaction`); } catch { return { outcome: "unavailable", row }; }
  if (!result.ok) return { outcome: result.status === 404 ? "waiting" : "unavailable", row };
  const payment = verifiedPayment(row, result.data?.data);
  if (!payment) return { outcome: "waiting", row };
  const { data: settled, error } = await sb.rpc("rails_reward_confirm_funding", { p_funding: row.id, p_session: payment.session, p_amount: payment.amount, p_paid_at: payment.paidAt });
  if (error || !settled) { console.error("reward deposit not confirmed", error?.code ?? "unknown"); return { outcome: "unavailable", row }; }
  return { outcome: "settled", row: settled };
}

async function fund(req: Request, sb: any, p: Partner, d: RewardDeps): Promise<Response> {
  const b = await d.body(req, FundInput);
  if (b instanceof Response) return b;
  if (b.source === "earnings") {
    const { data: res, error } = await sb.rpc("rails_reward_fund_from_earnings", { p_partner: p.id, p_amount: Number(b.amount).toFixed(2), p_key: b.idempotency_key });
    if (error || !res) return d.err(503, "rewards_unavailable");
    if (res.error === "insufficient_earnings") return d.json({ error: "insufficient_earnings", available: money(res.available), message: "That is more than your earnings hold right now." }, 422);
    if (res.error === "not_live") return d.err(403, "approval_required", "This opens once Quarter approves your business.");
    if (res.error) return d.err(422, String(res.error));
    return d.json({ funding: publicFunding(res.funding, Date.now()), replayed: res.replayed === true }, res.replayed ? 200 : 201);
  }
  const made = await startTransfer(sb, p, b.amount, b.idempotency_key);
  return made.ok ? d.json({ funding: made.funding }, 201) : d.json({ error: made.code, message: made.message }, made.status);
}

async function fundingOf(sb: any, partnerId: string, id: string) {
  if (!UUID.test(id)) return null;
  const { data } = await sb.from("rails_reward_fundings").select("*").eq("partner_id", partnerId).eq("id", id).maybeSingle();
  return data ?? null;
}

/** Recent rewards across the business's customers, a page at a time. */
async function activity(req: Request, sb: any, p: Partner, d: RewardDeps): Promise<Response> {
  const u = new URL(req.url), now = Date.now();
  const limit = Math.min(100, Math.max(1, Math.floor(Number(u.searchParams.get("limit") ?? 20)) || 20));
  const offset = Math.max(0, Math.floor(Number(u.searchParams.get("offset") ?? 0)) || 0);
  const { data, count, error } = await sb.from("rails_reward_entries")
    .select("id, kind, amount, status, available_at, created_at, details, customer_id, customer:rails_customers(first_name, last_name), redemption:rails_reward_redemptions(status)", { count: "exact" })
    .eq("partner_id", p.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + limit - 1);
  if (error) return d.err(503, "rewards_unavailable");
  return d.json({
    data: (data ?? []).map((e: any) => ({ ...publicEntry(e, now, e.redemption?.status === "pending"), customer_id: e.customer_id, customer: `${e.customer?.first_name ?? ""} ${e.customer?.last_name ?? ""}`.trim() || "Customer" })),
    total: count ?? null, limit, offset,
  });
}

/** One customer's rewards: what is on, what they hold, their latest rewards and their invites. */
export async function customerRewards(sb: any, partnerId: string, c: any) {
  const now = Date.now();
  const [prog, bal, entries, open, promo] = await Promise.all([
    programOf(sb, partnerId),
    sb.rpc("rails_reward_balance", { p_customer: c.id }),
    sb.from("rails_reward_entries").select("id, kind, amount, status, available_at, created_at, details, redemption:rails_reward_redemptions(status)").eq("customer_id", c.id).eq("partner_id", partnerId)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(30),
    sb.from("rails_reward_redemptions").select("id, amount, status, created_at").eq("customer_id", c.id).eq("status", "pending").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    c.pooled ? Promise.resolve(false) : hasOpenPromo(sb, partnerId),
  ]);
  if (!prog || bal.error || entries.error) return null;
  const b = (Array.isArray(bal.data) ? bal.data[0] : bal.data) ?? {};
  const program = publicProgram(prog.program, { promo });
  // How far into a streak the customer is: their own payments on the last days, after their last bonus.
  let streak: { done: number; of: number; paid_today: boolean; bonus: string } | null = null;
  if (program.streak) {
    const since = new Date(now - (program.streak.days + 1) * 86_400_000).toISOString();
    const [paid, last] = await Promise.all([
      sb.from("rails_transactions").select("created_at").eq("partner_id", partnerId).eq("customer_id", c.id).eq("status", "successful").eq("currency", "ngn").in("kind", Object.keys(GROUP_OF)).gte("created_at", since).order("created_at", { ascending: false }).limit(300),
      sb.from("rails_reward_entries").select("created_at").eq("customer_id", c.id).eq("kind", "streak").neq("status", "reversed").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!paid.error) streak = { ...streakProgress(((paid.data ?? []) as any[]).map((r) => String(r.created_at)), program.streak.days, last.data?.created_at ?? null, now), bonus: program.streak.bonus };
  }
  let invite: { code: string; invited: number; joined: number; friends: { name: string; joined: boolean }[] } | null = null;
  if (program.referral && !c.pooled) {
    const [{ data: code }, { data: friends, count }] = await Promise.all([
      sb.rpc("rails_referral_code", { p_partner: partnerId, p_customer: c.id }),
      sb.from("rails_referrals").select("status, friend:rails_customers!rails_referrals_friend_id_fkey(first_name)", { count: "exact" }).eq("referrer_id", c.id).order("created_at", { ascending: false }).limit(20),
    ]);
    const list: any[] = friends ?? [];
    if (typeof code === "string") invite = {
      code, invited: count ?? list.length, joined: list.filter((f) => f.status === "rewarded").length,
      friends: list.map((f) => ({ name: String(f.friend?.first_name ?? "A friend").slice(0, 40), joined: f.status === "rewarded" })),
    };
  }
  const available = money(b.available);
  return {
    program,
    balance: { available, waiting: money(b.waiting), moving: money(b.moving), earned: money(b.earned), moved: money(b.moved) },
    can_move: !open.data && Number(available) > 0 && Number(available) >= Number(program.min_redeem),
    moving: open.data ? { amount: money(open.data.amount), since: String(open.data.created_at) } : null,
    entries: ((entries.data ?? []) as any[]).map((e): PublicEntry => publicEntry(e, now, e.redemption?.status === "pending")),
    invite, streak,
  };
}

/** A customer enters a promo code. Every rule is the database's; the answer says only what the customer can act on. */
async function claimPromo(req: Request, sb: any, p: Partner, c: any, d: RewardDeps): Promise<Response> {
  let raw: any;
  try { raw = await req.json(); } catch { return d.err(400, "invalid_json"); }
  const code = typeof raw?.code === "string" ? raw.code.trim().toUpperCase().slice(0, 40) : "";
  if (!code) return d.err(422, "invalid_code");
  const { data, error } = await sb.rpc("rails_reward_promo_claim", { p_partner: p.id, p_customer: c.id, p_code: code });
  if (error || !data) return d.err(503, "rewards_unavailable");
  if (data.ok) return d.json({ ok: true, amount: money(data.amount) }, 201);
  const why = String(data.error ?? "unknown_code");
  return d.json({ ok: false, error: why }, why === "too_many" ? 429 : why === "customer_held" ? 403 : 422);
}

/**
 * Cashback for a card payment made straight from the customer's bank account, which is not a ledger row: given
 * once per payment by the database, taken back by a matching refund. A courtesy: it never fails the card alert.
 */
export async function cardReward(sb: any, card: { id: string; partner_id: string; customer_id: string; funding?: string | null }, event: any, eventId: string): Promise<void> {
  try {
    if (card.funding === "float") return; // a float card's payment is a ledger row and earns through the ledger
    const t = event?.data, type = String(event?.type ?? "");
    const amount = Number(t?.purchase_amount);
    if (!t || t.currency !== "ngn" || !Number.isFinite(amount) || amount <= 0) return;
    if (type === "card.transaction.successful" && t.direction === "debit") {
      await sb.rpc("rails_reward_card_cashback", { p_partner: card.partner_id, p_customer: card.customer_id, p_card: card.id, p_ref: String(t.id ?? eventId).slice(0, 100), p_amount: amount.toFixed(2) });
    } else if (type === "card.transaction.refunded") {
      await sb.rpc("rails_reward_card_refund", { p_partner: card.partner_id, p_customer: card.customer_id, p_card: card.id, p_amount: amount.toFixed(2) });
    }
  } catch { /* a reward never decides the answer to the card maker */ }
}

/** Sends kept reward alerts to each business's own server, signed like every other alert, backing off when it is down. */
export async function drainRewardEvents(sb: any, limit = 20): Promise<number> {
  const now = new Date().toISOString();
  const { data: rows, error } = await sb.from("rails_reward_events").select("*").is("delivered_at", null).lte("next_attempt_at", now).order("next_attempt_at").limit(limit);
  if (error) throw new Error("reward_events_unavailable");
  let sent = 0;
  for (const r of rows ?? []) {
    const { data: claim } = await sb.from("rails_reward_events").update({ next_attempt_at: new Date(Date.now() + 60_000).toISOString() }).eq("id", r.id).eq("next_attempt_at", r.next_attempt_at).is("delivered_at", null).select("id").maybeSingle();
    if (!claim) continue;
    const event = rewardEvent(r.payload);
    const { data: partner } = await sb.from("rails_partners").select("webhook_url, webhook_secret").eq("id", r.partner_id).maybeSingle();
    // Nothing to send, or nowhere to send it any more: the alert is closed rather than retried for ever.
    if (!event || !partner?.webhook_url || !partner.webhook_secret) { await sb.from("rails_reward_events").update({ delivered_at: now, attempts: r.attempts + 1 }).eq("id", r.id); continue; }
    const body = JSON.stringify({ id: r.id, ...event }), t = String(Math.floor(Date.now() / 1000));
    let delivered = false;
    try { delivered = (await fetch(partner.webhook_url, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(3000), headers: { "Content-Type": "application/json", "X-Rails-Delivery": r.id, "X-Rails-Signature": `t=${t},s=${await hmacHex(partner.webhook_secret, `${t}.${body}`)}` }, body })).ok; } catch { /* kept */ }
    await sb.from("rails_reward_events").update({ attempts: r.attempts + 1, next_attempt_at: new Date(Date.now() + Math.min(86_400_000, 60_000 * 2 ** Math.min(r.attempts, 10))).toISOString(), ...(delivered ? { delivered_at: now } : {}) }).eq("id", r.id);
    if (delivered) sent += 1;
  }
  return sent;
}

async function closeMove(sb: any, id: string, status: "successful" | "failed", details: Record<string, unknown> = {}) {
  const { data } = await sb.rpc("rails_reward_close_redemption", { p_id: id, p_status: status, p_details: details });
  return data ?? null;
}
/** A refused send certainly did not happen: the move waits and is tried again later under a new reference. */
async function requeue(sb: any, row: any, why: string) {
  const attempt = (Math.floor(Number(row.details?.attempt)) || 0) + 1;
  if (attempt >= MAX_SEND_ATTEMPTS) return (await closeMove(sb, row.id, "failed", { reason: why })) ?? row;
  const { data } = await sb.from("rails_reward_redemptions").update({ send: "queued", details: { ...(row.details ?? {}), attempt, waiting_on: why }, updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("status", "pending").eq("send", "claimed").select("*").maybeSingle();
  return data ?? row;
}
/** Sends one queued move to the customer's own bank account. Claimed first, so two passes can never both send it. */
async function sendMove(sb: any, row: any, transfer: RewardDeps["transfer"]): Promise<any> {
  if (row.status !== "pending" || row.send !== "queued" || row.destination !== "account") return row;
  const master = process.env["SAFEHAVEN_REVENUE_ACCOUNT"] ?? "";
  if (!/^\d{10}$/.test(master)) return row;
  const { data: c } = await sb.from("rails_customers").select("safehaven_account_number, held_at").eq("id", row.customer_id).maybeSingle();
  if (!c?.safehaven_account_number || c.held_at) return row;
  const { data: mine } = await sb.from("rails_reward_redemptions").update({ send: "claimed", updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("status", "pending").eq("send", "queued").select("*").maybeSingle();
  if (!mine) return row;
  let outcome: Outcome;
  try { outcome = await transfer(master, c.safehaven_account_number, toUnits(String(mine.amount)), moveRef(mine), "Rewards"); } catch { outcome = "uncertain"; }
  if (outcome === "confirmed") return (await closeMove(sb, mine.id, "successful", { reference: moveRef(mine) })) ?? mine;
  if (outcome === "failed") return requeue(sb, mine, "bank");
  return mine;
}
/** Looks up a move whose answer was unclear, under its own reference. Nothing is sent from here. */
async function lookUpMove(sb: any, row: any): Promise<any> {
  if (row.status !== "pending" || row.send !== "claimed") return row;
  let r;
  try { r = await safeHaven("POST", "/transfers/status", { paymentReference: moveRef(row) }); } catch { r = null; }
  await sb.from("rails_reward_redemptions").update({ checked_at: new Date().toISOString() }).eq("id", row.id);
  // "Not found" is not proof that a cut-off payment did not happen: it keeps waiting.
  if (!r?.ok || Number(r.data?.statusCode ?? 200) !== 200 || !r.data?.data) return row;
  const state = sentState(r.data.data);
  if (state === "unclear") return row;
  return state === "done" ? (await closeMove(sb, row.id, "successful", { reference: moveRef(row) })) ?? row : requeue(sb, row, "bank");
}

const publicMove = (r: any) => ({ id: String(r.id), amount: money(r.amount), status: r.status === "successful" ? "successful" : r.status === "failed" ? "failed" : "pending", destination: r.destination === "wallet" ? "wallet" : "account", created_at: r.created_at ?? null });

async function redeem(req: Request, sb: any, p: Partner, c: any, d: RewardDeps): Promise<Response> {
  let raw: any;
  try { raw = await req.json(); } catch { return d.err(400, "invalid_json"); }
  const key = typeof raw?.idempotency_key === "string" && /^[A-Za-z0-9_:-]{8,100}$/.test(raw.idempotency_key) ? raw.idempotency_key : null;
  if (!key) return d.err(422, "invalid_request");
  const { data: res, error } = await sb.rpc("rails_reward_redeem", { p_partner: p.id, p_customer: c.id, p_key: key });
  if (error || !res) return d.err(503, "rewards_unavailable");
  if (res.error === "in_progress") return d.json({ error: "in_progress", redemption: publicMove(res.redemption) }, 409);
  if (res.error === "below_minimum") return d.json({ error: "below_minimum", available: money(res.available), minimum: money(res.minimum) }, 422);
  if (res.error === "wallet_limit") return d.json({ error: "wallet_limit", room: money(res.room) }, 422);
  if (res.error) return d.err(res.error === "customer_held" ? 403 : 422, String(res.error));
  let row = res.redemption;
  if (!res.replayed && row.status === "pending") row = await sendMove(sb, row, d.transfer);
  return d.json({ redemption: publicMove(row), replayed: res.replayed === true }, row.status === "successful" ? (res.replayed ? 200 : 201) : row.status === "failed" ? 422 : 202);
}

/** Partner routes: /rewards… and /customers/:id/rewards…, /customers/:id/referral. Null when the path is not one of them. */
export async function handleRewards(req: Request, m: string, seg: string[], p: Partner, d: RewardDeps): Promise<Response | null> {
  const mine = seg[0] === "rewards" || (seg[0] === "customers" && seg.length >= 3 && (seg[2] === "rewards" || seg[2] === "referral"));
  if (!mine) return null;
  const sb = await d.db();
  if (seg[0] === "rewards") {
    if (seg.length === 1 && m === "GET") return overview(sb, p, d);
    if (seg.length === 2 && seg[1] === "program" && m === "PUT") return saveProgram(req, sb, p, d);
    if (seg.length === 2 && seg[1] === "switches" && m === "PUT") return saveSwitches(req, sb, p, d);
    if (seg.length === 2 && seg[1] === "promos" && m === "GET") { const list = await promoList(sb, p.id, Date.now()); return list ? d.json({ data: list }) : d.err(503, "rewards_unavailable"); }
    if (seg.length === 2 && seg[1] === "promos" && m === "POST") return createPromo(req, sb, p, d);
    if (seg.length === 4 && seg[1] === "promos" && seg[3] === "off" && m === "POST") {
      if (!UUID.test(seg[2]!)) return d.err(404, "not_found");
      const { data, error } = await sb.from("rails_reward_promos").update({ active: false }).eq("partner_id", p.id).eq("id", seg[2]!).select("*").maybeSingle();
      if (error) return d.err(503, "rewards_unavailable");
      return data ? d.json({ promo: publicPromo(data, 0, Date.now()) }) : d.err(404, "not_found");
    }
    if (seg.length === 2 && seg[1] === "activity" && m === "GET") return activity(req, sb, p, d);
    if (seg.length === 2 && seg[1] === "fundings" && m === "POST") return fund(req, sb, p, d);
    if (seg.length === 3 && seg[1] === "fundings" && m === "GET") {
      const row = await fundingOf(sb, p.id, seg[2]!);
      if (!row) return d.err(404, "not_found");
      const { row: latest } = await reconcileFunding(sb, row);
      const { data: pool } = await sb.rpc("rails_reward_pool", { p_partner: p.id });
      const figures = Array.isArray(pool) ? pool[0] : pool;
      return d.json({ funding: publicFunding(latest, Date.now()), pool: figures ? { balance: money(figures.balance) } : null });
    }
    if (seg.length === 4 && seg[1] === "fundings" && seg[3] === "dismiss" && m === "POST") {
      const row = await fundingOf(sb, p.id, seg[2]!);
      if (!row) return d.err(404, "not_found");
      // The bank is asked once more first: a payment that already arrived is shown as added instead.
      const { row: latest } = await reconcileFunding(sb, row);
      if (latest.status === "pending") await sb.from("rails_reward_fundings").update({ dismissed_at: new Date().toISOString() }).eq("id", row.id).eq("partner_id", p.id).eq("status", "pending");
      return d.json({ cancelled: latest.status === "pending", funding: publicFunding(latest, Date.now()) });
    }
    return d.err(404, "not_found");
  }
  const c = await d.customerOf(p, seg[1]!);
  if (!c) return d.err(404, "customer_not_found");
  if (seg[2] === "rewards" && seg.length === 3 && m === "GET") {
    const view = await customerRewards(sb, p.id, c);
    return view ? d.json({ customer_id: c.id, ...view }) : d.err(503, "rewards_unavailable");
  }
  if (seg[2] === "rewards" && seg.length === 4 && seg[3] === "redeem" && m === "POST") return redeem(req, sb, p, c, d);
  if (seg[2] === "rewards" && seg.length === 4 && seg[3] === "promo" && m === "POST") return claimPromo(req, sb, p, c, d);
  if (seg[2] === "referral" && seg.length === 3 && m === "POST") {
    let raw: any;
    try { raw = await req.json(); } catch { return d.err(400, "invalid_json"); }
    const code = inviteCode(raw?.code);
    if (!code) return d.err(422, "invalid_code");
    const { data, error } = await sb.rpc("rails_referral_attach", { p_partner: p.id, p_friend: c.id, p_code: code });
    if (error || !data) return d.err(503, "rewards_unavailable");
    return data.ok ? d.json({ ok: true }) : d.json({ ok: false, error: String(data.reason ?? "not_attached") }, 422);
  }
  return d.err(404, "not_found");
}

/** The bank's alert for one deposit account. Only the address's own secret is trusted; the payment is read from the bank. */
export async function handleRewardFundingWebhook(req: Request, sb: any): Promise<Response> {
  const url = new URL(req.url), id = url.searchParams.get("id") ?? "", secret = process.env["RAILS_WEBHOOK_TOKEN"] ?? "";
  if (!UUID.test(id) || secret.length < 16 || !safeEqual(url.searchParams.get("token") ?? "", await hmacHex(secret, `reward-funding:${id}`))) return reply({ error: "bad_token" }, 401);
  let payload: any;
  try { payload = await req.json(); } catch { return reply({ error: "invalid_json" }, 400); }
  if (payload?.type !== "virtualAccount.transfer") return reply({ error: "invalid_event" }, 422);
  const { data: row, error } = await sb.from("rails_reward_fundings").select("*").eq("id", id).maybeSingle();
  if (error) return reply({ error: "store_unavailable" }, 503);
  if (!row) return reply({ error: "not_found" }, 404);
  const { outcome } = await reconcileFunding(sb, row);
  // Anything short of settled is answered as a failure, so the bank sends the alert again.
  return outcome === "settled" ? reply({ ok: true }, 200) : reply({ error: "payment_not_confirmed" }, 503);
}

/**
 * Background pass: deposits whose alert never arrived are checked with the bank, moves to a bank account that are
 * waiting are sent or looked up, and an owner whose pool has run low is told once per dip.
 */
export async function sweepRewards(sb: any, transfer: RewardDeps["transfer"], limit = 10): Promise<{ deposits: number; moves: number; alerts: number; auto: number; events: number }> {
  const out = { deposits: 0, moves: 0, alerts: 0, auto: 0, events: 0 }, now = Date.now();
  // The share of earnings a business chose to send in by itself; the database works out what is due and moves it once.
  const { data: autos } = await sb.from("rails_reward_programs").select("partner_id").gt("auto_fund_pct", 0).limit(200);
  for (const a of autos ?? []) {
    const { data: moved } = await sb.rpc("rails_reward_auto_fund", { p_partner: a.partner_id });
    if (Number(moved) > 0) out.auto += 1;
  }
  try { out.events = await drainRewardEvents(sb); } catch { /* kept for the next pass */ }
  const { data: open, error } = await sb.from("rails_reward_fundings").select("*").eq("status", "pending").eq("source", "transfer")
    .gte("created_at", new Date(now - 86_400_000).toISOString()).gte("expires_at", new Date(now - 3_600_000).toISOString()).order("updated_at", { ascending: true }).limit(limit);
  if (error) throw new Error("reward_fundings_unavailable");
  for (const row of open ?? []) {
    const r = await reconcileFunding(sb, row);
    if (r.outcome === "settled") out.deposits += 1;
    else await sb.from("rails_reward_fundings").update({ updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending");
  }
  const { data: moves } = await sb.from("rails_reward_redemptions").select("*").eq("status", "pending").eq("destination", "account")
    .lte("updated_at", new Date(now - 60_000).toISOString()).order("updated_at", { ascending: true }).limit(limit);
  for (const row of moves ?? []) {
    const after = row.send === "queued" ? await sendMove(sb, row, transfer) : await lookUpMove(sb, row);
    if (after.status !== "pending") out.moves += 1;
    else if (after.send === row.send) await sb.from("rails_reward_redemptions").update({ updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending").eq("send", row.send);
  }
  const { data: programs } = await sb.from("rails_reward_programs").select("partner_id, low_alert, alerted_for").eq("enabled", true).limit(200);
  for (const g of programs ?? []) {
    const { data: pool } = await sb.rpc("rails_reward_pool", { p_partner: g.partner_id });
    const figures = Array.isArray(pool) ? pool[0] : pool;
    if (!figures) continue;
    const balance = Number(figures.balance), funded = Number(figures.funded);
    // A dip is named by how much has ever been put in: adding money starts a new one.
    const dip = `funded-${Math.round(funded * 100)}`;
    if (funded <= 0 || !poolIsLow(balance, Number(g.low_alert), true) || g.alerted_for === dip) continue;
    const { data: claimed } = await sb.from("rails_reward_programs").update({ alerted_for: dip }).eq("partner_id", g.partner_id).or(`alerted_for.is.null,alerted_for.neq.${dip}`).select("partner_id").maybeSingle();
    if (!claimed) continue;
    try { if (await (await import("./owner-notice.server")).emailRewardsLow(sb, g.partner_id, balance, dip)) out.alerts += 1; } catch { /* the email is a courtesy */ }
  }
  return out;
}
