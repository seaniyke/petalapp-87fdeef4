import { describe, expect, it } from "vitest";
import { CREDIT_LOW_USD, creditLevel, creditNoticeKey, creditReceiptKey, nairaText, noticeDue, noticeFigures } from "../rails/credit-alert";

describe("Quarter credit notices", () => {
  it("warns under 10 credits and says used up at zero or below", () => {
    expect(CREDIT_LOW_USD).toBe(1);
    expect(creditLevel("2.00")).toBe(null);
    expect(creditLevel("1.00")).toBe(null);
    expect(creditLevel("0.99")).toBe("low");
    expect(creditLevel("0.01")).toBe("low");
    expect(creditLevel("0")).toBe("out");
    expect(creditLevel("-0.32")).toBe("out");
    expect(creditLevel(null)).toBe(null);
    expect(creditLevel("not a number")).toBe(null);
  });

  it("sends each notice once per dip, and never 'low' after 'used up'", () => {
    expect(noticeDue("low", { low: false, out: false })).toBe(true);
    expect(noticeDue("low", { low: true, out: false })).toBe(false);
    expect(noticeDue("out", { low: true, out: false })).toBe(true);
    expect(noticeDue("out", { low: true, out: true })).toBe(false);
    expect(noticeDue("low", { low: false, out: true })).toBe(false);
  });

  it("re-arms after credit is added: a new adding line is a new dip", () => {
    expect(creditNoticeKey("low", "p1", "line-a")).not.toBe(creditNoticeKey("low", "p1", "line-b"));
    expect(creditNoticeKey("low", "p1", "line-a")).not.toBe(creditNoticeKey("out", "p1", "line-a"));
    expect(creditReceiptKey("t1")).toBe("quarter-credit-topup-t1");
  });

  it("shows figures in credits (10 to the dollar) and naira with two decimals", () => {
    expect(noticeFigures("0.84")).toEqual({ left: "8.40", owed: "0" });
    expect(noticeFigures("-0.32")).toEqual({ left: "0", owed: "3.20" });
    expect(nairaText("76400")).toBe("₦76,400.00");
  });
});
