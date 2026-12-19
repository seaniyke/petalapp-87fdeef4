import { describe, expect, it } from "vitest";
import { CardholderInput, cardFunding, cardRecord, cardRefused, ngnSettlementAccountId, publicCard, sudoCardPayload, sudoCardholderPayload } from "../rails/cards";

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
  it("ties a new card to the customer's own bank account", () => {
    const p = sudoCardPayload("cus", "acc", null, undefined, { accountNumber: "0123456789", bankCode: "090286" });
    expect(p).toMatchObject({ accountNumber: "0123456789", bankCode: "090286", debitAccountId: "acc" });
    expect(sudoCardPayload("cus", "acc", null)).not.toHaveProperty("accountNumber");
  });
  it("calls a card account-funded only when Sudo attached the customer's own account", () => {
    expect(cardFunding({ accountNumber: "0123456789" }, "0123456789")).toBe("account");
    expect(cardFunding({ accountNumber: "8016813168" }, "0123456789")).toBe("prepaid");
    expect(cardFunding(null, "0123456789")).toBe("prepaid");
    expect(cardFunding({ accountNumber: "0123456789" }, null)).toBe("prepaid");
  });
  it("shows how a card is paid for, and treats unknown as prepaid", () => {
    expect(publicCard({ id: "1", funding: "account" }).funding).toBe("account");
    expect(publicCard({ id: "1" }).funding).toBe("prepaid");
  });
  it("falls back only when Sudo refused outright, never on an unclear answer", () => {
    expect(cardRefused({ ok: false, status: 400 })).toBe(true);
    expect(cardRefused({ ok: false, status: 422 })).toBe(true);
    expect(cardRefused({ ok: false, status: 500 })).toBe(false);
    expect(cardRefused({ ok: false, status: 408 })).toBe(false);
    expect(cardRefused({ ok: true, status: 201 })).toBe(false);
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

describe("card fees (17 Dec 2026)", () => {
  it("charges ₦500 to issue a card", () => {
    expect(computeFee("0", ruleFor("card_issuance", {}))).toBe(50000000000n);
  });
  it("charges nothing to load a naira card", () => {
    for (const a of ["2000", "10000", "100000"]) expect(computeFee(a, ruleFor("card_topup", {}))).toBe(0n);
  });
  it("reads the card's balance account from Sudo", () => {
    expect(cardAccountId({ account: "acc1" })).toBe("acc1");
    expect(cardAccountId({ account: { _id: "acc2" } })).toBe("acc2");
    expect(cardAccountId({})).toBeNull();
  });
});
