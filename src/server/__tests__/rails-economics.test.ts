import { describe, expect, it } from "vitest";
import { applySpread, computeFee, fromUnits, ruleFor, splitFee, tierSplit, customerStatus } from "@/server/rails/economics";

describe("rails economics", () => {
  const bt = ruleFor("bank_transfer", {});
  it.each([
    ["1", "15.00", "5.00", "10.00"], ["4999", "15.00", "5.00", "10.00"], ["4999.99", "15.00", "5.00", "10.00"],
    ["5000", "25.00", "10.00", "15.00"], ["19999", "25.00", "10.00", "15.00"],
    ["20000", "50.00", "20.00", "30.00"], ["999999", "50.00", "20.00", "30.00"],
    ["1000000", "100.00", "50.00", "50.00"], ["50000000", "100.00", "50.00", "50.00"],
  ])("bank transfer of N%s: fee %s, Monex %s, platform %s", (amt, fee, monex, platform) => {
    expect(fromUnits(computeFee(amt, bt), 2)).toBe(fee);
    expect(tierSplit(amt, bt)).toEqual({ fee, partner_share: monex, platform_share: platform });
  });
  it("allocates Monex 80% and platform 20% of a banking fee", () => {
    expect(splitFee(computeFee("0", { flat: "25" }), 80)).toEqual({
      fee: "25.00", partner_share: "20.00", platform_share: "5.00",
    });
  });
  it("allocates Monex 80% and platform 20% of a crypto spread", () => {
    const { spread } = applySpread("1000", 100);
    expect(splitFee(spread, 80, 6)).toEqual({
      fee: "10.000000", partner_share: "8.000000", platform_share: "2.000000",
    });
  });
  it("percent fee is capped", () => {
    expect(fromUnits(computeFee("100000", { percent: 0.5, cap: "300" }), 2)).toBe("300.00");
    expect(fromUnits(computeFee("10000", { percent: 0.5, cap: "300" }), 2)).toBe("50.00");
  });
  it("min fee applies", () => {
    expect(fromUnits(computeFee("100", { percent: 1, min: "10" }), 2)).toBe("10.00");
  });
  it("partner schedule overrides default per operation", () => {
    expect(ruleFor("bank_transfer", { bank_transfer: { flat: "50" } }).flat).toBe("50");
    expect(ruleFor("bank_transfer", {}).flat).toBeUndefined();
  });
  it("splits fee by revenue share and parts sum to fee", () => {
    const s = splitFee(computeFee("0", { flat: "25" }), 40);
    expect(s).toEqual({ fee: "25.00", partner_share: "10.00", platform_share: "15.00" });
  });
  it("revenue share is clamped to 0..100", () => {
    expect(splitFee(computeFee("0", { flat: "10" }), 150).platform_share).toBe("0.00");
  });
  it("spread of 100 bps takes 1% of the received amount", () => {
    const { customerReceives, spread } = applySpread("1000", 100);
    expect(fromUnits(spread, 6)).toBe("10.000000");
    expect(fromUnits(customerReceives, 6)).toBe("990.000000");
  });
});

describe("customerStatus (opt-in crypto)", () => {
  it("banking-only customer with a bank account is active", () => expect(customerStatus(true, false, false)).toBe("active"));
  it("banking-only customer without a bank account is pending", () => expect(customerStatus(false, false, false)).toBe("pending"));
  it("customer who wanted crypto but only got banking is partial", () => expect(customerStatus(true, true, false)).toBe("partial"));
  it("both products open is active", () => expect(customerStatus(true, true, true)).toBe("active"));
});
