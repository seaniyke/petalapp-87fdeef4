/**
 * Target savings: a customer sets money aside towards a goal until a day they choose. Pure rules, shared by the
 * server, the customer app and practice mode.
 *
 * The money never leaves the customer's own bank account. A goal only marks part of the balance as not spendable:
 * every payment out of the account must fit in what is left (`roomFor`, mirrored by the database's
 * `rails_savings_spend`), and a card that spends straight from the account is paused while anything is set aside.
 * A goal opens again on its day, or at any time while it is empty.
 */
import { z } from "zod";

export const RHYTHMS = ["daily", "weekly", "monthly"] as const;
export type Rhythm = (typeof RHYTHMS)[number];
export const RHYTHM_WORDS: Record<Rhythm, { every: string; label: string }> = {
  daily: { every: "every day", label: "Daily" },
  weekly: { every: "every week", label: "Weekly" },
  monthly: { every: "every month", label: "Monthly" },
};
export const SAVE_MIN_NGN = 100;
export const SAVE_MAX_NGN = 5_000_000;
export const TARGET_MIN_NGN = 1_000;
export const TARGET_MAX_NGN = 50_000_000;
export const MAX_GOALS = 10;
/** The furthest day a goal may stay locked to. */
export const MAX_LOCK_DAYS = 366;

export type SavingsGoal = {
  id: string; name: string; target: string; saved: string; release_on: string; every: Rhythm | null; step: string | null;
  started_on: string; status: "saving" | "released"; adds: number;
  /** A fee for opening early is on its way to being confirmed; nothing more can be done until it is. */ breaking?: boolean;
  /** What opening early cost, on a goal that was opened before its day. */ early_fee?: string | null;
};
/** What opening a goal early costs and gives back, as the customer is shown before they agree. */
export type EarlyQuote = { saved: string; fee: string; get: string };
/** A business's own price for opening early, as practice mode works it out: a set amount plus a share, never more than what is saved. */
export type EarlyPrice = { flat?: string; percent?: number } | null;
export const earlyCost = (saved: number, price: EarlyPrice | undefined): number => Math.min(saved, Math.round(((Number(price?.flat) || 0) + (saved * (Number(price?.percent) || 0)) / 100) * 100) / 100);
export type SavingsHome = { goals: SavingsGoal[]; /** Everything still set aside, in naira. */ locked: string; /** Cards paused because money is set aside. */ paused_cards: number; practice?: boolean };

const whole = (min: number, max: number, say: string) => z.string().regex(/^\d{1,9}$/, "Use whole naira.").refine((v) => Number(v) >= min && Number(v) <= max, say);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const SavingsCreateInput = z.object({
  name: z.string().trim().min(2, "Give the goal a name.").max(40),
  target: whole(TARGET_MIN_NGN, TARGET_MAX_NGN, "Choose a target between ₦1,000 and ₦50,000,000."),
  release_on: z.string().regex(DAY, "Choose the day it opens."),
  every: z.enum(RHYTHMS).nullable().default(null),
  step: whole(SAVE_MIN_NGN, SAVE_MAX_NGN, "Save between ₦100 and ₦5,000,000 each time.").nullable().default(null),
}).strict().refine((b) => (b.every === null) === (b.step === null), "Choose how often and how much, or neither.");
export const SavingsAddInput = z.object({ amount: whole(SAVE_MIN_NGN, SAVE_MAX_NGN, "Set aside between ₦100 and ₦5,000,000 at a time.") }).strict();

/** Whether someone's own words describe a savings product: saving alone towards a goal, locked until a day. */
export const wantsSavings = (text: string): boolean => /\b(target savings?|savings? goals?|goal[- ]based sav\w+|lock ?box|piggy ?bank|safe ?lock|fixed savings?|save towards|savings? vaults?|lock(ed)? (their |your |my )?(money|savings|funds))\b/i.test(text);

