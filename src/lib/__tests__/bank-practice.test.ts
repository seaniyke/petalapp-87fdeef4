import { describe, expect, it } from "vitest";
import { PRACTICE_CARD_FEE_NGN, PRACTICE_CODE, PRACTICE_START_NGN, PRACTICE_TOPUP_NGN, emptyPractice, practiceAnswer, practiceTransferFee, practiceWallet, readPractice, type PracticeCtx, type PracticeState } from "../bank-practice";

const limits = (single: string | null) => ({ single_transfer: single, daily_transfer: null, max_balance: null, currency: "ngn" });
let n = 0;
const ctx: PracticeCtx = { now: "2026-12-27T12:00:00.000Z", id: () => `id${(n += 1)}`, setup: { parts: { cards: true, crypto: true, dollars: true }, levels: [{ level: 1, name: "Starter", unlocks: [], limits: limits("50000"), requires: ["bvn_or_nin"] }, { level: 2, name: "Verified", unlocks: [], limits: limits("100000"), requires: ["id_document_and_selfie"] }] } };
const run = (s: PracticeState, fn: string, input: Record<string, unknown> = {}) => practiceAnswer(s, fn, input, ctx);
const ok = (r: unknown) => (r as { ok?: boolean }).ok === true;

/** A practice customer who has opened an account and chosen the PIN 1234. */
function opened(): PracticeState {
  let s = run(emptyPractice(), "signin.verify", { id: "ada@example.com", code: PRACTICE_CODE }).state;
  s = run(s, "signup.details", { details: { first_name: "Ada", last_name: "Okafor", phone: "08031234567", id_type: "BVN", number: "12345678901" } }).state;
  s = run(s, "signup.finish", { details: { number: "12345678901", otp: PRACTICE_CODE } }).state;
  return run(s, "pin.first", { pin: "1234" }).state;
}

