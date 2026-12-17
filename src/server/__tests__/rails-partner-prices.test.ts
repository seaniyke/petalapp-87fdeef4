import { describe, expect, it } from "vitest";
import { MARKUP_OPS, addMarkup, cleanMarkups, computeFee, effectiveSchedule, fromUnits, markupOf, ruleFor, splitFee, toUnits } from "../rails/economics";
import { priceList, priceWords } from "../rails/console";
import { ngnToUsd, publicCredit } from "../rails/partner-credit";

const money = (u: bigint) => fromUnits(u, 2);
const priced = (markups: unknown) => effectiveSchedule(null, null, markups);

describe("Quarter's floor prices (17 Dec 2026)", () => {
  it("money arriving in a bank account and loading a naira card are free", () => {
    expect(computeFee("10000", ruleFor("bank_deposit", null))).toBe(0n);
    expect(computeFee("10000", ruleFor("card_topup", null))).toBe(0n);
  });
  it("a dollar withdrawal costs a flat $1 and a dollar account $3 to open", () => {
    expect(money(computeFee("250", ruleFor("usd_conversion", null)))).toBe("1.00");
    expect(money(computeFee("0", ruleFor("usd_account_opening", null)))).toBe("3.00");
  });
  it("a BVN or NIN lookup is charged at ₦100 and a new business starts with $2 of credit", () => {
    expect(money(computeFee("0", ruleFor("kyc_lookup", null)))).toBe("100.00");
    expect(money(computeFee("0", ruleFor("starting_credit", null)))).toBe("2.00");
  });
  it("support conversations are not charged until the provider's cost is known", () => {
    expect(computeFee("0", ruleFor("support_resolution", null))).toBe(0n);
  });
});

describe("a business adds its own price and keeps all of it", () => {
  it("a bill at Quarter's ₦50 plus the business's ₦100 costs ₦150: ₦100 to the business, ₦50 to Quarter", () => {
    const rule = ruleFor("vas_utility", priced({ vas_utility: { flat: "100" } }));
    const fee = computeFee("5000", rule), own = markupOf("5000", rule);
    expect(money(fee)).toBe("150.00");
    expect(addMarkup(splitFee(fee - own, rule.partner_pct ?? 80), own)).toEqual({ fee: "150.00", partner_share: "100.00", platform_share: "50.00" });
  });
  it("a naira card at Quarter's ₦500 plus the business's ₦500 costs ₦1,000", () => {
    expect(money(computeFee("0", ruleFor("card_issuance", priced({ card_issuance: { flat: "500" } }))))).toBe("1000.00");
  });
  it("a dollar withdrawal at $1 plus the business's $0.50 costs $1.50", () => {
    expect(money(computeFee("250", ruleFor("usd_conversion", priced({ usd_conversion: { flat: "0.50" } }))))).toBe("1.50");
  });
  it("a share of the amount is added after Quarter's own minimum", () => {
    // $10 load: Quarter's 1.5% is below its $0.50 minimum; the business adds 2% ($0.20).
    expect(money(computeFee("10", ruleFor("usd_card_topup", priced({ usd_card_topup: { percent: 2 } }))))).toBe("0.70");
  });
  it("never touches the exchange margin", () => {
    const before = ruleFor("usd_card_topup", priced({})).spread_bps, after = ruleFor("usd_card_topup", priced({ usd_card_topup: { percent: 5, flat: "20" } })).spread_bps;
    expect([before, after]).toEqual([300, 300]);
  });
});

describe("what a business may not add", () => {
  it("airtime, data, deposits and transfers take no price from a business", () => {
    const s = priced({ vas_airtime: { flat: "50" }, vas_data: { percent: 2 }, bank_deposit: { flat: "20" }, bank_transfer: { flat: "10" } });
    expect(computeFee("1000", ruleFor("vas_airtime", s))).toBe(0n);
    expect(computeFee("1000", ruleFor("vas_data", s))).toBe(0n);
    expect(computeFee("1000", ruleFor("bank_deposit", s))).toBe(0n);
    expect(money(computeFee("1000", ruleFor("bank_transfer", s)))).toBe("15.00");
    expect(MARKUP_OPS).not.toContain("vas_airtime");
    expect(MARKUP_OPS).not.toContain("vas_data");
  });
  it("holds each price to its limit and drops nonsense", () => {
    expect(cleanMarkups({ vas_utility: { flat: "999999", percent: 50 }, card_issuance: { percent: 3 }, usd_deposit: { flat: "-1" }, usd_conversion: { flat: "abc" }, nope: { flat: "5" } }))
      .toEqual({ vas_utility: { flat: "5000", percent: 5 } });
    expect(cleanMarkups(null)).toEqual({});
  });
  it("a price is never more than what was actually charged", () => {
    // A failed bill charges nothing, so nothing is owed to the business either.
    const own = toUnits("100"), charged = 0n;
    expect(addMarkup(splitFee(0n, 0), own > charged ? charged : own)).toEqual({ fee: "0.00", partner_share: "0.00", platform_share: "0.00" });
  });
});

