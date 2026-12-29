import { describe, expect, it } from "vitest";
import {
  CashbackZ, EMPTY_REFERRAL, FundInput, ProgramInput, ReferralZ, cashbackFor, cleanProgram, depositSplit, fundingState, inviteCode, inviteLink, poolIsLow,
  publicEntry, publicFunding, publicProgram, type Cashback,
} from "../quarter-rewards";
import { practiceAnswer, type PracticeAccount, type PracticeState } from "../bank-practice";

const cb = (over: Partial<Cashback> = {}): Cashback => ({ on: true, rules: { airtime: { mode: "percent", value: 2 }, bills: { mode: "flat", value: 20 }, transfers: { mode: "share", value: 50 } }, ...over });
const facts = { group: "airtime" as const, amount: 100_000, earned: 0, first: false, usedThisMonth: 0, level: 1 };

describe("deposit fee", () => {
  it("takes 1% of a bank transfer into the pool: ₦100,000 sent adds ₦99,000", () => {
    expect(depositSplit(10_000_000, { percent: 1 })).toEqual({ fee: 100_000, net: 9_900_000 });
  });
  it("is free when earnings are moved in (no rule applies)", () => {
    expect(depositSplit(5_000_000, null)).toEqual({ fee: 0, net: 5_000_000 });
  });
  it("rounds the fee up to a kobo and never takes the whole deposit", () => {
    expect(depositSplit(100_050, { percent: 1 }).fee).toBe(1001);
    expect(depositSplit(100, { flat: "50" })).toEqual({ fee: 100, net: 0 });
  });
});

describe("cashback", () => {
  it("gives a percent of the payment, a fixed amount, or a share of what the business earned", () => {
    expect(cashbackFor(cb(), facts)).toBe(2_000);
    expect(cashbackFor(cb(), { ...facts, group: "bills" })).toBe(2_000);
    expect(cashbackFor(cb(), { ...facts, group: "transfers", earned: 1_000 })).toBe(500);
  });
  it("never gives more than the business earned in share mode, even with a first-payment boost", () => {
    expect(cashbackFor(cb({ first_boost: 3 }), { ...facts, group: "transfers", earned: 1_000, first: true })).toBe(1_000);
    expect(cashbackFor(cb(), { ...facts, group: "transfers", earned: 0 })).toBe(0);
  });
  it("multiplies only a customer's first cashback", () => {
    expect(cashbackFor(cb({ first_boost: 2 }), { ...facts, first: true })).toBe(4_000);
    expect(cashbackFor(cb({ first_boost: 2 }), facts)).toBe(2_000);
  });
  it("holds to the per-payment cap and what is left of the monthly cap", () => {
    expect(cashbackFor(cb({ max_per_payment: "10" }), facts)).toBe(1_000);
    expect(cashbackFor(cb({ monthly_cap: "50" }), { ...facts, usedThisMonth: 4_500 })).toBe(500);
    expect(cashbackFor(cb({ monthly_cap: "50" }), { ...facts, usedThisMonth: 5_000 })).toBe(0);
  });
  it("gives nothing when off, for a group with no rule, below the smallest payment or level, or outside its dates", () => {
    expect(cashbackFor(cb({ on: false }), facts)).toBe(0);
    expect(cashbackFor(cb(), { ...facts, group: "data" })).toBe(0);
    expect(cashbackFor(cb({ min_payment: "2000" }), facts)).toBe(0);
    expect(cashbackFor(cb({ min_level: 2 }), facts)).toBe(0);
    expect(cashbackFor(cb({ ends_at: "2026-01-01T00:00:00Z" }), { ...facts, now: Date.parse("2026-06-01T00:00:00Z") })).toBe(0);
    expect(cashbackFor(cb({ starts_at: "2027-01-01T00:00:00Z" }), { ...facts, now: Date.parse("2026-06-01T00:00:00Z") })).toBe(0);
  });
});

describe("what a business may save", () => {
  it("refuses a percent above 20, a share above 100 and an invite reward above ₦20,000", () => {
    expect(CashbackZ.safeParse({ on: true, rules: { airtime: { mode: "percent", value: 21 } } }).success).toBe(false);
    expect(CashbackZ.safeParse({ on: true, rules: { airtime: { mode: "share", value: 101 } } }).success).toBe(false);
    expect(CashbackZ.safeParse({ on: true, rules: { airtime: { mode: "share", value: 100 } } }).success).toBe(true);
    expect(ReferralZ.safeParse({ ...EMPTY_REFERRAL, referrer: "20001" }).success).toBe(false);
  });
  it("never lets an invite be rewarded below a confirmed bank account (level 1)", () => {
    expect(ReferralZ.safeParse({ ...EMPTY_REFERRAL, min_level: 0 }).success).toBe(false);
  });
  it("refuses settings it does not know", () => {
    expect(ProgramInput.safeParse({ enabled: true, cashback: { on: false, rules: {} }, referral: EMPTY_REFERRAL, min_redeem: "100", pool: "999" }).success).toBe(false);
  });
  it("reads a missing or broken saved programme as off", () => {
    const p = cleanProgram({ enabled: true, cashback: { on: true, rules: { airtime: { mode: "percent", value: 900 } } }, referral: null });
    expect(p.cashback.on).toBe(false);
    expect(p.referral.on).toBe(false);
    expect(p.min_redeem).toBe("100.00");
    expect(publicProgram(p).on).toBe(false);
  });
  it("takes bank transfers in whole naira only, and earnings to the kobo", () => {
    expect(FundInput.safeParse({ source: "transfer", amount: "5000.50", idempotency_key: "abcdefgh" }).success).toBe(false);
    expect(FundInput.safeParse({ source: "transfer", amount: "5000", idempotency_key: "abcdefgh" }).success).toBe(true);
    expect(FundInput.safeParse({ source: "earnings", amount: "5000.50", idempotency_key: "abcdefgh" }).success).toBe(true);
  });
});

