import { describe, expect, it } from "vitest";
import { isPooled, pooledBalanceUnits, pooledRouteAllowed, publicPooledBalance } from "../rails/pooled";
import { toUnits } from "../rails/economics";

const ID = "7a1c37cb-640b-4aeb-8678-37c6a3e2a2ad";

describe("pooled company customer", () => {
  it("may only be read, checked for its balance and used for cards", () => {
    expect(pooledRouteAllowed("GET", ["customers", ID])).toBe(true);
    expect(pooledRouteAllowed("GET", ["customers", ID, "balance"])).toBe(true);
    expect(pooledRouteAllowed("GET", ["customers", ID, "cards"])).toBe(true);
    expect(pooledRouteAllowed("POST", ["customers", ID, "cards"])).toBe(true);
  });
  it("can never pay out of, or look into, the platform's bank account", () => {
    for (const [m, seg] of [
      ["POST", ["transfers", "bank"]], ["POST", ["transfers", "crypto"]], ["POST", ["vas", "airtime"]], ["POST", ["vas", "utility"]],
      ["POST", ["conversions", "quote"]], ["GET", ["customers", ID, "statement"]], ["GET", ["customers", ID, "wallets"]],
      ["POST", ["customers", ID, "cardholder"]], ["POST", ["customers", ID, "virtual-accounts"]], ["POST", ["customers", ID, "crypto", "activate"]],
      ["DELETE", ["customers", ID]], ["PATCH", ["customers", ID]], ["POST", ["customers", ID, "balance"]], ["POST", ["customers", ID, "anything-new"]],
    ] as const) expect(pooledRouteAllowed(m, seg), `${m} /${seg.join("/")}`).toBe(false);
  });
  it("is pooled only when explicitly marked", () => {
    expect(isPooled({ pooled: true })).toBe(true);
    for (const c of [null, undefined, {}, { pooled: false }, { pooled: "true" }, { pooled: 1 }]) expect(isPooled(c as never)).toBe(false);
  });
  it("reads the database balance exactly and rejects anything malformed", () => {
    expect(pooledBalanceUnits("1272.00")).toBe(toUnits("1272"));
    expect(pooledBalanceUnits(0)).toBe(0n);
    expect(pooledBalanceUnits("-50.5")).toBe(toUnits("-50.5"));
    for (const v of [null, undefined, "", "abc", "1e5", {}, NaN]) expect(pooledBalanceUnits(v)).toBeNull();
  });
  it("shows the ledger balance without the platform account's number or name, never below zero", () => {
    expect(publicPooledBalance(toUnits("1272"))).toMatchObject({ currency: "ngn", available_balance: "1272.00", account_number: null, account_name: null, can_debit: false, funding: "pooled" });
    expect(publicPooledBalance(toUnits("-10")).available_balance).toBe("0.00");
  });
});
