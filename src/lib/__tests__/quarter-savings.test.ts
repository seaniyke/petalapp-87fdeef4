import { describe, expect, it } from "vitest";
import { SavingsAddInput, SavingsCreateInput, earlyCost, addDays, behindBy, dayAllowed, freeToSpend, goalLine, mayRelease, practiceSavings, progressOf, roomFor, wantsSavings, type PracticeGoal, type SavingsGoal } from "../quarter-savings";
import { leadOf } from "../quarter-thrift";
import { archetype, archetypeOf } from "../quarter-archetypes";
import { emptyPractice, practiceAnswer, PRACTICE_CODE, type PracticeSetup } from "../bank-practice";

const TODAY = "2027-01-10";
const goal = (over: Partial<SavingsGoal> = {}): SavingsGoal => ({ id: "g1", name: "School fees", target: "100000.00", saved: "0.00", release_on: "2027-04-10", every: null, step: null, started_on: TODAY, status: "saving", adds: 0, ...over });

describe("target savings: what a goal may be", () => {
  it("takes a name, a whole-naira target from ₦1,000 and a day, with a plan or without one", () => {
    expect(SavingsCreateInput.safeParse({ name: "School fees", target: "100000", release_on: "2027-04-10" }).success).toBe(true);
    expect(SavingsCreateInput.safeParse({ name: "School fees", target: "100000", release_on: "2027-04-10", every: "weekly", step: "5000" }).success).toBe(true);
    expect(SavingsCreateInput.safeParse({ name: "School fees", target: "999", release_on: "2027-04-10" }).success).toBe(false);
    expect(SavingsCreateInput.safeParse({ name: "School fees", target: "100000.50", release_on: "2027-04-10" }).success).toBe(false);
    expect(SavingsCreateInput.safeParse({ name: "School fees", target: "100000", release_on: "2027-04-10", every: "weekly" }).success).toBe(false);
    expect(SavingsCreateInput.safeParse({ name: "S", target: "100000", release_on: "2027-04-10" }).success).toBe(false);
  });
  it("is locked to a day after today and no more than a year away", () => {
    expect(dayAllowed(TODAY, TODAY)).toBe(false);
    expect(dayAllowed(addDays(TODAY, 1), TODAY)).toBe(true);
    expect(dayAllowed(addDays(TODAY, 366), TODAY)).toBe(true);
    expect(dayAllowed(addDays(TODAY, 367), TODAY)).toBe(false);
    expect(dayAllowed("soon", TODAY)).toBe(false);
  });
  it("sets aside whole naira from ₦100", () => {
    expect(SavingsAddInput.safeParse({ amount: "100" }).success).toBe(true);
    expect(SavingsAddInput.safeParse({ amount: "99" }).success).toBe(false);
    expect(SavingsAddInput.safeParse({ amount: "100.5" }).success).toBe(false);
  });
});

describe("target savings: the lock is real", () => {
  it("opens only on or after its day once money is in it, and at any time while empty", () => {
    expect(mayRelease(goal({ saved: "5000.00" }), TODAY)).toBe(false);
    expect(mayRelease(goal({ saved: "5000.00" }), "2027-04-09")).toBe(false);
    expect(mayRelease(goal({ saved: "5000.00" }), "2027-04-10")).toBe(true);
    expect(mayRelease(goal(), TODAY)).toBe(true);
    expect(mayRelease(goal({ saved: "5000.00", status: "released" }), "2027-05-01")).toBe(false);
  });
  it("leaves only what is not set aside, and not already on its way out, to spend", () => {
    expect(freeToSpend(10_000, 4_000)).toBe(6_000);
    expect(freeToSpend(10_000, 4_000, 5_000)).toBe(1_000);
    expect(freeToSpend(3_000, 4_000)).toBe(0);
    expect(roomFor(6_000, 10_000, 4_000)).toBe(true);
    expect(roomFor(6_001, 10_000, 4_000)).toBe(false);
    expect(roomFor(2_000, 10_000, 4_000, 5_000)).toBe(false);
    // Nothing set aside: the bank's own balance is the only limit.
    expect(roomFor(50_000, 10_000, 0)).toBe(true);
  });
});

describe("target savings: progress and the plan", () => {
  it("measures how far along a goal is", () => {
    expect(progressOf(goal({ saved: "25000.00" }))).toBe(0.25);
    expect(progressOf(goal({ saved: "250000.00" }))).toBe(1);
  });
  it("says how far behind its own plan a goal is, never past the target", () => {
    const weekly = goal({ every: "weekly", step: "5000.00" });
    expect(behindBy(weekly, TODAY)).toBe(5_000);
    expect(behindBy({ ...weekly, saved: "5000.00" }, TODAY)).toBe(0);
    expect(behindBy({ ...weekly, saved: "5000.00" }, addDays(TODAY, 7))).toBe(5_000);
    expect(behindBy({ ...weekly, saved: "5000.00" }, addDays(TODAY, 20))).toBe(10_000);
    expect(behindBy(goal({ every: "monthly", step: "60000.00" }), "2027-03-10")).toBe(100_000);
    expect(behindBy(goal({ every: "daily", step: "1000.00", saved: "3000.00" }), addDays(TODAY, 2))).toBe(0);
    expect(behindBy(goal(), addDays(TODAY, 30))).toBe(0);
  });
  it("says when a goal opens", () => {
    expect(goalLine(goal(), TODAY)).toBe("Opens in 90 days");
    expect(goalLine(goal({ release_on: addDays(TODAY, 1) }), TODAY)).toBe("Opens tomorrow");
    expect(goalLine(goal({ status: "released" }), TODAY)).toBe("Opened");
  });
});

