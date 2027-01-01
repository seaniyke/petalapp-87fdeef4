import { describe, expect, it } from "vitest";
import { TOPUP_MAX_USD, TOPUP_MIN_USD, InvoiceTopupInput, TopupInput, publicTopup, resumable, reusable, topupNaira, topupState } from "../rails/credit-topup";
import { CREDIT_KINDS, creditLine, dollars, insideFreeAllowance, publicCredit, publicCreditSummary, supportCharge } from "../rails/partner-credit";
import { ownerCheckView, siteHostStep } from "../rails/console";
import { CREDITS_PER_USD, creditsForPurchase, creditsFromUsd, showCredits } from "@/lib/credit-units";
import { TOPUP_PRESETS, amountToPaste, timeLeft, topupAmount, topupPollMs } from "@/lib/topup-limits";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const at = (mins: number) => new Date(NOW + mins * 60_000).toISOString();

describe("adding credit by bank transfer", () => {
  it("asks for whole dollars within the limits, with a key for the press", () => {
    expect(TopupInput.safeParse({ amount_usd: 20, key: "abcdefgh-1234" }).success).toBe(true);
    expect(TopupInput.safeParse({ amount_usd: TOPUP_MIN_USD - 1, key: "abcdefgh-1234" }).success).toBe(false);
    expect(TopupInput.safeParse({ amount_usd: TOPUP_MAX_USD + 1, key: "abcdefgh-1234" }).success).toBe(false);
    expect(TopupInput.safeParse({ amount_usd: 10.5, key: "abcdefgh-1234" }).success).toBe(false);
    expect(TopupInput.safeParse({ amount_usd: 10, key: "x" }).success).toBe(false);
  });
  it("prices the naira at the rate, rounded up to a whole naira, never down", () => {
    expect(topupNaira(10, "1500")).toBe("15000.00");
    expect(topupNaira(10, "1500.01")).toBe("15001.00");
    expect(topupNaira(5, "1612.345")).toBe("8062.00");
    expect(topupNaira(10, "0")).toBeNull();
    expect(topupNaira(10, "abc")).toBeNull();
    expect(topupNaira(0, "1500")).toBeNull();
  });
  it("shows the account only while it is open", () => {
    const row = { id: "t1", status: "pending", amount_usd: 10, amount_ngn: "15000", account_number: "0123456789", account_name: "QUARTER", expires_at: at(30), created_at: at(-5) };
    expect(publicTopup(row, NOW)).toMatchObject({ state: "waiting", account_number: "0123456789", amount_ngn: "15000.00", amount_usd: "10.00" });
    expect(publicTopup({ ...row, expires_at: at(-1) }, NOW)).toMatchObject({ state: "expired", account_number: null });
    expect(publicTopup({ ...row, status: "paid" }, NOW)).toMatchObject({ state: "paid", account_number: null });
  });
  it("calls a wrong-amount payment 'checking', never paid", () => {
    expect(topupState({ status: "review" }, NOW)).toBe("checking");
    expect(topupState({ status: "unknown" }, NOW)).toBe("failed");
    expect(topupState({ status: "provisioning", created_at: at(-1) }, NOW)).toBe("opening");
    expect(topupState({ status: "provisioning", created_at: at(-5) }, NOW)).toBe("failed");
  });
  it("does not bring back a payment account the owner cancelled", () => {
    const row = { status: "pending", expires_at: at(30) };
    expect(resumable(row, NOW)).toBe(true);
    expect(resumable({ ...row, dismissed_at: null }, NOW)).toBe(true);
    expect(resumable({ ...row, dismissed_at: at(-2) }, NOW)).toBe(false);
    expect(resumable({ ...row, expires_at: at(-1) }, NOW)).toBe(false);
    expect(resumable({ ...row, status: "paid" }, NOW)).toBe(false);
  });
  it("gives back an open account for the same amount instead of opening another", () => {
    const row = { status: "pending", amount_usd: 10, account_number: "0123456789", expires_at: at(30) };
    expect(reusable(row, 10, NOW)).toBe(true);
    expect(reusable(row, 20, NOW)).toBe(false);
    expect(reusable({ ...row, expires_at: at(5) }, 10, NOW)).toBe(false);
    expect(reusable({ ...row, status: "paid" }, 10, NOW)).toBe(false);
  });
  it("is its own kind of credit row", () => { expect(CREDIT_KINDS).toContain("topup"); });
  it("offers $20, $50, $100 and $200, and takes a typed whole amount from $20 to $5,000", () => {
    expect([...TOPUP_PRESETS]).toEqual([20, 50, 100, 200]);
    expect(topupAmount("35")).toBe(35);
    expect(topupAmount("20")).toBe(20);
    expect(topupAmount("500")).toBe(500);
    expect(topupAmount("19")).toBeNull();
    expect(topupAmount("501")).toBe(501);
    expect(topupAmount("5000")).toBe(5000);
    expect(topupAmount("5001")).toBeNull();
    expect(topupAmount("12.5")).toBeNull();
    expect(topupAmount("")).toBeNull();
    for (const a of TOPUP_PRESETS) expect(TopupInput.safeParse({ amount_usd: a, key: "abcdefgh-1234" }).success).toBe(true);
  });
  it("accepts $5,000 through credit and invoice payment checks, and rejects $5,001", () => {
    expect(TOPUP_MAX_USD).toBe(5000);
    for (const schema of [TopupInput, InvoiceTopupInput]) {
      expect(schema.safeParse({ amount_usd: 5000, key: "abcdefgh-1234" }).success).toBe(true);
      expect(schema.safeParse({ amount_usd: 5001, key: "abcdefgh-1234" }).success).toBe(false);
    }
    expect(creditsForPurchase(5000)).toBe(50000);
    expect(topupNaira(5000, "1500")).toBe("7500000.00");
  });
});