describe("practice mode for a testing business's app", () => {
  it("opens an account only with the practice code and starts it with practice money", () => {
    expect(ok(run(emptyPractice(), "signin.verify", { id: "ada@example.com", code: "000000" }).result)).toBe(false);
    const s = opened();
    expect(s.account?.naira).toBe(PRACTICE_START_NGN);
    expect(s.account?.pin).toBe("1234");
    expect(s.account?.firstPin).toBe(false);
  });

  it("signs the same practice customer back in after signing out", () => {
    const out = run(opened(), "signout").state;
    expect(out.account?.signedIn).toBe(false);
    const back = run(out, "signin.verify", { id: "ada@example.com", code: PRACTICE_CODE });
    expect(back.result).toEqual({ ok: true, signup: null });
    expect(back.state.account?.signedIn).toBe(true);
  });

  it("never shows an account number, card number or address that could receive real money", () => {
    const s = opened(), site = { id: "p", name: "Shop", color: null, on_color: null, logo: null };
    expect(practiceWallet(s.account!, site, ctx.setup).account.account_number).toBe("0000000000");
    expect(ok(run(s, "crypto.address", { coin: "usdt" }).result)).toBe(false);
    const withDollars = run(s, "dollars.apply").state;
    expect((run(withDollars, "dollars.home").result as { details: { routes: unknown[]; number: unknown } }).details).toMatchObject({ routes: [], number: null });
    const carded = run(s, "cards.naira", { pin: "1234", key: "k-card" }).state;
    const secret = run(carded, "cards.secret", { card_id: carded.account!.cards[0]!.id, pin: "1234" }).result as { number: string; cvv: string };
    expect(secret.number.startsWith("000000000000")).toBe(true);
    expect(secret.cvv).toBe("000");
  });

  it("sends a transfer once: the amount plus its fee leaves, a wrong PIN moves nothing, and a repeat is not charged twice", () => {
    const s = opened(), payment = { bank_code: "000013", account_number: "0123456789", amount: "10000", key: "k1" };
    const wrong = run(s, "transfer.send", { payment: { ...payment, pin: "9999" } });
    expect(ok(wrong.result)).toBe(false);
    expect(wrong.state.account?.naira).toBe(PRACTICE_START_NGN);
    const sent = run(s, "transfer.send", { payment: { ...payment, pin: "1234" } });
    expect(sent.result).toEqual({ ok: true, status: "successful" });
    expect(sent.state.account?.naira).toBe(PRACTICE_START_NGN - 10_000 - practiceTransferFee(10_000));
    const again = run(sent.state, "transfer.send", { payment: { ...payment, pin: "1234" } });
    expect(again.state.account?.naira).toBe(sent.state.account?.naira);
  });

  it("refuses a transfer above the level's own limit and above the balance", () => {
    const s = opened();
    expect(ok(run(s, "transfer.preview", { payment: { account_number: "0123456789", amount: "60000" } }).result)).toBe(false);
    const up = run(s, "upgrade").state;
    expect(up.account?.level).toBe(2);
    expect(ok(run(up, "transfer.preview", { payment: { account_number: "0123456789", amount: "60000" } }).result)).toBe(true);
    const more = run(up, "transfer.preview", { payment: { account_number: "0123456789", amount: "100000" } });
    expect(ok(more.result)).toBe(true);
    const poor: PracticeState = { ...up, account: { ...up.account!, naira: 500 } };
    expect(ok(run(poor, "transfer.preview", { payment: { account_number: "0123456789", amount: "1000" } }).result)).toBe(false);
  });

  it("pays a bill from the balance and adds practice money on request", () => {
    const paid = run(opened(), "bills.pay", { kind: "airtime", category_id: "airtime:MTN", amount: "1000", phone: "08031234567", pin: "1234", key: "k2" });
    expect(ok(paid.result)).toBe(true);
    expect(paid.state.account?.naira).toBe(PRACTICE_START_NGN - 1000);
    expect(run(paid.state, "topup").state.account?.naira).toBe(PRACTICE_START_NGN - 1000 + PRACTICE_TOPUP_NGN);
  });

  it("charges the card price once and gives one naira card", () => {
    const first = run(opened(), "cards.naira", { pin: "1234", key: "k3" });
    const second = run(first.state, "cards.naira", { pin: "1234", key: "k4" });
    expect(second.state.account?.cards).toHaveLength(1);
    expect(second.state.account?.naira).toBe(PRACTICE_START_NGN - PRACTICE_CARD_FEE_NGN);
  });

  it("buys and sells crypto at the shown prices without creating money", () => {
    const s = run(opened(), "crypto.open").state;
    const quote = run(s, "crypto.buy_quote", { coin: "usdt", amount: "16200" }).result as { get: string; rate: string };
    expect(quote.get).toBe("10");
    const bought = run(s, "crypto.buy", { coin: "usdt", amount: "16200", rate: quote.rate, pin: "1234", key: "k5" }).state;
    expect(bought.account?.naira).toBe(PRACTICE_START_NGN - 16_200);
    expect(bought.account?.crypto.coins["usdt"]).toBe(160);
    expect(ok(run(bought, "crypto.sell_quote", { coin: "usdt", amount: "161" }).result)).toBe(false);
    const sold = run(bought, "crypto.sell", { coin: "usdt", amount: "10", rate: "1580", pin: "1234", key: "k6" }).state;
    expect(sold.account?.naira).toBe(PRACTICE_START_NGN - 16_200 + 15_800);
    expect(sold.account?.crypto.coins["usdt"]).toBe(150);
  });

  it("starts fresh from anything that is not a saved practice state", () => {
    expect(readPractice("{broken")).toEqual(emptyPractice());
    expect(readPractice(JSON.stringify({ v: 2, account: {} }))).toEqual(emptyPractice());
    const s = opened();
    expect(readPractice(JSON.stringify(s)).account?.email).toBe("ada@example.com");
  });

  it("pages the practice history thirty at a time, newest first", () => {
    let s = opened();
    for (let i = 0; i < 34; i += 1) s = run(s, "topup").state;
    const first = run(s, "activity.list", { page: 0 }).result as { lines: unknown[]; more: boolean };
    expect(first.lines).toHaveLength(30);
    expect(first.more).toBe(true);
    const second = run(s, "activity.list", { page: 1 }).result as { lines: { narration: string }[]; more: boolean };
    expect(second.lines).toHaveLength(5);
    expect(second.more).toBe(false);
  });
});

describe("practice airtime minimum", () => {
  it.each(["50", "64", "99.99"])("refuses %s without taking money", (amount) => {
    const s = opened();
    const r = run(s, "bills.pay", { kind: "airtime", amount, pin: "1234", key: "minimum" });
    expect(ok(r.result)).toBe(false);
    expect(r.state.account?.naira).toBe(s.account?.naira);
  });
  it("allows ₦100 and takes it only once", () => {
    const input = { kind: "airtime", amount: "100", pin: "1234", key: "minimum" };
    const r = run(opened(), "bills.pay", input);
    expect(ok(r.result)).toBe(true);
    expect(r.state.account?.naira).toBe(PRACTICE_START_NGN - 100);
    expect(run(r.state, "bills.pay", input).state.account?.naira).toBe(PRACTICE_START_NGN - 100);
  });
});
