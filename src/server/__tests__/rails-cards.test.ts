import { describe, expect, it } from "vitest";
import { directRevealAllowed, revealFields, revealNairaCard } from "../rails/card-reveal.server";
import { bankSpendable, providerSpendable, cardListCurrency, readsBalance, sudoDone, withBalance, CardholderInput, cardFunding, cardRecord, cardRefused, defaultFundingSourceId, ngnSettlementAccountId, publicCard, sudoCardPayload, sudoCardholderPayload, sudoFailure } from "../rails/cards";

const customer = { first_name: "Chijioke", last_name: "Ugwu", email: "c@example.com", phone: "09155710603", external_ref: "u1" };

describe("temporary Monex and KeshPay card reveal", () => {
  const monex = "0c619308-f625-4ceb-9fa3-b3173d524aff", keshpay = "f3859de2-2097-425d-9f72-36c2f425c8b4";
  const card = { id: "card1", partner_id: monex, status: "active", sudo_card_id: "507f1f77bcf86cd799439011" };
  const raw = { statusCode: 200, data: { number: "4111111111111111", cvv2: "123", expiryMonth: "09", expiryYear: "2028", defaultPin: "4321", customer: { email: "private@example.com" } } };
  it("allows only the two existing businesses and can be switched off", () => {
    expect(directRevealAllowed(monex, "true")).toBe(true);
    expect(directRevealAllowed(keshpay, "true")).toBe(true);
    expect(directRevealAllowed("other", "true")).toBe(false);
    expect(directRevealAllowed(monex, "false")).toBe(false);
  });
  it("returns only card number, security code and expiry, never PIN or customer data", () => {
    expect(revealFields(raw)).toEqual({ number: "4111111111111111", cvv: "123", expiry: "09/28" });
    expect(revealFields({ ...raw, statusCode: 400 })).toBeNull();
    expect(revealFields({ data: { number: "4111****1111", cvv2: "***" } })).toBeNull();
  });
  it("records the view before fetching, with no secret in the record", async () => {
    const order: string[] = [];
    const sb = { from: (table: string) => ({ insert: async (row: unknown) => { expect(table).toBe("rails_card_access_log"); expect(row).toEqual({ card_id: card.id, partner_id: monex }); order.push("record"); return { error: null }; } }) };
    const r = await revealNairaCard(sb, monex, card, async () => { order.push("fetch"); return raw; });
    expect(order).toEqual(["record", "fetch"]);
    expect(r).toEqual({ status: 200, details: { number: "4111111111111111", cvv: "123", expiry: "09/28" } });
  });
  it("never fetches without a saved view record", async () => {
    let fetched = false;
    const sb = { from: () => ({ insert: async () => ({ error: { message: "unavailable" } }) }) };
    expect(await revealNairaCard(sb, monex, card, async () => { fetched = true; return raw; })).toEqual({ status: 503, error: "access_log_unavailable" });
    expect(fetched).toBe(false);
  });
  it("refuses another business's card and a closed card before any access", async () => {
    const sb = { from: () => { throw new Error("must not access"); } };
    expect(await revealNairaCard(sb, keshpay, card)).toEqual({ status: 404, error: "not_found" });
    expect(await revealNairaCard(sb, monex, { ...card, status: "canceled" })).toEqual({ status: 409, error: "card_not_ready" });
  });
  it("never returns a failed provider's raw response or thrown error", async () => {
    const sb = { from: () => ({ insert: async () => ({ error: null }) }) };
    expect(await revealNairaCard(sb, monex, card, async () => ({ secret: "private" }))).toEqual({ status: 502, error: "card_details_unavailable" });
    expect(await revealNairaCard(sb, monex, card, async () => { throw new Error("private"); })).toEqual({ status: 502, error: "card_details_unavailable" });
  });
});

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
  it("shows a bank-tied card the bank account's spendable balance", () => {
    expect(bankSpendable({ accountBalance: 900, lienBalance: 0 })).toBe("900.00");
    expect(bankSpendable({ accountBalance: "1500.5", lienBalance: 200 })).toBe("1300.50");
    expect(bankSpendable({ accountBalance: 0 })).toBe("0.00");
    expect(bankSpendable({ accountBalance: 50, lienBalance: 80 })).toBe("0.00");
  });
  it("shows a prepaid card the balance of its own account", () => {
    expect(providerSpendable({ availableBalance: 468.25, currentBalance: 0 })).toBe("468.25");
    expect(providerSpendable({ availableBalance: "0" })).toBe("0.00");
  });
  it("gives no balance rather than a guess when the figure is missing or unreadable", () => {
    for (const a of [null, undefined, {}, { accountBalance: null }, { accountBalance: "" }, { accountBalance: "abc" }]) expect(bankSpendable(a)).toBeNull();
    for (const b of [null, {}, { currentBalance: 20 }, { availableBalance: "n/a" }]) expect(providerSpendable(b)).toBeNull();
  });
  it("puts the balance on the card itself, as a two-decimal amount or nothing", () => {
    expect(withBalance({ id: "c1" }, "900.00")).toEqual({ id: "c1", balance: "900.00" });
    for (const b of [null, undefined, "", "abc", "12", "-5.00"]) expect(withBalance({ id: "c1" }, b as any).balance).toBeNull();
  });
  it("asks for a balance only on a card that exists and is not closed", () => {
    for (const s of ["active", "inactive"]) expect(readsBalance({ status: s })).toBe(true);
    for (const s of ["pending", "failed", "terminated", "canceled"]) expect(readsBalance({ status: s })).toBe(false);
  });
  it("filters a card list by naira or dollars and ignores anything else", () => {
    expect(cardListCurrency("usd")).toBe("USD");
    expect(cardListCurrency("NGN")).toBe("NGN");
    for (const v of [null, "", "eur", "ngn,usd"]) expect(cardListCurrency(v)).toBeNull();
  });
  it("never calls a freeze or a load done when the provider refused inside a good answer", () => {
    expect(sudoDone({ ok: true, data: { statusCode: 200, data: {} } })).toBe(true);
    expect(sudoDone({ ok: true, data: { data: {} } })).toBe(true);
    expect(sudoDone({ ok: true, data: { statusCode: 400, message: "no" } })).toBe(false);
    expect(sudoDone({ ok: false, data: {} })).toBe(false);
  });
  it("reads the card's balance account from Sudo", () => {
    expect(cardAccountId({ account: "acc1" })).toBe("acc1");
    expect(cardAccountId({ account: { _id: "acc2" } })).toBe("acc2");
    expect(cardAccountId({})).toBeNull();
  });
});

