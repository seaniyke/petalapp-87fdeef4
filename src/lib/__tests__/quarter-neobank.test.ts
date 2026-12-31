import { describe, expect, it } from "vitest";
import { categorizeLine, initialsOf, lagosMonthKey, summarizeSpending, wantsNeobank } from "../quarter-neobank";
import { archetype, includedLine } from "../quarter-archetypes";
import { leadOf } from "../quarter-thrift";
import { emptyPractice, practiceAnswer, type PracticeCtx, type PracticeSetup } from "../bank-practice";

const setup: PracticeSetup = {
  levels: [{ level: 1, name: "Starter", unlocks: ["bank_account", "bank_transfer", "bill_payments"], limits: { single_transfer: "500000", daily_transfer: "1000000", max_balance: null, currency: "NGN" }, requires: [] }],
  parts: { cards: true, crypto: false, dollars: false },
  lead: "wallet",
};
const ctx = (): PracticeCtx => ({ now: "2026-12-31T10:00:00.000Z", id: (() => { let n = 0; return () => `00000000-0000-4000-8000-0000000010${String(++n).padStart(2, "0")}`; })(), setup });

describe("quarter-neobank", () => {
  it("identifies digital bank briefs and marks wallet archetype built", () => {
    expect(wantsNeobank("I want to launch a digital bank under my brand")).toBe(true);
    expect(wantsNeobank("A neobank for young professionals")).toBe(true);
    expect(wantsNeobank("A bakery storefront")).toBe(false);
    expect(archetype("wallet")?.built).toBe(true);
    expect(leadOf({ product_type: "wallet" })).toBe("wallet");
    expect(includedLine({ product_type: "wallet" })).toContain("saved recipients");
    expect(includedLine({ product_type: "wallet" })).toContain("spending summary");
  });

  it("categorizes outgoing payments deterministically", () => {
    expect(categorizeLine({ narration: "MTN Airtime", type: "Bill" })).toBe("bills");
    expect(categorizeLine({ narration: "Naira card", type: "Card" })).toBe("cards");
    expect(categorizeLine({ narration: "Buy USDT" })).toBe("crypto");
    expect(categorizeLine({ narration: "Ajo group contribution" })).toBe("savings");
    expect(categorizeLine({ narration: "To Chidi Eze", type: "Transfer" })).toBe("transfers");
    expect(categorizeLine({ narration: "To Emeka Nwosu" })).toBe("transfers");
    expect(categorizeLine({ narration: "Coffee shop" })).toBe("other");
  });

  it("summarizes current Lagos month money in, money out and categories", () => {
    const now = Date.parse("2026-12-31T10:00:00.000Z");
    expect(lagosMonthKey("2026-12-31T23:30:00.000Z")).toBe("2027-01"); // UTC+1 crosses midnight into Jan 2027
    const sum = summarizeSpending([
      { direction: "credit", amount: "200000.00", narration: "Salary", at: "2026-12-05T09:00:00.000Z" },
      { direction: "debit", amount: "60000.00", narration: "To Chidi Eze", type: "Transfer", at: "2026-12-10T12:00:00.000Z" },
      { direction: "debit", amount: "20000.00", narration: "MTN Data", at: "2026-12-12T12:00:00.000Z" },
      { direction: "debit", amount: "20000.00", narration: "Ikeja Electric", at: "2026-12-15T12:00:00.000Z" },
      { direction: "debit", amount: "99999.00", narration: "Old transfer", at: "2026-11-20T12:00:00.000Z" },
    ], now);
    expect(sum.monthKey).toBe("2026-12");
    expect(sum.moneyIn).toBe(200000);
    expect(sum.moneyOut).toBe(100000);
    expect(sum.net).toBe(100000);
    expect(sum.categories[0]).toMatchObject({ key: "transfers", amount: 60000, pct: 60 });
    expect(sum.categories[1]).toMatchObject({ key: "bills", amount: 40000, count: 2, pct: 40 });
    expect(initialsOf("Chidi Eze")).toBe("CE");
  });

  it("saves and removes recipients in practice mode", () => {
    const c = ctx();
    let s = practiceAnswer(emptyPractice(), "signin.verify", { id: "ada@example.com", code: "123456" }, c).state;
    s = practiceAnswer(s, "signup.details", { details: { first_name: "Ada", last_name: "Obi", phone: "08012345678" } }, c).state;
    s = practiceAnswer(s, "signup.finish", { details: { otp: "123456" } }, c).state;
    s = practiceAnswer(s, "pin.first", { pin: "1234" }, c).state;

    const before = practiceAnswer(s, "beneficiaries.list", {}, c);
    const initial = (before.result as { items: { id: string }[] }).items;
    expect(initial.length).toBe(2);

    const sent = practiceAnswer(before.state, "transfer.send", {
      payment: { bank_code: "000015", bank_name: "Zenith Bank", account_number: "2233445566", account_name: "Tunde Okoro", amount: "5000", pin: "1234", key: "k_0123456789abcdef" },
    }, c);
    expect((sent.result as { ok: boolean }).ok).toBe(true);

    const after = practiceAnswer(sent.state, "beneficiaries.list", {}, c);
    const list = (after.result as { items: { id: string; account_name: string; bank_name: string }[] }).items;
    expect(list[0]).toMatchObject({ account_name: "Tunde Okoro", bank_name: "Zenith Bank" });

    const removed = practiceAnswer(after.state, "beneficiaries.remove", { id: list[0]!.id }, c);
    const final = (practiceAnswer(removed.state, "beneficiaries.list", {}, c).result as { items: { id: string }[] }).items;
    expect(final.length).toBe(2);
  });
});