describe("credit history shown to a business", () => {
  it("names each line and counts it in credits, ten to the dollar", () => {
    expect(creditLine({ id: "a", kind: "topup", amount_usd: "20.0000", details: { ngn: 30540 }, created_at: "2026-12-17T12:00:00Z" }))
      .toEqual({ id: "a", added: true, amount: "200.00", label: "Credits bought by bank transfer", naira: "30540.00", at: "2026-12-17T12:00:00Z" });
    expect(creditLine({ id: "b", kind: "kyc_verification", amount_usd: "-0.7500", details: {} })).toMatchObject({ added: false, amount: "7.50", label: "ID and selfie check", naira: null });
    expect(creditLine({ id: "c", kind: "kyc_lookup", amount_usd: "-0.0655", details: { ngn: "100" } })).toMatchObject({ added: false, amount: "0.66", label: "BVN or NIN lookup", naira: null });
    expect(creditLine({ id: "d", kind: "grant", amount_usd: "2" })).toMatchObject({ added: true, amount: "20.00", label: "Starting credits from Quarter" });
    expect(creditLine({ id: "g", kind: "support", amount_usd: "-0.12" })).toMatchObject({ added: false, amount: "1.20", label: "Assistant" });
    expect(creditLine({ id: "e", kind: "adjustment", amount_usd: "-1" }).label).toBe("Taken by Quarter");
    expect(creditLine({ id: "f", kind: "adjustment", amount_usd: "1" }).label).toBe("Added by Quarter");
  });
  it("totals what was added and used in credits", () => {
    expect(dollars("-0.0655")).toBe("0.0655");
    expect(publicCreditSummary({ added: "20", used: "0.8155", used_month: "0.0655" })).toEqual({ added: "200.00", used: "8.16", used_month: "0.66" });
  });
});

describe("credits, the unit a business sees", () => {
  it("delivers ten credits for every dollar paid", () => {
    expect(CREDITS_PER_USD).toBe(10);
    expect(creditsForPurchase(10)).toBe(100);
    expect(creditsForPurchase(20)).toBe(200);
    expect(creditsForPurchase(100)).toBe(1000);
    expect(publicTopup({ id: "t", status: "pending", amount_usd: 20, amount_ngn: "30540", account_number: "0123456789", expires_at: at(30) }, NOW).credits).toBe(200);
  });
  it("shows a balance in credits, and what is owed when it is below zero", () => {
    expect(publicCredit("21.18")).toMatchObject({ balance: "21.18", credits: "211.80", credits_owed: "0.00" });
    expect(publicCredit("-0.75")).toMatchObject({ owed: "0.75", credits: "-7.50", credits_owed: "7.50" });
    expect(showCredits("1000.00")).toBe("1,000");
    expect(showCredits("211.80")).toBe("211.80");
    expect(showCredits("0.66")).toBe("0.66");
  });
});

