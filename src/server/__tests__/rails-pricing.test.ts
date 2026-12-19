import { describe, expect, it } from "vitest";
import { computeFee, effectiveSchedule, fromUnits, isPlatformOnly, platformRules, ruleFor, splitFee, toUnits, usdCustomerRate, usdSpreadBps, vasCommissionSplit, FeeRuleZ } from "../rails/economics";
import { scheduleFromRows } from "../rails/pricing.server";
import { payoutCost, publicCash, publicSettlement, sameAccountName, PayoutInput } from "../rails/partner-wallet";

const naira = (u: bigint) => fromUnits(u, 2);

describe("Quarter prices (16 Dec 2026)", () => {
  it("wallet deposits cost a flat 100 naira regardless of deposit size (19 Dec 2026)", () => {
    const stored = platformRules(scheduleFromRows([{ operation: "wallet_funding", rule: { flat: "100", partner_pct: 0 } }]));
    for (const schedule of [null, stored]) {
      for (const amount of ["500", "50000", "100000"]) {
        expect(naira(computeFee(amount, ruleFor("wallet_funding", schedule)))).toBe("100.00");
      }
    }
    expect(computeFee("50000", ruleFor("wallet_transfer", null))).toBe(0n);
  });
  it("a naira card costs 500 from Quarter, all of it Quarter's (17 Dec 2026)", () => {
    const rule = ruleFor("card_issuance", null);
    const fee = computeFee("0", rule);
    expect(splitFee(fee, rule.partner_pct ?? 80)).toEqual({ fee: "500.00", partner_share: "0.00", platform_share: "500.00" });
  });
  it("a dollar card costs $3", () => {
    expect(naira(computeFee("0", ruleFor("usd_card_issuance", null)))).toBe("3.00");
  });
  it("a partner cash-out costs 500 naira on top of the amount (17 Dec 2026)", () => {
    const c = payoutCost("5000", null);
    expect([naira(c.amount), naira(c.fee), naira(c.total)]).toEqual(["5000.00", "500.00", "5500.00"]);
  });
});

describe("fees come from the stored fee list, not from code", () => {
  const stored = scheduleFromRows([
    { operation: "card_issuance", rule: { flat: "1500", partner_pct: 50 } },
    { operation: "usd_card_topup", rule: { percent: 2, min: "1", platform_only: true, spread_bps: 450 } },
    { operation: "usd_conversion", rule: { flat: "0", platform_only: true, spread_bps: 250 } },
    { operation: "vas_airtime", rule: { flat: "0", commission_partner_pct: 80 } },
    { operation: "partner_payout", rule: { flat: "10" } },
    { operation: "not_a_service", rule: { flat: "1" } },
    { operation: "bank_deposit", rule: { flat: "-5" } },
  ]);
  const platform = platformRules(stored);

  it("a stored rule replaces the fallback for that service only", () => {
    expect(naira(computeFee("0", ruleFor("card_issuance", platform)))).toBe("1500.00");
    expect(naira(computeFee("100", ruleFor("usd_card_topup", platform)))).toBe("2.00");
    expect(naira(payoutCost("1000", platform).fee)).toBe("10.00");
    expect(naira(computeFee("0", ruleFor("vas_cable_tv", platform)))).toBe("50.00");
  });
  it("skips unknown services and invalid rules, keeping the fallback", () => {
    expect(Object.keys(stored)).not.toContain("not_a_service");
    expect(stored.bank_deposit).toBeUndefined();
    expect(computeFee("5000", ruleFor("bank_deposit", platform))).toBe(0n);
  });
  it("takes the dollar exchange margin from the stored rule, per direction", () => {
    expect([usdSpreadBps("buy", platform), usdSpreadBps("sell", platform)]).toEqual([450, 250]);
    expect(usdCustomerRate("1500", "buy", usdSpreadBps("buy", platform))).toBe("1567.5000");
    expect(usdCustomerRate("1500", "sell", usdSpreadBps("sell", platform))).toBe("1462.5000");
  });
  it("takes the airtime commission share from the stored rule", () => {
    expect(vasCommissionSplit("vas_airtime", toUnits("30"), 2, platform)).toEqual({ fee: "30.00", partner_share: "24.00", platform_share: "6.00" });
  });
  it("a partner's own rule wins for what it is charged, but can never make a platform-only service shared", () => {
    const partner = { usd_card_issuance: { flat: "5", partner_pct: 90 }, card_issuance: { flat: "800" } };
    const charged = effectiveSchedule(platform, partner);
    expect(naira(computeFee("0", ruleFor("usd_card_issuance", charged)))).toBe("5.00");
    expect(naira(computeFee("0", ruleFor("card_issuance", charged)))).toBe("800.00");
    expect(isPlatformOnly("usd_card_issuance", platform)).toBe(true);
    expect(isPlatformOnly("card_issuance", platform)).toBe(false);
  });
  it("keeps dollar income platform-only even when the owner saves a price-only rule", () => {
    const priceOnly = platformRules(scheduleFromRows([{ operation: "usd_card_issuance", rule: { flat: "2.50" } }, { operation: "card_topup", rule: { percent: 1, platform_only: true } }]));
    expect(isPlatformOnly("usd_card_issuance", priceOnly)).toBe(true);
    expect(isPlatformOnly("usd_deposit", priceOnly)).toBe(true);
    expect(isPlatformOnly("card_topup", priceOnly)).toBe(true);
  });
  it("accepts the flat crypto fee and refuses unknown fields on a rule", () => {
    expect(FeeRuleZ.safeParse({ spread_bps: 200, usdt_fee: "1" }).success).toBe(true);
    expect(FeeRuleZ.strict().safeParse({ flat: "1", surprise: 1 }).success).toBe(false);
  });
});

describe("partner wallet", () => {
  it("only naira earnings can be withdrawn", () => {
    const cash = publicCash([{ currency: "ngn", earned: 1200.5, paid_out: 500, pending: 25, available: 675.5 }, { currency: "usdt", earned: "0.8", paid_out: 0, pending: 0, available: "0.8" }]);
    expect(cash[0]).toEqual({ currency: "ngn", earned: "1200.50", paid_out: "500.00", pending: "25.00", available: "675.50", withdrawable: true });
    expect(cash[1]?.withdrawable).toBe(false);
  });
  it("shows only the last four digits of the payout account", () => {
    expect(publicSettlement({ settlement_bank_code: "058", settlement_account_number: "0123456789", settlement_account_name: "MONEX LTD" })?.account_number).toBe("******6789");
    expect(publicSettlement({})).toBeNull();
  });
  it("pays only an account whose name still matches the registered one", () => {
    expect(sameAccountName("MONEX TECHNOLOGIES LTD", "Monex Technologies Ltd.")).toBe(true);
    expect(sameAccountName("MONEX TECHNOLOGIES LTD", "John Doe")).toBe(false);
    expect(sameAccountName(null, null)).toBe(false);
  });
  it("a cash-out names no destination: it can only go to the registered account", () => {
    expect(Object.keys(PayoutInput.parse({ amount: "5000", idempotency_key: "payout-0001", account_number: "0000000000", bank_code: "058" }))).toEqual(["amount", "idempotency_key"]);
  });
});