describe("card requests the provider refuses", () => {
  it("always names a card brand, the caller's when given", () => {
    expect(sudoCardPayload("cus", "acc", null).brand).toBe("Verve");
    expect(sudoCardPayload("cus", "acc", null, "AfriGo").brand).toBe("AfriGo");
  });
  it("reads a refusal carried in the body of a 201", () => {
    expect(cardRefused({ ok: true, status: 201, data: { statusCode: 400, message: "Customer not found." } })).toBe(true);
    expect(cardRefused({ ok: true, status: 201, data: { statusCode: 500 } })).toBe(false);
    expect(cardRefused({ ok: true, status: 201, data: { data: { _id: "c" } } })).toBe(false);
  });
  it("logs a list of field complaints but shows the caller only a single sentence", () => {
    const list = sudoFailure({ status: 400, data: { statusCode: 400, message: ["brand should not be empty", "brand must be a string"] } });
    expect(list).toEqual({ http: 400, body_status: 400, note: "brand should not be empty; brand must be a string", message: null });
    const one = sudoFailure({ status: 201, data: { statusCode: 400, message: "Customer not found." } });
    expect(one.message).toBe("Customer not found.");
    expect(sudoFailure({ status: 502, data: "<html>" })).toEqual({ http: 502, body_status: null, note: "", message: null });
  });
  it("never repeats a number or an email from the provider's words", () => {
    const f = sudoFailure({ status: 400, data: { message: "Account 5010108009 of ada@example.com is not active" } });
    expect(f.message).toBe("Account [number] of [email] is not active");
    expect(f.note).toBe(f.message);
  });
  it("picks the standing funding source, never a gateway or a switched-off one", () => {
    expect(defaultFundingSourceId({ data: [{ _id: "g", type: "gateway", status: "active" }, { _id: "x", type: "default", status: "inactive", isDefault: true }, { _id: "d", type: "default", status: "active", isDefault: true }] })).toBe("d");
    expect(defaultFundingSourceId({ data: [{ _id: "g", type: "gateway", status: "active" }] })).toBeNull();
  });
});
