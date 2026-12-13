import { describe, expect, it } from "vitest";
import { CardholderInput, cardRecord, ngnSettlementAccountId, publicCard, sudoCardPayload, sudoCardholderPayload } from "../rails/cards";

const customer = { first_name: "Chijioke", last_name: "Ugwu", email: "c@example.com", phone: "09155710603", external_ref: "u1" };

describe("Sudo cards", () => {
  it("builds an individual NGN cardholder with a +234 phone and NG address", () => {
    const b = CardholderInput.parse({ dob: "1990-01-15", identity_type: "BVN", identity_number: "22212345678", address: { line1: "4 Close", city: "Enugu", state: "Enugu" } });
    const p = sudoCardholderPayload(customer, b);
    expect(p.phoneNumber).toBe("+2349155710603");
    expect(p.individual.identity).toEqual({ type: "BVN", number: "22212345678" });
    expect(p.billingAddress.country).toBe("NG");
  });
  it("allows an NGN cardholder without identity but rejects half an identity", () => {
    expect(CardholderInput.safeParse({ dob: "1990-01-15", address: { line1: "a", city: "b", state: "c" } }).success).toBe(true);
    expect(CardholderInput.safeParse({ dob: "1990-01-15", identity_number: "22212345678", address: { line1: "a", city: "b", state: "c" } }).success).toBe(false);
  });
  it("issues a virtual NGN card charged to the settlement account", () => {
    expect(sudoCardPayload("cus", "acc", null)).toMatchObject({ customerId: "cus", type: "virtual", currency: "NGN", debitAccountId: "acc" });
  });
  it("never exposes the full card number", () => {
    const out = publicCard({ id: "1", ...cardRecord({ _id: "s", maskedPan: "506099*******1234", number: "5060990000001234", cvv2: "123" }) });
    expect(JSON.stringify(out)).not.toContain("5060990000001234");
    expect(JSON.stringify(out)).not.toContain("123\"");
  });
  it("picks the NGN settlement account", () => {
    expect(ngnSettlementAccountId({ data: [{ _id: "u", currency: "USD" }, { _id: "n", currency: "NGN", type: "account" }] })).toBe("n");
  });
});

import { computeFee, ruleFor } from "../rails/economics";
import { cardAccountId } from "../rails/cards";

describe("card fees (13 Dec 2026)", () => {
  it("charges ₦1,000 to issue a card", () => {
    expect(computeFee("0", ruleFor("card_issuance", {}))).toBe(100000000000n);
  });
  it("charges 1% per top-up, at least ₦50 and at most ₦500", () => {
    const f = (a: string) => Number(computeFee(a, ruleFor("card_topup", {})) / 100000000n);
    expect(f("10000")).toBe(100);
    expect(f("2000")).toBe(50);
    expect(f("100000")).toBe(500);
  });
  it("reads the card's balance account from Sudo", () => {
    expect(cardAccountId({ account: "acc1" })).toBe("acc1");
    expect(cardAccountId({ account: { _id: "acc2" } })).toBe("acc2");
    expect(cardAccountId({})).toBeNull();
  });
});
