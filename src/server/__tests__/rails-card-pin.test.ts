import { describe, expect, it } from "vitest";
import { CardPinInput, pinChanged, pinRefusal, sudoPinPayload } from "../rails/cards";
import { CardPinChangeInput } from "../rails/bank";
import { cardPinAlert, cardPinAlertKey, mayAlert } from "../rails/customer-alert";

describe("a card's own PIN", () => {
  it("takes the current and the new PIN as 4 digits each, and never the same PIN twice", () => {
    expect(CardPinInput.safeParse({ old_pin: "1234", new_pin: "4321" }).success).toBe(true);
    expect(CardPinInput.safeParse({ old_pin: "1234", new_pin: "1234" }).success).toBe(false);
    expect(CardPinInput.safeParse({ old_pin: "123", new_pin: "4321" }).success).toBe(false);
    expect(CardPinInput.safeParse({ old_pin: "1234", new_pin: "43210" }).success).toBe(false);
    expect(CardPinInput.safeParse({ old_pin: 1234, new_pin: "4321" }).success).toBe(false);
    expect(CardPinInput.safeParse({ new_pin: "4321" }).success).toBe(false);
  });
  it("sends the card maker exactly the two PINs it asks for", () => {
    expect(sudoPinPayload({ old_pin: "1234", new_pin: "4321" })).toEqual({ oldPin: "1234", newPin: "4321" });
  });
  it("reads whether the starting PIN was replaced only from a true or false answer", () => {
    expect(pinChanged({ isDefaultPINChanged: true })).toBe(true);
    expect(pinChanged({ isDefaultPINChanged: false })).toBe(false);
    expect(pinChanged({})).toBeNull();
    expect(pinChanged(null)).toBeNull();
    expect(pinChanged({ isDefaultPINChanged: "true" })).toBeNull();
  });
  it("says the current PIN was wrong when the card maker names it", () => {
    expect(pinRefusal({ ok: false, status: 400, data: { statusCode: 400, message: "Incorrect old PIN." } })).toBe("incorrect_card_pin");
    expect(pinRefusal({ ok: true, status: 200, data: { statusCode: 400, message: "Incorrect old PIN." } })).toBe("incorrect_card_pin");
  });
  it("says the PIN is unchanged on any other plain refusal", () => {
    expect(pinRefusal({ ok: false, status: 400, data: { message: "Invalid card id." } })).toBe("card_pin_not_changed");
    expect(pinRefusal({ ok: false, status: 404, data: null })).toBe("card_pin_not_changed");
    expect(pinRefusal({ ok: false, status: 401, data: { message: "Unauthorized." } })).toBe("card_pin_not_changed");
  });
  it("never calls an unclear answer a refusal, because the card may have either PIN", () => {
    for (const status of [408, 409, 429, 500, 502, 503, 504]) expect(pinRefusal({ ok: false, status, data: null })).toBe("card_pin_unconfirmed");
    expect(pinRefusal({ ok: true, status: 200, data: { statusCode: 500, message: "Incorrect old PIN." } })).toBe("card_pin_unconfirmed");
    expect(pinRefusal({ ok: true, status: 200, data: {} })).toBe("card_pin_unconfirmed");
  });
  it("asks the bank's customer for the account PIN as well as the card's two PINs", () => {
    const id = "7d0c1a52-5b7e-4d0c-9a51-0d2f3b6c8e11";
    expect(CardPinChangeInput.safeParse({ card_id: id, pin: "1111", old_pin: "1234", new_pin: "4321" }).success).toBe(true);
    expect(CardPinChangeInput.safeParse({ card_id: id, old_pin: "1234", new_pin: "4321" }).success).toBe(false);
    expect(CardPinChangeInput.safeParse({ card_id: id, pin: "1111", old_pin: "1234", new_pin: "1234" }).success).toBe(false);
    expect(CardPinChangeInput.safeParse({ card_id: "x", pin: "1111", old_pin: "1234", new_pin: "4321" }).success).toBe(false);
  });
  it("always tells the customer a card PIN changed, without the PIN", () => {
    const a = cardPinAlert("Monex", "3543", "2026-12-24T08:30:00Z");
    expect(a.kind).toBe("pin_changed");
    expect(a.subject).toBe("Your Monex card PIN was changed");
    expect(a.rows[0]).toEqual(["Card", "Card ending 3543"]);
    expect(cardPinAlert("Monex", null, "2026-12-24T08:30:00Z").rows).toHaveLength(1);
    expect(mayAlert(a.kind, false)).toBe(true);
    expect(cardPinAlertKey("c1", 5)).toBe("qcardpin-c1-5");
  });
});
