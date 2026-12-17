import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEDULE, computeFee, splitFee, toUnits, vasCommissionSplit, vasDiscount } from "../rails/economics";

describe("bill payment fees follow the partner revenue share", () => {
  it("the default revenue share splits a fee 80% partner / 20% platform", () => {
    const s = splitFee(toUnits("100"), 80, 2);
    expect(s).toEqual({ fee: "100.00", partner_share: "80.00", platform_share: "20.00" });
  });
  it("every bill payment type has a fee rule", () => {
    for (const op of ["vas_airtime", "vas_data", "vas_cable_tv", "vas_utility"] as const) {
      expect(DEFAULT_SCHEDULE[op]).toBeDefined();
      expect(computeFee("5000", { flat: "50" })).toBe(toUnits("50"));
    }
  });
});

describe("agreed bill fees (17 Dec 2026)", () => {
  it("airtime and data are free; cable TV and electricity cost ₦50", () => {
    expect(computeFee("1000", DEFAULT_SCHEDULE.vas_airtime!)).toBe(0n);
    expect(computeFee("1000", DEFAULT_SCHEDULE.vas_data!)).toBe(0n);
    expect(computeFee("9000", DEFAULT_SCHEDULE.vas_cable_tv!)).toBe(toUnits("50"));
    expect(computeFee("5000", DEFAULT_SCHEDULE.vas_utility!)).toBe(toUnits("50"));
  });
});

describe("bill splits and Safe Haven commissions (3 Dec 2026)", () => {
  it("the ₦50 cable TV and electricity fee is all Quarter's, whatever the revenue share", () => {
    for (const op of ["vas_cable_tv", "vas_utility"] as const) {
      const rule = DEFAULT_SCHEDULE[op]!;
      expect(splitFee(computeFee("5000", rule), rule.partner_pct ?? 80, 2)).toEqual({ fee: "50.00", partner_share: "0.00", platform_share: "50.00" });
    }
  });
  it("airtime commission is shared 50/50 with the partner", () => {
    expect(vasCommissionSplit("vas_airtime", toUnits("30"))).toEqual({ fee: "30.00", partner_share: "15.00", platform_share: "15.00" });
  });
  it("data commission is shared 50/50 with the partner, like airtime (17 Dec 2026)", () => {
    expect(vasCommissionSplit("vas_data", toUnits("40"))).toEqual({ fee: "40.00", partner_share: "20.00", platform_share: "20.00" });
  });
  it("cable TV and electricity commissions stay 100% platform", () => {
    for (const op of ["vas_cable_tv", "vas_utility"] as const) {
      expect(vasCommissionSplit(op, toUnits("40"))).toEqual({ fee: "40.00", partner_share: "0.00", platform_share: "40.00" });
    }
  });
});

describe("customers pay full value; Safe Haven discount is ours to share (4 Dec 2026)", () => {
  it("₦1,000 airtime debited at ₦980 leaves a ₦20 discount, split ₦10 / ₦10", () => {
    const d = vasDiscount("1000", 980);
    expect(d).toBe(toUnits("20"));
    expect(vasCommissionSplit("vas_airtime", d)).toEqual({ fee: "20.00", partner_share: "10.00", platform_share: "10.00" });
  });
  it("electricity discount stays 100% platform", () => {
    expect(vasCommissionSplit("vas_utility", vasDiscount("5000", "4950"))).toEqual({ fee: "50.00", partner_share: "0.00", platform_share: "50.00" });
  });
  it("no discount when Safe Haven debits the full amount or reports nothing", () => {
    expect(vasDiscount("1000", 1000)).toBe(0n);
    expect(vasDiscount("1000", undefined)).toBe(0n);
  });
});

describe("real Glo airtime purchase (4 Dec 2026)", () => {
  it("₦100 airtime debited at ₦97 collects ₦3 more, split ₦1.50 / ₦1.50", () => {
    const d = vasDiscount("100", 97);
    expect(d).toBe(toUnits("3"));
    expect(vasCommissionSplit("vas_airtime", d)).toEqual({ fee: "3.00", partner_share: "1.50", platform_share: "1.50" });
  });
});