describe("target savings: a product of its own", () => {
  it("is recognised from a founder's words, and thrift words stay thrift", () => {
    expect(wantsSavings("A target savings app where customers lock money towards a goal")).toBe(true);
    expect(wantsSavings("A piggy bank for students")).toBe(true);
    expect(wantsSavings("A savings group for market women")).toBe(false);
    expect(archetypeOf("A target savings app")?.key).toBe("savings");
    expect(archetype("savings")?.built).toBe(true);
  });
  it("leads the customer app only while savings are really switched on", () => {
    expect(leadOf({ savings: true, product_type: "savings" })).toBe("savings");
    expect(leadOf({ savings: false, product_type: "savings" })).toBeNull();
    expect(leadOf({ savings: true, product_type: "wallet" })).toBe("wallet");
  });
});

describe("target savings: practice mode", () => {
  const ctx = (balance: number) => ({ today: TODAY, id: () => "p1", balance });
  const made = () => practiceSavings([], "savings.create", { name: "Rent", target: "50000", release_on: addDays(TODAY, 30), every: null, step: null }, ctx(20_000)).goals;
  it("sets practice money aside, refuses to open early, and gives it back on the day", () => {
    let goals: PracticeGoal[] = made();
    expect(goals).toHaveLength(1);
    const short = practiceSavings(goals, "savings.add", { goal: "p1", amount: "30000" }, ctx(20_000));
    expect((short.result as { ok: boolean }).ok).toBe(false);
    expect(short.debit).toBeUndefined();
    const added = practiceSavings(goals, "savings.add", { goal: "p1", amount: "8000" }, ctx(20_000));
    expect(added.debit).toEqual({ amount: 8_000, note: "Set aside · Rent" });
    goals = added.goals;
    const early = practiceSavings(goals, "savings.release", { goal: "p1" }, ctx(12_000));
    expect((early.result as { ok: boolean }).ok).toBe(false);
    expect(early.credit).toBeUndefined();
    goals = practiceSavings(goals, "savings.skip", { goal: "p1" }, ctx(12_000)).goals;
    const late = practiceSavings(goals, "savings.add", { goal: "p1", amount: "1000" }, ctx(12_000));
    expect((late.result as { ok: boolean }).ok).toBe(false);
    const opened = practiceSavings(goals, "savings.release", { goal: "p1" }, ctx(12_000));
    expect(opened.credit).toEqual({ amount: 8_000, note: "Savings opened · Rent" });
    expect(practiceSavings(opened.goals, "savings.release", { goal: "p1" }, ctx(20_000)).credit).toBeUndefined();
  });
  it("opens early only where the business set a price, for that fee, and gives the rest back", () => {
    const goals = practiceSavings(made(), "savings.add", { goal: "p1", amount: "10000" }, ctx(20_000)).goals;
    expect((practiceSavings(goals, "savings.break_quote", { goal: "p1" }, ctx(10_000)).result as { ok: boolean }).ok).toBe(false);
    expect(practiceSavings(goals, "savings.break", { goal: "p1" }, ctx(10_000)).credit).toBeUndefined();
    const priced = { ...ctx(10_000), early: { percent: 5 } };
    expect(practiceSavings(goals, "savings.break_quote", { goal: "p1" }, priced).result).toEqual({ ok: true, saved: "10000.00", fee: "500.00", get: "9500.00" });
    const out = practiceSavings(goals, "savings.break", { goal: "p1" }, priced);
    expect(out.credit).toEqual({ amount: 9_500, note: "Savings opened early · Rent" });
    expect(out.goals[0]).toMatchObject({ status: "released", earlyFee: 500 });
    // Opened once: a second try gives nothing more.
    expect(practiceSavings(out.goals, "savings.break", { goal: "p1" }, priced).credit).toBeUndefined();
  });
  it("never charges more for opening early than is in the goal", () => {
    expect(earlyCost(10_000, { percent: 5 })).toBe(500);
    expect(earlyCost(10_000, { flat: "200", percent: 2.5 })).toBe(450);
    expect(earlyCost(3_000, { flat: "5000" })).toBe(3_000);
    expect(earlyCost(10_000, null)).toBe(0);
  });
  it("moves the practice balance once per request, with the PIN, only where the business offers savings", () => {
    const setup = (savings: boolean): PracticeSetup => ({ levels: [{ level: 1, name: "Starter", unlocks: [], limits: { single_transfer: null, daily_transfer: null, max_balance: null, currency: "ngn" }, requires: [] }], parts: { cards: false, crypto: false, dollars: false }, savings });
    let n = 0;
    const c = (on = true) => ({ now: `${TODAY}T09:00:00.000Z`, id: () => `id${++n}`, setup: setup(on) });
    let s = emptyPractice();
    const step = (fn: string, input: Record<string, unknown>, on = true) => { const o = practiceAnswer(s, fn, input, c(on)); s = o.state; return o.result as any; };
    step("signin.verify", { id: "ada@example.com", code: PRACTICE_CODE });
    step("signup.details", { details: { first_name: "Ada", last_name: "Obi", phone: "08030000000" } });
    step("signup.finish", { details: { otp: PRACTICE_CODE } });
    const pin = "2580";
    step("pin.set", { pin, code: PRACTICE_CODE });
    const before = s.account!.naira;
    expect(step("savings.home", {}, false).ok).toBe(false);
    const id = step("savings.create", { name: "Rent", target: "50000", release_on: addDays(TODAY, 30), every: null, step: null }).id as string;
    expect(step("savings.add", { goal: id, amount: "5000", key: "key-0000001", pin: "0000" }).ok).toBe(false);
    expect(s.account!.naira).toBe(before);
    expect(step("savings.add", { goal: id, amount: "5000", key: "key-0000001", pin }).ok).toBe(true);
    expect(s.account!.naira).toBe(before - 5_000);
    expect(step("savings.add", { goal: id, amount: "5000", key: "key-0000001", pin }).ok).toBe(true);
    expect(s.account!.naira).toBe(before - 5_000);
    expect(step("savings.home", {}).locked).toBe("5000.00");
  });
});

