import { describe, expect, it } from "vitest";
import { CardCloseInput, CardControlsInput, CardDisputeInput, cardAuthorization, cardClosed, disputeStatus, mergeControls, plainRefusal, publicDispute, readControls, sudoControlsPayload, withinDisputeWindow } from "../rails/card-controls";
import { declineReason, sudoCardEvent } from "../rails/card-events";
import { CardCloseRequest, CardLimitsInput, CardReportInput } from "../rails/bank";

const card = { id: "c1", customer_id: "u1" };
const declined = { _id: "6b2d707982b315b50afbed28", status: "closed", approved: false, amount: 255.38, fee: 5, vat: 0.38, currency: "NGN", merchantAmount: 250, merchantCurrency: "NGN", authorizationMethod: "online", createdAt: "2026-12-24T19:20:25.668Z", card: "s1", transactionMetadata: { channel: "web" }, merchant: { name: "31729699049", category: "7399", city: "Spotify", country: "NG" }, requestHistory: [{ approved: false, reason: "webhook_declined", narration: "Insufficient Funds", amount: 255.38 }], verification: { cvv: "match", pin: "match", expiry: "match" } };

describe("card controls", () => {
  it("a card with no controls of its own works everywhere and has no categories", () => {
    expect(readControls({})).toEqual({ channels: { atm: true, pos: true, web: true, mobile: true }, limits: [], allowed_categories: [], blocked_categories: [], custom: false });
  });
  it("reads the card's own controls as they are", () => {
    const now = readControls({ spendingControls: { channels: { atm: false, pos: true, web: true, mobile: true }, allowedCategories: [], blockedCategories: ["7995"], spendingLimits: [{ amount: 100000, interval: "monthly", categories: [] }] } });
    expect(now.channels.atm).toBe(false);
    expect(now.blocked_categories).toEqual(["7995"]);
    expect(now.limits).toEqual([{ amount: "100000.00", interval: "monthly", categories: [] }]);
    expect(now.custom).toBe(true);
  });
  it("Quarter never adds a category: a change of channels and limits leaves both category lists empty", () => {
    const next = mergeControls(readControls({}), CardControlsInput.parse({ channels: { atm: false }, limits: [{ amount: "50000", interval: "daily" }] }));
    expect(next).toEqual({ channels: { atm: false, pos: true, web: true, mobile: true }, limits: [{ amount: "50000.00", interval: "daily", categories: [] }], allowed_categories: [], blocked_categories: [], custom: true });
    if ("error" in next) throw new Error("unexpected");
    expect(sudoControlsPayload(next)).toEqual({ channels: { atm: false, pos: true, web: true, mobile: true }, allowedCategories: [], blockedCategories: [], spendingLimits: [{ amount: 50000, interval: "daily", categories: [] }] });
  });
  it("replaces only the parts given and keeps the categories a business chose", () => {
    const now = readControls({ spendingControls: { channels: { atm: true, pos: true, web: true, mobile: true }, blockedCategories: ["7995", "7801"], spendingLimits: [{ amount: 3000, interval: "daily", categories: ["6011"] }] } });
    const next = mergeControls(now, CardControlsInput.parse({ channels: { web: false } }));
    if ("error" in next) throw new Error("unexpected");
    expect(next.blocked_categories).toEqual(["7995", "7801"]);
    expect(next.limits).toEqual([{ amount: "3000.00", interval: "daily", categories: ["6011"] }]);
    expect(next.channels).toEqual({ atm: true, pos: true, web: false, mobile: true });
  });
  it("refuses an allow-list and a block-list on one card", () => {
    const now = readControls({ spendingControls: { blockedCategories: ["7995"] } });
    expect(mergeControls(now, CardControlsInput.parse({ allowed_categories: ["5411"] }))).toHaveProperty("error");
    expect(mergeControls(now, CardControlsInput.parse({ allowed_categories: ["5411"], blocked_categories: [] }))).not.toHaveProperty("error");
  });
  it("takes whole naira, known intervals and 4-digit categories only", () => {
    expect(CardControlsInput.safeParse({ limits: [{ amount: "5000.00", interval: "per_authorization" }] }).success).toBe(true);
    expect(CardControlsInput.safeParse({ limits: [{ amount: "5000.50", interval: "daily" }] }).success).toBe(false);
    expect(CardControlsInput.safeParse({ limits: [{ amount: "0", interval: "daily" }] }).success).toBe(false);
    expect(CardControlsInput.safeParse({ limits: [{ amount: "10000001", interval: "daily" }] }).success).toBe(false);
    expect(CardControlsInput.safeParse({ limits: [{ amount: "5000", interval: "hourly" }] }).success).toBe(false);
    expect(CardControlsInput.safeParse({ limits: [{ amount: "5000", interval: "daily" }, { amount: "6000", interval: "daily" }] }).success).toBe(false);
    expect(CardControlsInput.safeParse({ blocked_categories: ["79955"] }).success).toBe(false);
    expect(CardControlsInput.safeParse({}).success).toBe(false);
    expect(CardControlsInput.safeParse({ channels: { web: false }, status: "canceled" }).success).toBe(false);
  });
  it("the bank's customer approves limits with the account PIN, and a daily limit is never above the monthly one", () => {
    const id = "7d0c1a52-5b7e-4d0c-9a51-0d2f3b6c8e11", channels = { atm: true, pos: true, web: true, mobile: true };
    expect(CardLimitsInput.safeParse({ card_id: id, pin: "1111", channels, daily: "5000", monthly: "" }).success).toBe(true);
    expect(CardLimitsInput.safeParse({ card_id: id, channels, daily: "5000", monthly: "" }).success).toBe(false);
    expect(CardLimitsInput.safeParse({ card_id: id, pin: "1111", channels, daily: "5000", monthly: "4000" }).success).toBe(false);
    expect(CardLimitsInput.safeParse({ card_id: id, pin: "1111", channels, daily: "50.5", monthly: "" }).success).toBe(false);
  });
});