describe("prices shown in the dashboard", () => {
  it("says each of Quarter's prices in plain words", () => {
    const rows = Object.fromEntries(priceList(effectiveSchedule(null, null)).map((r) => [r.op, r.quarter]));
    expect(rows).toMatchObject({ vas_cable_tv: "₦50", card_issuance: "₦500", usd_account_opening: "$3.00", usd_conversion: "$1.00", usd_card_topup: "1.5%, at least $0.50", usd_card_issuance: "$3.00", usd_deposit: "1%, at least $1.00, plus the sending bank's charge" });
    expect(priceWords({ flat: "0" }, "ngn")).toBe("Free");
  });
});

describe("business credit", () => {
  it("a ₦100 lookup at ₦1,600 to the dollar takes $0.0625", () => {
    expect(ngnToUsd(toUnits("100"), "1600")).toBe("0.0625");
  });
  it("rounds up, and charges nothing without a rate", () => {
    expect(ngnToUsd(toUnits("100"), "1500")).toBe("0.0667");
    expect(ngnToUsd(toUnits("100"), "0")).toBeNull();
    expect(ngnToUsd(toUnits("100"), "abc")).toBeNull();
  });
  it("shows the balance to the cent and what is owed when it goes below zero", () => {
    expect(publicCredit("1.9375")).toMatchObject({ currency: "usd", balance: "1.94", owed: "0.00" });
    expect(publicCredit("-0.75")).toMatchObject({ currency: "usd", balance: "-0.75", owed: "0.75" });
    expect(publicCredit(null)).toBeNull();
  });
});

describe("a business's fixed fee on a crypto swap (17 Dec 2026)", () => {
  it("is set in USDT, replaces the percentage, and is held to the platform's limit", async () => {
    const { partnerExchange } = await import("../rails/economics");
    expect(partnerExchange(100, 0, null)).toEqual({ bps: 100, usdt: "0.00" });
    expect(partnerExchange(100, "1.00", null)).toEqual({ bps: 0, usdt: "1.00" });
    expect(partnerExchange(0, 9, null)).toEqual({ bps: 0, usdt: "5.00" });
    expect(partnerExchange(0, "abc", null)).toEqual({ bps: 0, usdt: "0.00" });
  });
  it("comes off what the customer receives, after Quarter's rate margin, and is all the business's", async () => {
    const { priceConversion, conversionSplit, toUnits, fromUnits } = await import("../rails/economics");
    // 100 USDT sold for ₦150,000 at the provider; Quarter's 2% margin leaves ₦147,000; 1 USDT at ₦1,500 is ₦1,500 for the business.
    const p = priceConversion("150000", "usdt", { spread_bps: 200, usdt_fee: "0" }, 0n, 0, toUnits("1500"));
    expect(fromUnits(p.net, 2)).toBe("145500.00");
    expect(fromUnits(p.partnerFee, 2)).toBe("1500.00");
    expect(conversionSplit(p.spread, p.flatFee, 0, 2, p.partnerFee)).toMatchObject({ partner_share: "1500.00", platform_share: "3000.00" });
  });
  it("refuses a quote the fixed fee would swallow", async () => {
    const { priceConversion, toUnits } = await import("../rails/economics");
    expect(priceConversion("1000", "usdt", { spread_bps: 200 }, 0n, 0, toUnits("1500")).belowFee).toBe(true);
  });
  it("comes off the naira first when a customer buys coins", async () => {
    const { buyAt, buyRate } = await import("../rails/crypto-orders");
    const { toUnits, fromUnits } = await import("../rails/economics");
    // ₦100,000 with a ₦1,600 fixed fee: ₦98,400 buys coins at the customer price.
    const rate = buyRate("1600", 200, 0), plain = buyAt("98400", "usdt", rate, "1600", 0)!, withFee = buyAt("100000", "usdt", rate, "1600", 0, toUnits("1600"))!;
    expect(withFee.coins).toBe(plain.coins);
    expect(fromUnits(withFee.partnerFee, 2)).toBe("1600.00");
    expect(withFee.spread).toBe(plain.spread);
    expect(buyAt("1000", "usdt", rate, "1600", 0, toUnits("1600"))).toBeNull();
  });
});
