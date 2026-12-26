import { describe, expect, it } from "vitest";
import { computeFee, ruleFor, toUnits } from "../rails/economics";
import {
  AccountInput, BatchInput, DEFAULT_HOLD_HOURS, LinkInput, RefundInput, connectEvent, holdOf, linkOpen, payAmount, payerOf, paymentView, publicLinkView,
  refundDestination, sameName, sentState, slugFrom, splitShares,
} from "../rails/connect";
import { consoleRouteAllowed, testRouteAllowed } from "../rails/console";

const BIZ = "00000000-0000-4000-8000-000000000001", A = "00000000-0000-4000-8000-00000000000a", B = "00000000-0000-4000-8000-00000000000b";
const sum = (l: { amount: string }[]) => l.reduce((a, s) => a + toUnits(s.amount), 0n);

describe("Quarter's price on a collected payment", () => {
  const fee = (amount: string) => computeFee(amount, ruleFor("connect_payment", null));
  it("is 1%, at least ₦10 and at most ₦500", () => {
    expect(fee("5000")).toBe(toUnits("50"));
    expect(fee("500")).toBe(toUnits("10"));
    expect(fee("200000")).toBe(toUnits("500"));
  });
  it("a payout costs what a bank transfer of that size costs", () => {
    expect(computeFee("4000", ruleFor("connect_payout", null))).toBe(toUnits("15"));
    expect(computeFee("25000", ruleFor("connect_payout", null))).toBe(toUnits("50"));
  });
});

describe("splitting a payment", () => {
  it("gives sellers their percent of what is left after the fee, and the business the rest", () => {
    const shares = splitShares("10000.00", toUnits("100"), [{ account_id: A, percent: 80 }], BIZ)!;
    expect(shares).toEqual([{ account_id: A, amount: "7920.00" }, { account_id: BIZ, amount: "1980.00" }]);
  });
  it("always adds up to exactly the amount less the fee", () => {
    for (const [amount, fee] of [["999.99", "10"], ["1234.57", "12.35"], ["100.00", "10"]] as const) {
      const shares = splitShares(amount, toUnits(fee), [{ account_id: A, percent: 33.33 }, { account_id: B, percent: 33.33 }], BIZ)!;
      expect(sum(shares)).toBe(toUnits(amount) - toUnits(fee));
    }
  });
  it("meets fixed amounts first and refuses when they cannot be met", () => {
    expect(splitShares("5000.00", toUnits("50"), [{ account_id: A, amount: "4000" }, { account_id: B, percent: 10 }], BIZ)).toEqual([
      { account_id: A, amount: "4000.00" }, { account_id: B, amount: "495.00" }, { account_id: BIZ, amount: "455.00" },
    ]);
    expect(splitShares("5000.00", toUnits("50"), [{ account_id: A, amount: "4960" }], BIZ)).toBeNull();
  });
  it("with no sellers the whole payment less the fee is the business's", () => {
    expect(splitShares("2500.00", toUnits("25"), [], BIZ)).toEqual([{ account_id: BIZ, amount: "2475.00" }]);
  });
  it("refuses shares above 100% and a seller named twice", () => {
    const base = { title: "Shoes" };
    expect(LinkInput.safeParse({ ...base, splits: [{ account_id: A, percent: 60 }, { account_id: B, percent: 50 }] }).success).toBe(false);
    expect(LinkInput.safeParse({ ...base, splits: [{ account_id: A, percent: 10 }, { account_id: A, percent: 10 }] }).success).toBe(false);
    expect(LinkInput.safeParse({ ...base, splits: [{ account_id: A, percent: 10, amount: "100" }] }).success).toBe(false);
  });
});

