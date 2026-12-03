import { describe, expect, it } from "vitest";
import { DEFAULT_SCHEDULE, computeFee, splitFee, toUnits } from "../rails/economics";

describe("bill payment fees follow the partner revenue share", () => {
  it("a ₦100 bill fee splits 80% partner / 20% platform", () => {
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

describe("agreed bill fees (3 Dec 2026)", () => {
  it("airtime and data are free; cable TV and electricity cost ₦100", () => {
    expect(computeFee("1000", DEFAULT_SCHEDULE.vas_airtime!)).toBe(0n);
    expect(computeFee("1000", DEFAULT_SCHEDULE.vas_data!)).toBe(0n);
    expect(computeFee("9000", DEFAULT_SCHEDULE.vas_cable_tv!)).toBe(toUnits("100"));
    expect(computeFee("5000", DEFAULT_SCHEDULE.vas_utility!)).toBe(toUnits("100"));
  });
});
