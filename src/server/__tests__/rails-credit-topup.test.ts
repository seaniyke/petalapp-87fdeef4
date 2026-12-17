import { describe, expect, it } from "vitest";
import { TOPUP_MAX_USD, TOPUP_MIN_USD, TopupInput, publicTopup, reusable, topupNaira, topupState } from "../rails/credit-topup";
import { CREDIT_KINDS } from "../rails/partner-credit";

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
});
