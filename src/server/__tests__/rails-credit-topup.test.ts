import { describe, expect, it } from "vitest";
import { TOPUP_MAX_USD, TOPUP_MIN_USD, TopupInput, publicTopup, reusable, topupNaira, topupState } from "../rails/credit-topup";
import { CREDIT_KINDS, creditLine, dollars, publicCreditSummary } from "../rails/partner-credit";
import { TOPUP_PRESETS, amountToPaste, timeLeft, topupAmount, topupPollMs } from "@/lib/topup-limits";

const NOW = Date.parse("2026-12-17T12:00:00Z");
const at = (mins: number) => new Date(NOW + mins * 60_000).toISOString();

describe("adding credit by bank transfer", () => {
  it("asks for whole dollars within the limits, with a key for the press", () => {
    expect(TopupInput.safeParse({ amount_usd: 10, key: "abcdefgh-1234" }).success).toBe(true);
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
  it("gives back an open account for the same amount instead of opening another", () => {
    const row = { status: "pending", amount_usd: 10, account_number: "0123456789", expires_at: at(30) };
    expect(reusable(row, 10, NOW)).toBe(true);
    expect(reusable(row, 20, NOW)).toBe(false);
    expect(reusable({ ...row, expires_at: at(5) }, 10, NOW)).toBe(false);
    expect(reusable({ ...row, status: "paid" }, 10, NOW)).toBe(false);
  });
  it("is its own kind of credit row", () => { expect(CREDIT_KINDS).toContain("topup"); });
  it("offers $10, $20, $50 and $100, and takes a typed whole amount from $5 to $500", () => {
    expect([...TOPUP_PRESETS]).toEqual([10, 20, 50, 100]);
    expect(topupAmount("35")).toBe(35);
    expect(topupAmount("5")).toBe(5);
    expect(topupAmount("500")).toBe(500);
    expect(topupAmount("4")).toBeNull();
    expect(topupAmount("501")).toBeNull();
    expect(topupAmount("12.5")).toBeNull();
    expect(topupAmount("")).toBeNull();
    for (const a of TOPUP_PRESETS) expect(TopupInput.safeParse({ amount_usd: a, key: "abcdefgh-1234" }).success).toBe(true);
  });
});

describe("credit history shown to a business", () => {
  it("names each line and says whether it added or used credit", () => {
    expect(creditLine({ id: "a", kind: "topup", amount_usd: "20.0000", details: { ngn: 30540 }, created_at: "2026-12-17T12:00:00Z" }))
      .toEqual({ id: "a", added: true, amount: "20.00", label: "Credit added by bank transfer", naira: "30540.00", at: "2026-12-17T12:00:00Z" });
    expect(creditLine({ id: "b", kind: "kyc_verification", amount_usd: "-0.7500", details: {} })).toMatchObject({ added: false, amount: "0.75", label: "Identity check", naira: null });
    expect(creditLine({ id: "c", kind: "kyc_lookup", amount_usd: "-0.0655", details: { ngn: "100" } })).toMatchObject({ added: false, amount: "0.0655", label: "BVN or NIN lookup", naira: null });
    expect(creditLine({ id: "d", kind: "grant", amount_usd: "2" })).toMatchObject({ added: true, amount: "2.00", label: "Starting credit from Quarter" });
    expect(creditLine({ id: "e", kind: "adjustment", amount_usd: "-1" }).label).toBe("Taken by Quarter");
    expect(creditLine({ id: "f", kind: "adjustment", amount_usd: "1" }).label).toBe("Added by Quarter");
  });
  it("shows dollars to the cent, and smaller charges in full", () => {
    expect(dollars("10")).toBe("10.00");
    expect(dollars("-0.0655")).toBe("0.0655");
    expect(dollars("0.0700")).toBe("0.07");
    expect(publicCreditSummary({ added: "20", used: "0.8155", used_month: "0.0655" })).toEqual({ added: "20.00", used: "0.82", used_month: "0.07" });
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
