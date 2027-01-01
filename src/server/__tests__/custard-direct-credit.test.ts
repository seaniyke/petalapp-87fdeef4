import { describe, expect, it } from "vitest";
import { BalanceInput, RefundInput, SpendInput, creditAnswer, isCreditAction, outcome, spendableCents } from "../rails/custard-credit";
import { creditLine, supportCharge } from "../rails/partner-credit";
import { platformRules, ruleFor, type FeeRule } from "../rails/economics";
import { scheduleFromRows } from "../rails/pricing.server";

const rule = { flat: "0", cost_markup_pct: 50 } as unknown as FeeRule;
const atCost = { flat: "0" } as unknown as FeeRule;
const WS = "5fc26afd-d92e-4be3-b57b-4039c345d40c";

describe("one credit: Custard AI spends from Quarter's balance", () => {
  it("charges provider cost plus 10% for everyone, with the same fallback and stored rule", () => {
    const stored = platformRules(scheduleFromRows([{ operation: "support_resolution", rule: { flat: "0", cost_markup_pct: 10, free_per_month: 5 } }]));
    for (const schedule of [null, stored]) {
      const current = ruleFor("support_resolution", schedule);
      expect(supportCharge(100, "USD", current)).toBe("1.1000");
      expect(supportCharge(1, "USD", current)).toBe("0.0110");
      expect(creditAnswer(20, current).available_cents).toBe(1818);
    }
  });
  it("offers only balance, spend and refund", () => {
    expect(["balance", "spend", "refund"].every(isCreditAction)).toBe(true);
    expect(isCreditAction("topup")).toBe(false);
  });
  it("tells Custard AI nothing is left when the business owes", () => {
    expect(spendableCents(-17.33, rule)).toBe(0);
    expect(creditAnswer(-17.33, rule)).toEqual({ currency: "USD", available_cents: 0, credits: "-173.30" });
    expect(spendableCents(0, rule)).toBe(0);
  });
  it("never offers more than the balance covers after Quarter's rule", () => {
    for (const bal of [0.01, 1, 2, 7.5, 10.5, 33.3333, 199.99]) {
      for (const r of [rule, atCost]) {
        const cents = spendableCents(bal, r);
        if (cents > 0) expect(Number(supportCharge(cents, "USD", r))).toBeLessThanOrEqual(bal + 1e-9);
        expect(Number(supportCharge(cents + 1, "USD", r))).toBeGreaterThan(bal);
      }
    }
    expect(spendableCents(10.5, rule)).toBe(700);
    expect(spendableCents(10.5, atCost)).toBe(1050);
  });
  it("accepts a named charge in whole cents and refuses anything else", () => {
    const ok = { workspace_id: WS, reference: "use_2026-12-29_0001", amount_cents: 12 };
    expect(SpendInput.safeParse(ok).success).toBe(true);
    expect(SpendInput.safeParse({ ...ok, currency: "USD", what: "voice" }).success).toBe(true);
    expect(SpendInput.safeParse({ ...ok, amount_cents: 0 }).success).toBe(false);
    expect(SpendInput.safeParse({ ...ok, amount_cents: 1.5 }).success).toBe(false);
    expect(SpendInput.safeParse({ ...ok, amount_cents: -5 }).success).toBe(false);
    expect(SpendInput.safeParse({ ...ok, currency: "NGN" }).success).toBe(false);
    expect(SpendInput.safeParse({ ...ok, reference: "x" }).success).toBe(false);
    expect(SpendInput.safeParse({ ...ok, workspace_id: "keshpay" }).success).toBe(false);
    expect(RefundInput.safeParse(ok).success).toBe(true);
    expect(BalanceInput.safeParse({ workspace_id: WS }).success).toBe(true);
  });
  it("calls a charge done only when it was taken", () => {
    expect(outcome("spent")).toEqual({ status: 200, ok: true });
    expect(outcome("replayed")).toEqual({ status: 200, ok: true });
    expect(outcome("insufficient")).toEqual({ status: 402, ok: false, error: "insufficient_credit" });
    expect(outcome("conflict").ok).toBe(false);
    expect(outcome("too_much").ok).toBe(false);
    expect(outcome("unknown").status).toBe(404);
    expect(outcome(undefined)).toEqual({ status: 503, ok: false, error: "unavailable" });
  });
  it("shows a returned charge as credit coming back", () => {
    expect(creditLine({ id: "1", kind: "support", amount_usd: "0.1500" })).toMatchObject({ added: true, label: "Assistant, returned", amount: "1.50" });
    expect(creditLine({ id: "2", kind: "support", amount_usd: "-0.1500" })).toMatchObject({ added: false, label: "Assistant" });
  });
});