describe("Akawo daily savings card", () => {
  it("recognises a founder's words and keeps thrift for groups that take turns", async () => {
    const { wantsAkawo } = await import("../quarter-savings");
    expect(wantsAkawo("A daily Akawo savings app for traders, with my collectors' commission")).toBe(true);
    expect(wantsAkawo("A thrift app where members take turns")).toBe(false);
    expect(archetypeOf("An akawo app for market women")?.key).toBe("akawo");
    expect(archetypeOf("A thrift and group savings app (Esusu, Ajo, Akawo)")?.key).toBe("thrift");
    expect(archetype("akawo")?.built).toBe(true);
  });
  it("pays back 29 days of a 30-day card: ₦1,000 a day returns ₦29,000 and keeps ₦1,000", async () => {
    const { akawoDays, akawoGets, akawoKeep } = await import("../quarter-savings");
    const full = { saved: "30000.00", target: "30000.00", step: "1000.00", keep: "1000.00" };
    expect(akawoDays(full)).toEqual({ marked: 30, of: 30 });
    expect(akawoKeep(full)).toBe(1000);
    expect(akawoGets(full)).toBe(29000);
  });
  it("never keeps more than what is in the card", async () => {
    const { akawoGets, akawoKeep } = await import("../quarter-savings");
    expect(akawoKeep({ saved: "0.00", keep: "1000.00" })).toBe(0);
    expect(akawoGets({ saved: "1000.00", keep: "1000.00" })).toBe(0);
  });
  it("in practice: a card is marked in whole days, closes early for one day's amount, and pays out the rest on its day", async () => {
    const { practiceSavings } = await import("../quarter-savings");
    let n = 0;
    const ctx = { today: "2027-01-01", id: () => `g${++n}`, balance: 50_000 };
    const made = practiceSavings([], "akawo.create", { amount: "1000", days: 30 }, ctx);
    expect(made.result).toMatchObject({ ok: true });
    const id = (made.result as { id: string }).id;
    expect(made.goals[0]).toMatchObject({ kind: "akawo", keep: 1000, target: 30000, releaseOn: "2027-01-31" });
    expect((practiceSavings(made.goals, "savings.add", { goal: id, amount: "1500" }, ctx).result as { ok: boolean }).ok).toBe(false);
    const marked = practiceSavings(made.goals, "savings.add", { goal: id, amount: "3000" }, ctx);
    expect(marked.debit?.amount).toBe(3000);
    expect(practiceSavings(marked.goals, "savings.break_quote", { goal: id }, ctx).result).toMatchObject({ ok: true, fee: "1000.00", get: "2000.00" });
    const skipped = practiceSavings(marked.goals, "savings.skip", { goal: id }, ctx);
    const paid = practiceSavings(skipped.goals, "savings.release", { goal: id }, ctx);
    expect(paid.result).toMatchObject({ ok: true, fee: "1000.00", amount: "2000.00" });
    expect(paid.credit?.amount).toBe(2000);
  });
});
