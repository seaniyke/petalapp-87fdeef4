import { describe, expect, it } from "vitest";
import { applyConversionMarkup, fromUnits, markupRate, ruleFor } from "@/server/rails/economics";

describe("crypto buy/sell markup (2%)", () => {
  it("defaults to 2% (200 bps)", () => {
    expect(ruleFor("conversion", {}).spread_bps).toBe(200);
  });
  it("buyers pay the Quidax rate plus 2%", () => {
    expect(fromUnits(markupRate("1449.00", "buy", 200), 2)).toBe("1477.98");
  });
  it("sellers receive the Quidax rate minus 2%", () => {
    expect(fromUnits(markupRate("1449.00", "sell", 200), 2)).toBe("1420.02");
  });
  it("buying crypto with NGN: coins at rate +2%", () => {
    // ₦1,449,000 at 1449/USDT = 1000 USDT from Quidax; at 1477.98 the customer gets 980.3921...
    const { customerReceives, spread } = applyConversionMarkup("1000", "ngn", 200);
    expect(fromUnits(customerReceives, 6)).toBe("980.392157");
    expect(fromUnits(spread, 6)).toBe("19.607843");
  });
  it("selling crypto for NGN: rate −2%", () => {
    const { customerReceives, spread } = applyConversionMarkup("1449000", "usdt", 200);
    expect(fromUnits(customerReceives, 2)).toBe("1420020.00");
    expect(fromUnits(spread, 2)).toBe("28980.00");
  });
});
