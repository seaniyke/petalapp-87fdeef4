import { describe, expect, it } from "vitest";
import { conversionSplit, ruleFor, toUnits, usdtFeeIn } from "@/server/rails/economics";

describe("crypto conversion revenue (3 Dec 2026; flat fee removed 16 Dec 2026)", () => {
  it("charges no flat fee per buy/sell by default", () => {
    expect(ruleFor("conversion", {}).usdt_fee).toBe("0");
  });
  it("when the owner sets a flat fee again: 2% spread is 100% platform; Monex gets 80% of the flat fee only", () => {
    const s = conversionSplit(toUnits("19.607843"), toUnits("1"), 80, 6);
    expect(s.partner_share).toBe("0.800000");
    expect(s.platform_share).toBe("19.807843");
    expect(s.fee).toBe("20.607843");
  });
  it("selling for NGN: 1 USDT fee converted at the USDT price, spread all platform", () => {
    const flat = usdtFeeIn("ngn", "1", "1449");
    const s = conversionSplit(toUnits("28980"), flat, 80, 2);
    expect(s.partner_share).toBe("1159.20");
    expect(s.platform_share).toBe("29269.80");
  });
  it("with no flat fee the partner gets nothing from the spread", () => {
    expect(conversionSplit(toUnits("28980"), 0n, 80, 2).partner_share).toBe("0.00");
  });
});