describe("how long money is held", () => {
  it("is 24 hours unless the business or the link says otherwise", () => {
    expect(DEFAULT_HOLD_HOURS).toBe(24);
    expect(holdOf(null, {})).toEqual({ hold_hours: 24, manual_release: false });
    expect(holdOf(null, { connect_hold_hours: 72 })).toEqual({ hold_hours: 72, manual_release: false });
    expect(holdOf({ hold_hours: 0 }, { connect_hold_hours: 72 })).toEqual({ hold_hours: 0, manual_release: false });
    expect(holdOf({ hold_hours: null, manual_release: null }, { connect_manual_release: true })).toEqual({ hold_hours: 24, manual_release: true });
  });
});

describe("a payment link", () => {
  const link = { status: "active", reusable: true, paid_count: 0, amount: null, min_amount: 500, max_amount: 20000 };
  it("takes payments only while it is on, in date and not used up", () => {
    expect(linkOpen(link).open).toBe(true);
    expect(linkOpen({ ...link, status: "paused" }).open).toBe(false);
    expect(linkOpen({ ...link, status: "closed" }).open).toBe(false);
    expect(linkOpen({ ...link, expires_at: "2020-01-01T00:00:00Z" }).open).toBe(false);
    expect(linkOpen({ ...link, reusable: false, paid_count: 1 }).open).toBe(false);
    expect(linkOpen({ ...link, max_payments: 3, paid_count: 3 }).open).toBe(false);
  });
  it("a fixed amount cannot be changed by the payer; an open one stays inside its limits", () => {
    expect(payAmount({ amount: 7500 }, "1")).toBe("7500.00");
    expect(payAmount(link, "1000")).toBe("1000.00");
    expect(payAmount(link, "499")).toBeNull();
    expect(payAmount(link, "20001")).toBeNull();
    expect(payAmount(link, "-5")).toBeNull();
    expect(payAmount(link, "abc")).toBeNull();
  });
  it("shows a payer nothing about the business's money, and takes nothing while the business is testing", () => {
    const v = publicLinkView({ ...link, title: "Rent", paid_total: 90000, splits: [{ account_id: A, percent: 80 }], metadata: { order: "7" } }, { name: "Shortlets NG", live: false });
    expect(v.open).toBe(false);
    expect(JSON.stringify(v)).not.toContain("90000");
    expect(v).not.toHaveProperty("splits");
    expect(v).not.toHaveProperty("metadata");
  });
  it("gets an address ending that is 12 plain characters", () => {
    expect(slugFrom(new Uint8Array(12).fill(255))).toMatch(/^[a-z0-9]{12}$/);
  });
});

describe("refunds", () => {
  const bankRecord = { debitAccountNumber: "0123456789", debitAccountName: "ADA OBI NWOSU", sourceInstitutionCode: "000013" };
  it("go back to the account the bank says the money came from", () => {
    expect(refundDestination(payerOf(bankRecord), {})).toEqual({ ok: true, bank_code: "000013", account_number: "0123456789" });
  });
  it("to a named account only when it is in the payer's own name", () => {
    const payer = payerOf({ debitAccountName: "ADA OBI NWOSU" });
    expect(refundDestination(payer, {})).toEqual({ ok: false, code: "refund_account_needed" });
    expect(refundDestination(payer, { bank_code: "058", account_number: "0000000001" }, "Nwosu Ada Obi")).toMatchObject({ ok: true });
    expect(refundDestination(payer, { bank_code: "058", account_number: "0000000001" }, "John Thief")).toEqual({ ok: false, code: "refund_account_not_payer" });
    expect(refundDestination(payer, { bank_code: "058", account_number: "0000000001" }, null)).toEqual({ ok: false, code: "refund_account_not_payer" });
  });
  it("never to a different account number than the one the bank recorded", () => {
    const payer = payerOf({ debitAccountNumber: "0123456789", debitAccountName: "ADA OBI" });
    expect(refundDestination(payer, { bank_code: "058", account_number: "9999999999" }, "ADA OBI")).toEqual({ ok: false, code: "refund_account_not_payer" });
  });
  it("are refused when the bank's record names nobody", () => {
    expect(payerOf({})).toBeNull();
    expect(refundDestination(null, { bank_code: "058", account_number: "0000000001" }, "Anyone")).toEqual({ ok: false, code: "refund_source_unknown" });
  });
  it("need the bank and account number together", () => {
    expect(RefundInput.safeParse({ idempotency_key: "refund-0001", bank_code: "058" }).success).toBe(false);
  });
  it("names match on two shared words, not one", () => {
    expect(sameName("ADA OBI NWOSU", "Obi Ada")).toBe(true);
    expect(sameName("ADA OBI NWOSU", "Ada Johnson")).toBe(false);
  });
});

