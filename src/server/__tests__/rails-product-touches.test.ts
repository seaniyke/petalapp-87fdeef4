/**
 * What was added after the customer app: the small interactions a built app may use (each only from what Quarter
 * answers), the year in review, which address a phone app opens, and what Quarter's own check is given to look at.
 */
import { describe, expect, it } from "vitest";
import { ASKS, PRACTICE_PIN, READS, askInput, builderBrief, catalogueFor, helperSource, readInput, summaryOf, type Offers } from "@/lib/quarter-app-catalogue";
import { YEAR_LINES, reviewYear, yearReview } from "@/lib/quarter-neobank";
import { emptyPractice, practiceAnswer, PRACTICE_CODE, type PracticeSetup } from "@/lib/bank-practice";
import { phoneAddress, packageRequest } from "@/server/rails/app-package";
import { withSomethingToSee } from "@/server/rails/app-door.server";

const offers = (o: Partial<Offers> = {}): Offers => ({ kind: "wallet", thrift: false, savings: false, akawo: false, rewards: false, cards: false, crypto: false, dollars: false, ...o });
const line = (direction: "credit" | "debit", amount: string, narration: string, at: string) => ({ direction, amount, narration, at });

describe("touches a built app may use", () => {
  it("offers card limits and card activity only to a product with cards, and never a way to change them", () => {
    expect(catalogueFor(offers()).reads).not.toContain("cards.controls");
    const c = catalogueFor(offers({ cards: true }));
    expect(c.reads).toEqual(expect.arrayContaining(["cards.controls", "cards.activity"]));
    expect(Object.keys(ASKS).filter((n) => n.startsWith("cards."))).toEqual([]);
    expect(readInput("cards.controls", { card_id: "not-a-card" })).toBeNull();
    expect(readInput("cards.activity", { card_id: "3f2c1a9e-1a2b-4c3d-8e9f-001122334455", pin: "1234" })).toBeNull();
  });
  it("lets a promo code be used only with rewards on, and only after approval like every other change", () => {
    expect(catalogueFor(offers()).asks).not.toContain("rewards.promo");
    expect(catalogueFor(offers({ rewards: true })).asks).toContain("rewards.promo");
    expect(askInput("rewards.promo", { code: "" }).ok).toBe(false);
    expect(askInput("rewards.promo", { code: "NEW50", pin: PRACTICE_PIN }).ok).toBe(false);
    expect(summaryOf("rewards.promo", { code: "NEW50" }, {})).toEqual({ title: "Use a promo code", lines: [{ label: "Code", value: "NEW50" }] });
  });
  it("tells the builder each touch only where the product has what it shows", () => {
    const plain = builderBrief(offers());
    expect(plain).toContain("Balance after this");
    expect(plain).toContain("purpose chips");
    expect(plain).toContain("activity.year");
    expect(plain).not.toContain("cards.controls");
    expect(plain).not.toContain("rewards.promo");
    const full = builderBrief(offers({ cards: true, rewards: true }));
    expect(full).toContain("monthly limit");
    expect(full).toContain("rewards.promo");
    expect(full).toContain("none is required");
  });
  it("types every new name in the helper a built app ships with", () => {
    const src = helperSource({ site: "s", api: "", sealed: "" });
    for (const n of ["cards.controls", "cards.activity", "activity.year", "rewards.promo"]) expect(src).toContain(JSON.stringify(n));
    expect(READS["rewards.home"].gives).toContain("program?:");
  });
});

describe("year in review", () => {
  const lines = [
    line("credit", "50000.00", "From Ada", "2026-03-02T10:00:00Z"),
    line("debit", "12000.00", "To Chidi Eze", "2026-03-05T10:00:00Z"),
    line("debit", "3000.00", "MTN airtime", "2026-03-06T10:00:00Z"),
    line("debit", "20000.00", "To Bisi", "2026-07-01T10:00:00Z"),
    line("debit", "999.00", "To Bisi", "2025-12-31T22:59:00Z"),
    // 23:30 UTC on 31 Dec is already the next year in Lagos.
    line("debit", "700.00", "To Bisi", "2026-12-31T23:30:00Z"),
  ];
  it("counts only that Lagos year, and only what it was given", () => {
    const r = yearReview(lines, 2026, true);
    expect(r).toMatchObject({ ok: true, year: 2026, complete: true, payments: 4, money_in: "50000.00", money_out: "35000.00", busiest_month: "2026-03" });
    expect(r.months).toEqual([{ month: "2026-03", money_in: "50000.00", money_out: "15000.00" }, { month: "2026-07", money_in: "0.00", money_out: "20000.00" }]);
    expect(r.top).toEqual({ label: "Transfers", amount: "32000.00", count: 2 });
    expect(r.biggest).toMatchObject({ amount: "20000.00", narration: "To Bisi" });
    expect(yearReview(lines, 2027, true).payments).toBe(1);
  });
  it("has nothing to say for an empty year, and says when it is not the whole year", () => {
    expect(yearReview([], 2026, true)).toMatchObject({ payments: 0, money_in: "0.00", top: null, biggest: null, busiest_month: null, months: [] });
    expect(yearReview(lines, 2026, false).complete).toBe(false);
    expect(YEAR_LINES).toBe(500);
  });
  it("is for this year, or the one before when asked, by Lagos time", () => {
    const newYear = Date.parse("2026-12-31T23:30:00Z");
    expect(reviewYear(false, newYear)).toBe(2027);
    expect(reviewYear(true, newYear)).toBe(2026);
  });
});