/** Today in Lagos as YYYY-MM-DD: a goal opens on a Lagos day. */
export const lagosToday = (nowMs: number): string => new Date(nowMs + 3_600_000).toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => { const [y = 1970, m = 1, d = 1] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Whether a goal's day is one it may be locked to: after today, within a year. */
export const dayAllowed = (releaseOn: string, today: string): boolean => DAY.test(releaseOn) && !Number.isNaN(Date.parse(`${releaseOn}T00:00:00Z`)) && releaseOn > today && daysBetween(today, releaseOn) <= MAX_LOCK_DAYS;

/** How far along a goal is, from 0 to 1. */
export const progressOf = (g: Pick<SavingsGoal, "saved" | "target">): number => { const t = Number(g.target); return t > 0 ? Math.max(0, Math.min(1, Number(g.saved) / t)) : 0; };
/** Days until a goal opens; 0 once its day has come. */
export const daysLeft = (g: Pick<SavingsGoal, "release_on">, today: string): number => Math.max(0, daysBetween(today, g.release_on));
/** A goal may be opened on or after its day, or at any time while nothing is in it. */
export const mayRelease = (g: Pick<SavingsGoal, "saved" | "release_on" | "status">, today: string): boolean => g.status === "saving" && (Number(g.saved) <= 0 || g.release_on <= today);

/**
 * What the goal's own rhythm says should be in it by today, less what is: the amount the customer is behind by,
 * never more than what is left to reach the target. Nothing for a goal without a rhythm.
 */
export function behindBy(g: Pick<SavingsGoal, "every" | "step" | "started_on" | "saved" | "target" | "status">, today: string): number {
  if (g.status !== "saving" || !g.every || !g.step) return 0;
  const days = Math.max(0, daysBetween(g.started_on, today));
  const [sy = 1970, sm = 1, sd = 1] = g.started_on.split("-").map(Number), [ty = 1970, tm = 1, td = 1] = today.split("-").map(Number);
  const periods = g.every === "daily" ? days : g.every === "weekly" ? Math.floor(days / 7) : Math.max(0, (ty - sy) * 12 + (tm - sm) - (td < sd ? 1 : 0));
  const expected = Math.min(Number(g.target), (periods + 1) * Number(g.step));
  return Math.max(0, expected - Number(g.saved));
}

/** What a saver may spend: the bank's free balance less what is set aside and what is already on its way out. */
export const freeToSpend = (balance: number, locked: number, onItsWay = 0): number => Math.max(0, Math.round((balance - locked - onItsWay) * 100) / 100);
/** Whether a payment of `need` fits without touching savings. */
export const roomFor = (need: number, balance: number, locked: number, onItsWay = 0): boolean => locked <= 0 || freeToSpend(balance, locked, onItsWay) >= need;

/** One line on where a goal stands. */
export function goalLine(g: SavingsGoal, today: string): string {
  if (g.status === "released") return "Opened";
  const left = daysLeft(g, today);
  if (left === 0) return "Opens today";
  return left === 1 ? "Opens tomorrow" : `Opens in ${left} days`;
}

// ───── The business owner's view ─────
export type DeskGoal = { id: string; name: string; customer: string; target: string; saved: string; release_on: string; every: Rhythm | null; step: string | null; started_on: string; created_at: string };
export type SavingsDesk = { total: number; savers: number; saved: string; due_soon: number; goals: DeskGoal[] };

// ───── Practice mode: the same screens, answered in the browser with practice money ─────
export type PracticeGoal = { id: string; name: string; target: number; saved: number; releaseOn: string; every: Rhythm | null; step: number | null; startedOn: string; status: "saving" | "released"; adds: number; /** Days the tester skipped ahead. */ shift: number; /** What opening it early cost. */ earlyFee?: number };
type Refusal = { ok: false; explained: { title: string; body: string; nothingMoved: true; actions: never[] } };
const no = (title: string, body: string): Refusal => ({ ok: false, explained: { title, body, nothingMoved: true, actions: [] } });
export type PracticeSavingsOut = { goals: PracticeGoal[]; result: unknown; debit?: { amount: number; note: string }; credit?: { amount: number; note: string } };

const viewOf = (g: PracticeGoal): SavingsGoal => ({
  id: g.id, name: g.name, target: g.target.toFixed(2), saved: g.saved.toFixed(2), release_on: addDays(g.releaseOn, -g.shift), every: g.every, step: g.step === null ? null : g.step.toFixed(2),
  started_on: addDays(g.startedOn, -g.shift), status: g.status, adds: g.adds, ...(g.earlyFee ? { early_fee: g.earlyFee.toFixed(2) } : {}),
});

/**
 * One savings action in practice mode. The caller has already checked the PIN for `savings.add`. Practice money
 * set aside leaves the practice balance and comes back when the goal opens, which is how the real balance reads:
 * what is shown is what can be spent.
 */
export function practiceSavings(goals: PracticeGoal[], fn: string, input: Record<string, unknown>, ctx: { today: string; id: () => string; balance: number; early?: EarlyPrice }): PracticeSavingsOut {
  const home = (list: PracticeGoal[]): SavingsHome & { ok: true } => ({
    ok: true, practice: true, paused_cards: 0, locked: list.filter((g) => g.status === "saving").reduce((n, g) => n + g.saved, 0).toFixed(2),
    goals: list.filter((g) => g.status === "saving" || g.saved > 0).map(viewOf),
  });
  const stay = (result: unknown): PracticeSavingsOut => ({ goals, result });
  const swap = (g: PracticeGoal) => goals.map((x) => (x.id === g.id ? g : x));
  if (fn === "savings.home") return stay(home(goals));
  if (fn === "savings.create") {
    const b = SavingsCreateInput.safeParse(input);
    if (!b.success) return stay(no("Check the details", b.error.issues[0]?.message ?? "Something is missing."));
    if (!dayAllowed(b.data.release_on, ctx.today)) return stay(no("Choose another day", "Pick a day after today, up to a year from now."));
    if (goals.filter((g) => g.status === "saving").length >= MAX_GOALS) return stay(no("That's the most goals you can have", "Open one before starting another."));
    const id = ctx.id();
    const g: PracticeGoal = { id, name: b.data.name, target: Number(b.data.target), saved: 0, releaseOn: b.data.release_on, every: b.data.every, step: b.data.step === null ? null : Number(b.data.step), startedOn: ctx.today, status: "saving", adds: 0, shift: 0 };
    return { goals: [g, ...goals], result: { ok: true, id } };
  }
  const g = goals.find((x) => x.id === input["goal"]);
  if (!g) return stay(no("That goal isn't here", "Nothing was changed."));
  const view = viewOf(g);
  if (fn === "savings.add") {
    const b = SavingsAddInput.safeParse({ amount: input["amount"] });
    if (!b.success) return stay(no("Check the amount", b.error.issues[0]?.message ?? "Use whole naira."));
    if (g.status !== "saving" || view.release_on <= ctx.today) return stay(no("This goal has opened", "Start a new goal to keep saving. Nothing was set aside."));
    const amount = Number(b.data.amount);
    if (ctx.balance < amount) return stay(no("Not enough money", "Add practice money from your home screen, then set it aside. Nothing was changed."));
    return { goals: swap({ ...g, saved: g.saved + amount, adds: g.adds + 1 }), result: { ok: true, saved: (g.saved + amount).toFixed(2) }, debit: { amount, note: `Set aside · ${g.name}` } };
  }
  if (fn === "savings.skip") {
    if (g.status !== "saving" || view.release_on <= ctx.today) return stay({ ok: false });
    return { goals: swap({ ...g, shift: g.shift + daysBetween(ctx.today, view.release_on) }), result: { ok: true } };
  }
  // Opening early: only where the business has set a price for it, and the price is shown before it is taken.
  if (fn === "savings.break_quote" || fn === "savings.break") {
    const fee = earlyCost(g.saved, ctx.early);
    if (g.status !== "saving" || g.saved <= 0 || view.release_on <= ctx.today || fee <= 0) return stay({ ok: false });
    const quote: EarlyQuote = { saved: g.saved.toFixed(2), fee: fee.toFixed(2), get: (g.saved - fee).toFixed(2) };
    if (fn === "savings.break_quote") return stay({ ok: true, ...quote });
    return { goals: swap({ ...g, status: "released", earlyFee: fee }), result: { ok: true, status: "opened", fee: quote.fee, amount: quote.get }, ...(g.saved - fee > 0 ? { credit: { amount: g.saved - fee, note: `Savings opened early · ${g.name}` } } : {}) };
  }
  if (fn === "savings.release") {
    if (g.status === "released") return stay({ ok: true, amount: g.saved.toFixed(2) });
    if (!mayRelease(view, ctx.today)) return stay(no("This goal is still locked", `It opens on its day. Nothing was moved.`));
    return { goals: swap({ ...g, status: "released" }), result: { ok: true, amount: g.saved.toFixed(2) }, ...(g.saved > 0 ? { credit: { amount: g.saved, note: `Savings opened · ${g.name}` } } : {}) };
  }
  return stay({ ok: false });
}