describe("refused payments", () => {
  it("shows the shop's amount and a plain reason, never the card maker's charges or wording", () => {
    const a = cardAuthorization(declined, card);
    expect(a.status).toBe("declined");
    expect(a.amount).toBe("250.00");
    expect(a.reason).toBe("Insufficient card balance.");
    expect(a.explanation).toBe("A payment of ₦250.00 was not approved. Insufficient card balance. No money was taken.");
    expect(a).not.toHaveProperty("fee");
    expect(a).not.toHaveProperty("vat");
    expect(JSON.stringify(a)).not.toContain("webhook_declined");
    expect(JSON.stringify(a)).not.toContain("255.38");
  });
  it("tells approved, waiting and refused requests apart", () => {
    expect(cardAuthorization({ ...declined, approved: true, status: "approved" }, card).status).toBe("approved");
    expect(cardAuthorization({ ...declined, approved: true, status: "approved" }, card).reason).toBeNull();
    expect(cardAuthorization({ ...declined, approved: false, status: "pending" }, card).status).toBe("pending");
  });
  it("names a wrong PIN, security code or expiry date, and a fraud stop", () => {
    expect(declineReason({ verification: { pin: "mismatch" } })).toBe("Wrong card PIN.");
    expect(declineReason({ verification: { pin: "match", cvv: "no_match" } })).toBe("Wrong security code.");
    expect(declineReason({ verification: { expiry: "mismatch" } })).toBe("Wrong expiry date.");
    expect(declineReason({ requestHistory: [{ reason: "suspected_fraud" }] })).toBe("Stopped as a possible fraud attempt.");
    expect(declineReason({ verification: { pin: "match", cvv: "match", expiry: "not_provided" } })).toBe("Card issuer declined the transaction.");
  });
  it("a business is told the shop's amount for a refused payment", () => {
    const e = sudoCardEvent({ type: "authorization.declined", data: { object: declined } })!.build(card);
    expect(e.data["amount"]).toBe("250.00");
    expect(e.data["explanation"]).toBe("A payment of ₦250.00 was not approved. Insufficient card balance. No money was taken.");
  });
});

