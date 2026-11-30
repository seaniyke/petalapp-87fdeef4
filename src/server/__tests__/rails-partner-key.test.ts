import { describe, expect, it } from "vitest";
import { validPartnerKey } from "../rails/partner-key";

describe("Rails partner credential formats", () => {
  it("accepts a secure-form 48-character credential", () => {
    expect(validPartnerKey("A".repeat(48))).toBe(true);
  });
  it("retains existing production credentials", () => {
    expect(validPartnerKey(`rk_live_${"A".repeat(40)}`)).toBe(true);
  });
  it("rejects short, whitespace and unbounded credentials", () => {
    expect(validPartnerKey("A".repeat(47))).toBe(false);
    expect(validPartnerKey("A".repeat(129))).toBe(false);
    expect(validPartnerKey(`${"A".repeat(48)} `)).toBe(false);
  });
});