describe("assistant use charged to a business's credit", () => {
  const rule = { flat: "0", cost_markup_pct: 50, free_per_month: 5 };
  it("charges what the reserve covered plus 50%", () => {
    expect(supportCharge(8, "USD", rule)).toBe("0.1200"); // 8 cents covered -> 12 cents -> 1.20 credits
    expect(creditsFromUsd(supportCharge(8, "USD", rule))).toBe("1.20");
    expect(supportCharge(649, "usd", rule)).toBe("9.7350");
    expect(supportCharge(1, null, rule)).toBe("0.0150");
  });
  it("charges the bare cost when no markup is set, and nothing for no cost or another currency", () => {
    expect(supportCharge(8, "USD", { flat: "0" })).toBe("0.0800");
    expect(supportCharge(0, "USD", rule)).toBeNull();
    expect(supportCharge(-5, "USD", rule)).toBeNull();
    expect(supportCharge(8, "NGN", rule)).toBeNull();
  });
  it("lets the first five notices of a month go free, and charges the sixth", () => {
    const month = ["covered:1", "covered:2", "covered:3", "covered:4", "covered:5"];
    expect(insideFreeAllowance(month, "covered:5", rule)).toBe(true);
    expect(insideFreeAllowance(month, "covered:6", rule)).toBe(false);
    expect(insideFreeAllowance(month, "covered:1", { flat: "0" })).toBe(false);
  });
});

describe("the owner confirming their own name for cash-outs", () => {
  it("shows where an ID check stands, and a confirmed name wins however it was confirmed", () => {
    expect(ownerCheckView(null, null)).toEqual({ state: "none", name: null });
    expect(ownerCheckView("pending", null)).toEqual({ state: "waiting", name: null });
    expect(ownerCheckView("declined", null)).toEqual({ state: "declined", name: null });
    expect(ownerCheckView("in_review", null).state).toBe("review");
    expect(ownerCheckView("expired", null).state).toBe("none");
    expect(ownerCheckView("declined", "Ada Obi")).toEqual({ state: "confirmed", name: "Ada Obi" });
  });
});

describe("a business's own web address going live", () => {
  it("is live only when the record is in place and the certificate is issued", () => {
    expect(siteHostStep(null)).toBe("record");
    expect(siteHostStep({ status: "pending", ssl: { status: "pending_validation" } })).toBe("record");
    expect(siteHostStep({ status: "active", ssl: { status: "pending_issuance" } })).toBe("certificate");
    expect(siteHostStep({ status: "active", ssl: { status: "active" } })).toBe("live");
  });
});

describe("the payment screen for adding credit", () => {
  it("copies the amount as plain digits a banking app accepts, keeping kobo only when there are any", () => {
    expect(amountToPaste("7640.00")).toBe("7640");
    expect(amountToPaste("7640.50")).toBe("7640.50");
    expect(amountToPaste("₦30,540.05")).toBe("30540.05");
  });
  it("counts down to the moment the account closes and stops at zero", () => {
    const end = "2026-12-17T19:07:47.000Z", t = Date.parse(end);
    expect(timeLeft(end, t - 58 * 60_000 - 12_000)).toBe("58:12");
    expect(timeLeft(end, t - 5_000)).toBe("0:05");
    expect(timeLeft(end, t + 60_000)).toBe("0:00");
    expect(timeLeft(null, t)).toBe("");
  });
  it("asks the bank every 5 seconds, and every 2.5 seconds for three minutes after the owner says the money was sent", () => {
    expect(topupPollMs(null, 1_000_000)).toBe(5000);
    expect(topupPollMs(1_000_000, 1_000_000 + 60_000)).toBe(2500);
    expect(topupPollMs(1_000_000, 1_000_000 + 180_000)).toBe(5000);
  });
});