describe("reporting a payment", () => {
  it("needs the payment, one of the card maker's reasons and a real explanation", () => {
    const ok = { transaction_id: "6b2d85b082b315b50afbedba", reason: "duplicate", explanation: "I was charged twice for one order." };
    expect(CardDisputeInput.safeParse(ok).success).toBe(true);
    expect(CardDisputeInput.safeParse({ ...ok, reason: "changed_my_mind" }).success).toBe(false);
    expect(CardDisputeInput.safeParse({ ...ok, explanation: "bad" }).success).toBe(false);
    expect(CardDisputeInput.safeParse({ ...ok, transaction_id: "abc" }).success).toBe(false);
    expect(CardReportInput.safeParse({ card_id: "7d0c1a52-5b7e-4d0c-9a51-0d2f3b6c8e11", ...ok }).success).toBe(true);
  });
  it("can be made for a day after the payment, and not after", () => {
    const now = Date.parse("2026-12-25T12:00:00Z");
    expect(withinDisputeWindow("2026-12-24T12:30:00Z", now)).toBe(true);
    expect(withinDisputeWindow("2026-12-24T11:59:00Z", now)).toBe(false);
    expect(withinDisputeWindow(null, now)).toBe(false);
    expect(withinDisputeWindow("not a date", now)).toBe(false);
  });
  it("never shows the card maker's own reference, and a report on its way is not called submitted", () => {
    const row = { id: "d1", card_id: "c1", customer_id: "u1", sudo_transaction_id: "t1", sudo_dispute_id: "s9", reason: "duplicate", explanation: "Charged twice.", status: "unconfirmed", created_at: "a", updated_at: "b", partner_id: "p1" };
    const shown = publicDispute(row);
    expect(shown.status).toBe("being_submitted");
    expect(shown.transaction_id).toBe("t1");
    expect(JSON.stringify(shown)).not.toContain("s9");
    expect(shown).not.toHaveProperty("partner_id");
    expect(publicDispute({ ...row, status: "resolved" }).status).toBe("resolved");
  });
  it("keeps the card maker's status only when it is a plain word", () => {
    expect(disputeStatus("Pending")).toBe("pending");
    expect(disputeStatus("under review")).toBe("under_review");
    expect(disputeStatus(undefined)).toBe("submitted");
    expect(disputeStatus("<b>x</b>")).toBe("submitted");
    expect(disputeStatus("sending")).toBe("submitted");
  });
  it("only an outright no counts as refused", () => {
    expect(plainRefusal({ ok: false, status: 400, data: null })).toBe(true);
    expect(plainRefusal({ ok: true, status: 200, data: { statusCode: 422 } })).toBe(true);
    for (const status of [408, 409, 429, 500, 502, 504]) expect(plainRefusal({ ok: false, status, data: null })).toBe(false);
    expect(plainRefusal({ ok: true, status: 200, data: {} })).toBe(false);
  });
});

describe("closing a card", () => {
  it("is only for a lost or stolen card, and the customer approves it with the account PIN", () => {
    expect(CardCloseInput.safeParse({ reason: "lost" }).success).toBe(true);
    expect(CardCloseInput.safeParse({ reason: "stolen" }).success).toBe(true);
    expect(CardCloseInput.safeParse({ reason: "unused" }).success).toBe(false);
    expect(CardCloseInput.safeParse({}).success).toBe(false);
    const id = "7d0c1a52-5b7e-4d0c-9a51-0d2f3b6c8e11";
    expect(CardCloseRequest.safeParse({ card_id: id, pin: "1111", reason: "lost" }).success).toBe(true);
    expect(CardCloseRequest.safeParse({ card_id: id, reason: "lost" }).success).toBe(false);
  });
  it("knows a closed card by any of the card maker's words for it", () => {
    for (const s of ["canceled", "cancelled", "terminated"]) expect(cardClosed(s)).toBe(true);
    for (const s of ["active", "inactive", "pending", null]) expect(cardClosed(s)).toBe(false);
  });
});