describe("the address a phone app opens", () => {
  const bank = "https://app.ajo.ng/bank";
  const built = { app: true, state: "ready", live_project_id: null };
  it("opens the built app only on the business's own live domain name, with the sealed address allowed inside", () => {
    expect(phoneAddress({ bank, webHost: "ajo.ng", webHostStatus: "active", product: built })).toEqual({ url: "https://ajo.ng/app", allowedHosts: ["app.ajo.ng"] });
    expect(phoneAddress({ bank: "https://usequarter.com/bank/ajo", webHost: "ajo.ng", webHostStatus: "active", product: built }).allowedHosts).toEqual(["usequarter.com"]);
  });
  it("keeps the standard app otherwise", () => {
    const same = { url: bank, allowedHosts: [] };
    expect(phoneAddress({ bank, webHost: null, webHostStatus: null, product: built })).toEqual(same);
    expect(phoneAddress({ bank, webHost: "ajo.ng", webHostStatus: "waiting", product: built })).toEqual(same);
    expect(phoneAddress({ bank, webHost: "ajo.ng", webHostStatus: "active", product: { ...built, app: false } })).toEqual(same);
    expect(phoneAddress({ bank, webHost: "ajo.ng", webHostStatus: "active", product: { ...built, state: "building" } })).toEqual(same);
    // An older version is still the one online while a rebuild runs.
    expect(phoneAddress({ bank, webHost: "ajo.ng", webHostStatus: "active", product: { ...built, live_project_id: "p1" } })).toEqual(same);
    expect(phoneAddress({ bank, webHost: "ajo.ng", webHostStatus: "active", product: null })).toEqual(same);
    expect(phoneAddress({ bank: null, webHost: "ajo.ng", webHostStatus: "active", product: built })).toEqual({ url: null, allowedHosts: [] });
  });
  it("passes the allowed address to the package only when there is one", () => {
    const base = { kind: "test" as const, paid: true, appName: "Ajo", url: "https://ajo.ng/app", bundleId: "ng.ajo.app", color: "#112233", logo: null };
    expect(packageRequest(base)).not.toHaveProperty("allowedHosts");
    expect(packageRequest({ ...base, allowedHosts: ["app.ajo.ng"] }).allowedHosts).toEqual(["app.ajo.ng"]);
  });
});

describe("what Quarter's own check is given to look at", () => {
  const setup = (o: Partial<PracticeSetup>): PracticeSetup => ({ levels: [], parts: { cards: true, crypto: false, dollars: false }, rewards: null, thrift: false, savings: false, akawo: false, ...o } as PracticeSetup);
  const signedUp = (s: PracticeSetup) => {
    const ctx = { now: "2027-01-01T12:00:00.000Z", id: () => crypto.randomUUID(), setup: s };
    let state = emptyPractice();
    for (const [fn, input] of [["signin.verify", { id: "ada@practice.example", code: PRACTICE_CODE }], ["signup.details", { details: { first_name: "Ada", last_name: "Tester", phone: "08000000000" } }], ["signup.finish", { details: { otp: PRACTICE_CODE } }], ["pin.first", { pin: PRACTICE_PIN }]] as const) state = practiceAnswer(state, fn, input as Record<string, unknown>, ctx).state;
    return { state, ctx };
  };
  const now = Date.parse("2027-01-01T12:00:00.000Z");
  it("starts a running group, a goal with money in it and a marked card, each only when switched on", () => {
    const s = setup({ thrift: true, savings: true, akawo: true }), { state, ctx } = signedUp(s);
    const seen = withSomethingToSee(state, s, now);
    const thrift = practiceAnswer(seen, "thrift.home", {}, ctx).result as any;
    expect(thrift.groups).toHaveLength(1);
    expect(thrift.groups[0].status).toBe("running");
    const savings = practiceAnswer(seen, "savings.home", {}, ctx).result as any;
    expect(savings.goals.map((g: any) => g.saved).sort()).toEqual(["30000.00", "4000.00"]);
    expect(seen.account!.naira).toBeLessThan(state.account!.naira);
  });
  it("makes nothing for a business with none of them on", () => {
    const s = setup({}), { state } = signedUp(s);
    expect(withSomethingToSee(state, s, now)).toEqual(state);
  });
});
