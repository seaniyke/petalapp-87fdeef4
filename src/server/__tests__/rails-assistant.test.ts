import { describe, expect, it } from "vitest";
import { assistantContext, localPhone, modelInput, redact, resolveAction, restore, scrub, type AssistantFacts } from "../rails/assistant";

const facts: AssistantFacts = {
  partner: { name: "Monex" }, first_name: "Ada", has_bank: true, account: { balance: "12500.00" },
  level: { level: 1, name: "Starter", unlocks: ["transfers"], limits: { single_transfer: "50000", daily_transfer: "300000", max_balance: "300000" }, next: { level: 2, name: "Verified", requires: ["id_document_and_selfie"] } },
  upgrade: { state: "available" }, payments: { has_pin: true },
  cards: [{ currency: "ngn", brand: "Verve", status: "active" }],
  activity: [{ direction: "debit", amount: "5000.00", narration: "TRF to TUNDE BELLO 0123456789 GTB ref 08031234567", at: "2026-12-16" }],
  insights: [{ title: "This month so far", body: "₦5,000 sent in 1 transfer." }],
};

describe("the assistant never sees a customer's numbers (16 Dec 2026)", () => {
  it("hides an account number the customer types and keeps the amount", () => {
    const r = redact("Send 5,000 to 0123456789 at GTBank");
    expect(r.text).toBe("Send 5,000 to [REF1] at GTBank");
    expect(r.refs).toEqual(["0123456789"]);
  });
  it("hides phone numbers however they are written, card numbers and emails", () => {
    const r = redact("airtime for +234 803 123 4567, card 5399 8312 3456 7890, mail ada@example.com");
    expect(r.text).not.toMatch(/\d{4}/);
    expect(r.text).not.toContain("@");
    expect(r.refs).toEqual(["ada@example.com", "2348031234567", "5399831234567890"]);
  });
  it("leaves ordinary amounts alone", () => {
    expect(redact("can I send 2500000 today?").refs).toEqual([]);
  });
  it("sends nothing to the model that holds an account or phone number", () => {
    const { input } = modelInput(facts, [], "Send 20000 to 0123456789 and airtime to 08031234567");
    expect(input).not.toMatch(/\d{10}/);
    expect(input).toContain("TUNDE BELLO [hidden]");
    expect(input).toContain("Customer says: Send 20000 to [REF1] and airtime to [REF2]");
  });
  it("tells the model the balance and limits it needs to answer", () => {
    const text = assistantContext(facts);
    expect(text).toContain("NGN 12500.00");
    expect(text).toContain("per transfer 50000");
  });
  it("removes numbers from activity lines", () => {
    expect(scrub("NIP/0123456789/ADA")).toBe("NIP/[hidden]/ADA");
  });
});

describe("the assistant's answer is turned back into the customer's own numbers", () => {
  const refs = ["0123456789", "2348031234567"];
  it("fills the transfer form with the number the customer typed", () => {
    expect(resolveAction({ type: "send_money", amount: "20000", account_ref: "REF1", bank_name: "GTBank", phone_ref: null, network: null }, refs))
      .toEqual({ type: "send_money", amount: "20000", account_number: "0123456789", bank_name: "GTBank", phone: null, network: null });
  });
  it("writes a +234 phone the way the airtime form wants it", () => {
    expect(resolveAction({ type: "buy_airtime", amount: "500", account_ref: null, bank_name: null, phone_ref: "[REF2]", network: "MTN" }, refs)?.phone).toBe("08031234567");
    expect(localPhone("0123456789")).toBeNull();
  });
  it("fills nothing from a stand-in the customer never gave, or a number the model made up", () => {
    expect(resolveAction({ type: "send_money", amount: "100", account_ref: "REF9", bank_name: null, phone_ref: null, network: null }, refs)?.account_number).toBeNull();
    expect(resolveAction({ type: "send_money", amount: "100", account_ref: "0999999999", bank_name: null, phone_ref: null, network: null }, refs)?.account_number).toBeNull();
  });
  it("does not use a phone number as an account number", () => {
    expect(resolveAction({ type: "send_money", amount: "100", account_ref: "REF2", bank_name: null, phone_ref: null, network: null }, refs)?.account_number).toBeNull();
  });
  it("offers nothing when the answer is only talk", () => {
    expect(resolveAction({ type: "none", amount: null, account_ref: null, bank_name: null, phone_ref: null, network: null }, refs)).toBeNull();
  });
  it("shows the customer their own number in the reply", () => {
    expect(restore("I'll set up ₦20,000 to [REF1].", refs)).toBe("I'll set up ₦20,000 to 0123456789.");
  });
  it("ignores a stand-in the customer typed themselves", () => {
    expect(redact("send to REF1 and 0123456789")).toEqual({ text: "send to ref and [REF1]", refs: ["0123456789"] });
  });
});
