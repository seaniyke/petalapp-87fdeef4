import { describe, expect, it } from "vitest";
import { alertFor, alertKey, mayAlert, pinAlert } from "../rails/customer-alert";
import { addressLiveKey, cashOutKey, keyChangeKey, statementDue, statementFigures, statementKey, statementMonth } from "../rails/owner-notice";

const tx = (over: Record<string, unknown>) => ({ id: "3f9a21c0-d4aa-4b11-9c1e-000000000001", customer_id: "c1", currency: "ngn", status: "successful", amount: "25000", fee: "0", created_at: "2026-12-18T12:31:00Z", details: {}, ...over });

describe("alerts to a business's customers", () => {
  it("tells a customer about money in, money out, bills and cards in naira", () => {
    expect(alertFor(tx({ kind: "bank_deposit" }), "Monex")?.kind).toBe("money_in");
    expect(alertFor(tx({ kind: "bank_deposit" }), "Monex")?.subject).toBe("₦25,000.00 arrived in your Monex account");
    expect(alertFor(tx({ kind: "bank_transfer" }), "Monex")?.kind).toBe("money_out");
    expect(alertFor(tx({ kind: "vas_airtime", amount: "100" }), "Monex")?.kind).toBe("bill");
    expect(alertFor(tx({ kind: "vas_utility", amount: "5000" }), "Monex")?.subject).toBe("Electricity paid: ₦5,000.00");
    expect(alertFor(tx({ kind: "card_issuance", amount: "0" }), "Monex")?.kind).toBe("card");
    expect(alertFor(tx({ kind: "card_topup", amount: "2000" }), "Monex")?.kind).toBe("card");
  });

  it("says nothing until the payment has gone through", () => {
    expect(alertFor(tx({ kind: "bank_transfer", status: "pending" }), "Monex")).toBe(null);
    expect(alertFor(tx({ kind: "bank_transfer", status: "failed" }), "Monex")).toBe(null);
  });

  it("says nothing for other currencies, other kinds, or a row with no customer", () => {
    expect(alertFor(tx({ kind: "bank_deposit", currency: "usdt" }), "Monex")).toBe(null);
    expect(alertFor(tx({ kind: "conversion" }), "Monex")).toBe(null);
    expect(alertFor(tx({ kind: "partner_payout" }), "Monex")).toBe(null);
    expect(alertFor(tx({ kind: "bank_deposit", customer_id: null }), "Monex")).toBe(null);
    expect(alertFor(tx({ kind: "bank_deposit", amount: "0" }), "Monex")).toBe(null);
  });

  it("shows a fee only when it was really taken, and only the last four digits of where money went", () => {
    const rows = (over: Record<string, unknown>) => alertFor(tx({ kind: "bank_transfer", fee: "50", ...over }), "Monex")?.rows ?? [];
    expect(rows({ details: { fee_collection: "collected", beneficiary: "0123456789" } })).toContainEqual(["Fee", "₦50.00"]);
    expect(rows({ details: { fee_collection: "collected", beneficiary: "0123456789" } })).toContainEqual(["To", "Account ending 6789"]);
    expect(rows({ details: { fee_collection: "failed" } }).some(([label]) => label === "Fee")).toBe(false);
    expect(JSON.stringify(rows({ details: { fee_collection: "collected", beneficiary: "0123456789" } }))).not.toContain("0123456789");
  });

  it("is one email per payment", () => {
    expect(alertKey("t1")).toBe("qalert-t1");
    expect(alertKey("t1")).not.toBe(alertKey("t2"));
  });

  it("follows the business's switch for money and cards, but always tells a changed PIN", () => {
    expect(mayAlert("money_in", true)).toBe(true);
    expect(mayAlert("money_in", undefined)).toBe(true);
    expect(mayAlert("money_out", false)).toBe(false);
    expect(mayAlert("card", false)).toBe(false);
    expect(mayAlert("pin_changed", false)).toBe(true);
  });

  it("tells a first PIN apart from a changed one and never carries a PIN", () => {
    expect(pinAlert(true, "Monex", "2026-12-18T12:31:00Z").subject).toBe("Your Monex PIN is set");
    expect(pinAlert(false, "Monex", "2026-12-18T12:31:00Z").subject).toBe("Your Monex PIN was changed");
    expect(pinAlert(false, "Monex", "2026-12-18T12:31:00Z").kind).toBe("pin_changed");
  });
});

describe("Quarter's account emails to a business owner", () => {
  it("is one email per event", () => {
    expect(addressLiveKey("p1", "Banking.GetMonex.app")).toBe("quarter-address-live-p1-banking.getmonex.app");
    expect(cashOutKey("po1")).toBe("quarter-cashout-po1");
    expect(keyChangeKey("created", "k1")).not.toBe(keyChangeKey("off", "k1"));
    expect(statementKey("p1", "2026-11")).not.toBe(statementKey("p1", "2026-12"));
  });

  it("covers the Lagos month that just ended", () => {
    const m = statementMonth(new Date("2026-12-01T08:00:00Z"));
    expect(m.key).toBe("2026-11");
    expect(m.label).toBe("November 2026");
    expect(m.from).toBe("2026-10-31T23:00:00.000Z");
    expect(m.to).toBe("2026-11-30T23:00:00.000Z");
    // 23:30 UTC on 31 Dec is already 1 Jan in Lagos.
    expect(statementMonth(new Date("2026-12-31T23:30:00Z")).key).toBe("2026-12");
    expect(statementMonth(new Date("2027-01-02T10:00:00Z")).label).toBe("December 2026");
  });

  it("goes out only in the first three Lagos days of a month", () => {
    expect(statementDue(new Date("2026-12-01T00:30:00Z"))).toBe(true);
    expect(statementDue(new Date("2026-12-03T22:00:00Z"))).toBe(true);
    expect(statementDue(new Date("2026-12-03T23:30:00Z"))).toBe(false);
    expect(statementDue(new Date("2026-12-18T12:00:00Z"))).toBe(false);
    expect(statementDue(new Date("2026-11-30T23:30:00Z"))).toBe(true);
  });

  it("sends no statement for a month with no payments, and sums naira only", () => {
    const label = (k: string) => k;
    expect(statementFigures([], label)).toBe(null);
    expect(statementFigures([{ kind: "conversion", currency: "usdt", count: 3, volume: "30", earned: "1" }], label)).toBe(null);
    const f = statementFigures([
      { kind: "bank_transfer", currency: "ngn", count: 2, volume: "20000.00", earned: "40.00" },
      { kind: "vas_airtime", currency: "ngn", count: 1, volume: "100.00", earned: "0.00" },
      { kind: "conversion", currency: "usdt", count: 1, volume: "10", earned: "5" },
    ], label);
    expect(f?.payments).toBe("3 payments");
    expect(f?.volume).toBe("₦20,100.00");
    expect(f?.earned).toBe("₦40.00");
    expect(f?.lines).toEqual([["bank_transfer", "₦40.00"]]);
  });
});
