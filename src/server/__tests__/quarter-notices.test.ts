import { describe, expect, it } from "vitest";
import { alertFor, alertKey, cardAlert, cardAlertKey, cardDeclinePrefix, coinText, identityAlert, identityAlertKey, mayAlert, pinAlert, reversalFor, reversalKey, usdText } from "../rails/customer-alert";
import { addressLiveKey, cashOutFailedKey, cashOutFailure, cashOutKey, keyChangeKey, statementDue, statementFigures, statementKey, statementMonth } from "../rails/owner-notice";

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

describe("the remaining customer alerts: cards, dollars, crypto, failed payments, identity", () => {
  const spend = (over: Record<string, unknown> = {}) => ({ type: "card.transaction.successful", data: { amount: "4500.00", currency: "ngn", direction: "debit", merchant: { name: "Netflix" }, created_at: "2026-12-18T12:31:00Z", ...over } });

  it("tells a cardholder about a payment, a refund and a refusal, in the card's own currency", () => {
    expect(cardAlert(spend(), "Monex", "4821")?.subject).toBe("You paid ₦4,500.00 at Netflix");
    expect(cardAlert(spend(), "Monex", "4821")?.rows).toContainEqual(["Card", "Card ending 4821"]);
    expect(cardAlert(spend({ currency: "usd", amount: "12.99" }), "Monex", null)?.figure?.value).toBe("$12.99");
    expect(cardAlert({ type: "card.transaction.refunded", data: spend().data }, "Monex", null)?.kind).toBe("card_spend");
    const no = cardAlert({ type: "card.transaction.declined", data: { amount: "4500", currency: "ngn", merchant: { name: "Netflix" }, reason: "Insufficient card balance." } }, "Monex", "4821");
    expect(no?.kind).toBe("card_declined");
    expect(no?.rows).toContainEqual(["Why", "Insufficient card balance."]);
    expect(no?.note).toBe("Load your card, then try the payment again.");
    expect(no?.lead).toContain("No money was taken.");
    expect(cardAlert({ type: "card.transaction.declined", data: { amount: "12.99", currency: "usd", reason: "Insufficient card balance." } }, "Monex", null)?.lead).not.toContain("No money was taken.");
  });

  it("shows one card payment as amount, one card fee and total, and nothing about how the fee is made up", () => {
    const a = cardAlert(spend({ amount: "320.00", purchase_amount: "300.00", fee: "20.00", merchant: { name: "261224015023021152" }, quarter_fee: "14.62", vat: "0.38", total_fee: "20.00" }), "Keshpay", "3543")!;
    expect(a.subject).toBe("You paid ₦300.00");
    expect(a.rows.slice(0, 3)).toEqual([["Amount", "₦300.00"], ["Card fee", "₦20.00"], ["Total", "₦320.00"]]);
    expect(a.figure?.value).toBe("₦320.00");
    // A reference number is not a shop name.
    expect(a.rows.some(([label]) => label === "Where")).toBe(false);
    expect(JSON.stringify(a)).not.toMatch(/provider|VAT|processing|14\.62|0\.38/i);
    // Figures that do not add up are never split: only the total is shown.
    expect(cardAlert(spend({ amount: "320.00", purchase_amount: "300.00", fee: "5.00" }), "Keshpay", null)?.rows[0]).toEqual(["Amount", "₦320.00"]);
    expect(cardAlert({ type: "card.transaction.declined", data: { amount: "12.99", currency: "usd", reason: "Insufficient card balance." } }, "Monex", null)?.lead).not.toMatch(/provider/i);
  });

  it("sends nothing for a one-time code, a card charge, a status change, or money the owner put on the card", () => {
    expect(cardAlert({ type: "card.authorization_code", data: { card_id: "k" } }, "Monex", null)).toBe(null);
    expect(cardAlert({ type: "card.charge", data: { amount: "0.50", currency: "usd" } }, "Monex", null)).toBe(null);
    expect(cardAlert({ type: "card.updated", data: { status: "inactive" } }, "Monex", null)).toBe(null);
    expect(cardAlert(spend({ direction: "credit", merchant: null }), "Monex", null)).toBe(null);
    expect(cardAlert(spend({ amount: "0" }), "Monex", null)).toBe(null);
  });

  it("is one email per card event, and refusals on one card share a prefix so they can be spaced out", () => {
    expect(cardAlertKey("k1", false, "e1")).toBe("qcard-k1-e1");
    expect(cardAlertKey("k1", true, "e1").startsWith(cardDeclinePrefix("k1"))).toBe(true);
    expect(cardAlertKey("k1", false, "e1").startsWith(cardDeclinePrefix("k1"))).toBe(false);
  });

  it("tells dollars arriving as what reached the balance, and a withdrawal with what was received", () => {
    const d = alertFor(tx({ kind: "usd_deposit", currency: "usd", amount: "500", fee: "5", details: { payer: { name: "Acme Inc", bank: "Chase" } } }), "Monex");
    expect(d?.kind).toBe("dollar");
    expect(d?.subject).toBe("$495.00 arrived in your Monex dollar account");
    expect(d?.rows).toContainEqual(["Paid in", "$500.00"]);
    expect(d?.rows).toContainEqual(["Fee", "$5.00"]);
    expect(d?.rows).toContainEqual(["From", "Acme Inc"]);
    const w = alertFor(tx({ kind: "usd_conversion", currency: "usd", amount: "99", fee: "1", details: { rate: "1600", receives: { currency: "ngn", amount: "158400.00" } } }), "Monex");
    expect(w?.rows).toContainEqual(["You received", "₦158,400.00"]);
    expect(w?.rows).toContainEqual(["Rate", "₦1,600.00 per $1"]);
    expect(alertFor(tx({ kind: "usd_deposit", currency: "usd", status: "pending" }), "Monex")).toBe(null);
  });

  it("gives a crypto receipt with both sides and the naira rate", () => {
    const sold = alertFor(tx({ kind: "conversion", currency: "ngn", amount: "165000", details: { from_currency: "USDT", from_amount: "100" } }), "Monex");
    expect(sold?.kind).toBe("crypto");
    expect(sold?.subject).toBe("You exchanged 100 USDT for ₦165,000.00");
    expect(sold?.rows).toContainEqual(["Rate", "₦1,650.00 per 1 USDT"]);
    const bought = alertFor(tx({ kind: "crypto_buy", currency: "ngn", amount: "50000", details: { coin: "usdt", coins: "30.12000000", rate: "1660.00" } }), "Monex");
    expect(bought?.subject).toBe("You bought 30.12 USDT with Monex");
    expect(bought?.rows).toContainEqual(["Rate", "₦1,660.00 per 1 USDT"]);
    expect(alertFor(tx({ kind: "crypto_buy", status: "pending", details: { coin: "usdt", coins: "1" } }), "Monex")).toBe(null);
    expect(usdText("1250")).toBe("$1,250.00");
    expect(coinText("0.01250000", "btc")).toBe("0.0125 BTC");
  });

  it("tells a payment that failed after it was accepted, always, and only for a failed row", () => {
    const back = reversalFor(tx({ kind: "bank_transfer", status: "failed", details: { beneficiary: "0123456789" } }), "Monex");
    expect(back?.kind).toBe("money_back");
    expect(back?.subject).toBe("Your ₦25,000.00 transfer from Monex did not go through");
    expect(JSON.stringify(back)).not.toContain("0123456789");
    expect(back?.lead).toContain("The ₦25,000.00 is returned to your account.");
    expect(reversalFor(tx({ kind: "bank_transfer", status: "failed", fee: "50", details: { fee_collection: "collected" } }), "Monex")?.rows).toContainEqual(["Fee charged", "₦50.00"]);
    expect(reversalFor(tx({ kind: "bank_transfer", status: "failed", fee: "50", details: {} }), "Monex")?.rows.some(([l]) => l.startsWith("Fee"))).toBe(false);
    expect(reversalFor(tx({ kind: "usd_conversion", currency: "usd", amount: "99", status: "failed" }), "Monex")?.title).toBe("Your withdrawal was not paid.");
    expect(reversalFor(tx({ kind: "bank_transfer" }), "Monex")).toBe(null);
    expect(reversalFor(tx({ kind: "bank_transfer", status: "pending" }), "Monex")).toBe(null);
    expect(reversalFor(tx({ kind: "vas_airtime", status: "failed" }), "Monex")).toBe(null);
    expect(mayAlert("money_back", false)).toBe(true);
    expect(mayAlert("card_spend", false)).toBe(false);
    expect(mayAlert("identity", false)).toBe(false);
    expect(reversalKey("t1")).not.toBe(alertKey("t1"));
  });

  it("tells an identity check only once it is decided, with a plain reason", () => {
    expect(identityAlert("verified", null, "Monex", null)?.subject).toBe("Your identity is confirmed with Monex");
    expect(identityAlert("declined", "name_mismatch", "Monex", null)?.lead).toContain("The name on the document is not the name on your account.");
    expect(identityAlert("declined", "some_provider_code", "Monex", null)?.lead).not.toContain("some_provider_code");
    expect(identityAlert("in_review", null, "Monex", null)).toBe(null);
    expect(identityAlert("pending", null, "Monex", null)).toBe(null);
    expect(identityAlert("expired", null, "Monex", null)).toBe(null);
    expect(identityAlertKey("v1", "declined")).not.toBe(identityAlertKey("v1", "verified"));
  });
});

describe("Quarter's account emails to a business owner", () => {
  it("tells a cash-out that was not sent in the owner's words, never the bank's", () => {
    expect(cashOutFailedKey("p1")).not.toBe(cashOutKey("p1"));
    expect(cashOutFailure({ reason: "bank_refused" }).why).toBe("The bank refused the transfer.");
    expect(cashOutFailure({ reason: "account_name_changed" }).next).toContain("Save your payout account again");
    expect(cashOutFailure({ reason: "NIP_91 TIMEOUT" }).why).toBe("The bank did not complete the transfer.");
    expect(cashOutFailure(null).why).toBe("The bank did not complete the transfer.");
  });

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