describe("what a business is shown and told", () => {
  it("never the payer's whole account number", () => {
    const v = paymentView({ id: "p", amount: 1000, fee: 10, refunded: 0, status: "held", shares: [], payer: { account_number: "0123456789", account_name: "ADA OBI" }, created_at: "2026-12-26T00:00:00Z" });
    expect(v.payer).toEqual({ name: "ADA OBI", account_number: "******6789" });
    expect(v.net).toBe("990.00");
    expect(v.pay_to).toBeNull();
  });
  it("an alert carries only the named fields", () => {
    const e = connectEvent({ type: "connect.payment.paid", data: { id: "p", amount: "1000.00", status: "held", shares: [{ account_id: A, amount: "800.00", secret: "x" }], payer: { account_number: "0123456789" }, internal: 1 } })!;
    expect(e.type).toBe("connect.payment.paid");
    expect(JSON.stringify(e)).not.toContain("0123456789");
    expect(JSON.stringify(e)).not.toContain("secret");
    expect(e.data).not.toHaveProperty("internal");
    expect(connectEvent({ type: "transaction.successful", data: {} })).toBeNull();
  });
  it("a bank's answer about a sent transfer is done, refused or unclear, never guessed", () => {
    expect(sentState({ status: "Completed", responseCode: "00" })).toBe("done");
    expect(sentState({ status: "Failed" })).toBe("refused");
    expect(sentState({ status: "Completed", isReversed: true })).toBe("refused");
    expect(sentState({ status: "Processing" })).toBe("unclear");
    expect(sentState(null)).toBe("unclear");
  });
});

describe("who may do what", () => {
  it("a seller is the business's customer or a bank account, never both or neither", () => {
    expect(AccountInput.safeParse({ name: "Tolu Bakes", bank_code: "058", account_number: "0123456789" }).success).toBe(true);
    expect(AccountInput.safeParse({ name: "Tolu Bakes", customer_id: A }).success).toBe(true);
    expect(AccountInput.safeParse({ name: "Tolu Bakes" }).success).toBe(false);
    expect(AccountInput.safeParse({ name: "Tolu Bakes", customer_id: A, bank_code: "058", account_number: "0123456789" }).success).toBe(false);
  });
  it("a batch pays each seller once", () => {
    expect(BatchInput.safeParse({ idempotency_key: "batch-0001", payouts: [{ account_id: A }, { account_id: A }] }).success).toBe(false);
    expect(BatchInput.safeParse({ idempotency_key: "batch-0001", payouts: [{ account_id: A }, { account_id: B, amount: "500" }] }).success).toBe(true);
  });
  it("a business still testing can make links but cannot add sellers, pay out or refund", () => {
    expect(testRouteAllowed("POST", ["links"])).toBe(true);
    expect(testRouteAllowed("POST", ["connect", "accounts"])).toBe(false);
    expect(testRouteAllowed("POST", ["connect", "payouts"])).toBe(false);
    expect(testRouteAllowed("POST", ["connect", "payments", "x", "refunds"])).toBe(false);
  });
  it("the dashboard reaches Connect through the business's own routes, and never the owner's", () => {
    expect(consoleRouteAllowed("POST", ["connect", "payouts", "batch"])).toBe(true);
    expect(consoleRouteAllowed("GET", ["admin", "connect"])).toBe(false);
    expect(consoleRouteAllowed("POST", ["connect", "payments"])).toBe(false);
  });
});