describe("what each screen is told", () => {
  const now = Date.parse("2026-12-29T12:00:00Z");
  it("shows the account to pay only while a deposit is open", () => {
    const row = { id: "f1", source: "transfer", amount: "100000", fee: "1000", net: "99000", status: "pending", account_number: "0123456789", account_name: "Quarter", expires_at: "2026-12-29T13:00:00Z" };
    expect(publicFunding(row, now)).toMatchObject({ state: "waiting", account_number: "0123456789", fee: "1000.00", net: "99000.00" });
    expect(publicFunding({ ...row, status: "settled" }, now)).toMatchObject({ state: "added", account_number: null });
    expect(fundingState({ status: "pending", expires_at: "2026-12-29T11:00:00Z" }, now)).toBe("expired");
    expect(fundingState({ status: "review" }, now)).toBe("checking");
  });
  it("names a reward's state: on the way, ready, being processed, moved, taken back", () => {
    const e = { id: "e1", kind: "cashback", amount: "20", status: "earned", available_at: "2026-12-29T11:00:00Z", details: { group: "airtime", reference: "QTR-1" } };
    expect(publicEntry(e, now)).toMatchObject({ state: "available", title: "Cashback · Airtime", reference: "QTR-1", amount: "20.00" });
    expect(publicEntry({ ...e, available_at: "2026-12-30T11:00:00Z" }, now).state).toBe("waiting");
    expect(publicEntry({ ...e, status: "redeemed" }, now, true).state).toBe("moving");
    expect(publicEntry({ ...e, status: "redeemed" }, now).state).toBe("moved");
    expect(publicEntry({ ...e, status: "reversed" }, now).state).toBe("taken_back");
  });
  it("accepts only well-formed invite codes and builds the link on the bank's own address", () => {
    expect(inviteCode(" abc2345 ")).toBe("ABC2345");
    expect(inviteCode("abc")).toBeNull();
    expect(inviteCode("ABC-234")).toBeNull();
    expect(inviteLink("https://usequarter.com/bank/monex/", "ABC2345")).toBe("https://usequarter.com/bank/monex?ref=ABC2345");
  });
  it("calls a pool low only while rewards are on and it is under the owner's line", () => {
    expect(poolIsLow(1_500, 2_000, true)).toBe(true);
    expect(poolIsLow(1_500, 2_000, false)).toBe(false);
    expect(poolIsLow(2_000, 2_000, true)).toBe(false);
  });
});

describe("practice mode", () => {
  const setup = { levels: [{ level: 1, name: "Starter", unlocks: [], limits: { single_transfer: "50000", daily_transfer: "300000", max_balance: "300000", currency: "ngn" }, requires: [] }], parts: { cards: false, crypto: false, dollars: false },
    rewards: publicProgram(cleanProgram({ enabled: true, cashback: { on: true, rules: { airtime: { mode: "percent", value: 2 } } }, referral: { ...EMPTY_REFERRAL, on: true }, min_redeem: "10" })) };
  const account: PracticeAccount = { email: "ada@example.com", first: "Ada", last: "Tester", phone: "", username: null, signedIn: true, pin: "1234", firstPin: false, level: 1, naira: 10_000, activity: [], cards: [], cardProfile: false, crypto: { open: false, coins: {}, auto: false }, dollars: { state: "none", balance: 0 }, messages: [], keys: [], quotes: {} };
  const ctx = { now: "2026-12-29T12:00:00Z", id: () => "id-1", setup };
  const start: PracticeState = { v: 1, pending: null, account };

  it("earns the business's own cashback on a practice bill and moves it to the practice balance", () => {
    const paid = practiceAnswer(start, "bills.pay", { kind: "airtime", amount: 1000, pin: "1234", key: "key-00001" }, ctx);
    const home = practiceAnswer(paid.state, "rewards.home", {}, ctx).result as any;
    expect(home.balance.available).toBe("20.00");
    expect(home.can_move).toBe(true);
    expect(home.invite.code).toBe("PRACTICE");
    const moved = practiceAnswer(paid.state, "rewards.move", { key: "key-00002" }, ctx);
    expect((moved.result as any).amount).toBe("20.00");
    expect(moved.state.account?.naira).toBe(9_020);
    expect((practiceAnswer(moved.state, "rewards.home", {}, ctx).result as any).balance.available).toBe("0.00");
  });
  it("does not move rewards below the business's minimum", () => {
    expect((practiceAnswer(start, "rewards.move", { key: "key-00003" }, ctx).result as any).ok).toBe(false);
  });
  it("shows no rewards when the business has none switched on", () => {
    expect((practiceAnswer(start, "rewards.home", {}, { ...ctx, setup: { ...setup, rewards: null } }).result as any).ok).toBe(false);
  });
});
