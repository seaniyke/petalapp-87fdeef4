import { describe, expect, it } from "vitest";
import { attachedSource, balanceAnswer, cardPurchaseFee, declineCode, floatSettlement, gatewayAnswer, gatewayRequest, payable } from "../rails/card-float";
import { publicCard } from "../rails/cards";
import { settleFloatCard } from "../rails/card-float.server";
import { computeFee, effectiveSchedule, fromUnits, ruleFor, type FeeSchedule } from "../rails/economics";

const ask = (over: Record<string, unknown> = {}) => ({
  type: "authorization.request",
  data: { object: { _id: "auth1", card: { _id: "card1", fundingSource: { type: "gateway" } }, amount: 0, fee: 5, vat: 0, currency: "NGN", merchantAmount: 1000, merchant: { name: "Shop", category: "5411" }, transactionMetadata: { channel: "web" }, pendingRequest: { amount: 1005, currency: "NGN", merchantAmount: 1000 }, ...over } },
});

describe("float cards: what the card provider asks", () => {
  it("holds the whole charge, purchase plus the provider's fee", () => {
    const r = gatewayRequest(ask());
    expect(r).toMatchObject({ kind: "authorize", sudoCardId: "card1", authId: "auth1", amount: 1005, currency: "NGN" });
    expect(r && r.kind === "authorize" && r.details).toMatchObject({ merchant: "Shop", channel: "web", purchase: 1000 });
  });
  it("adds purchase, fee and tax when no total is stated", () => {
    expect(gatewayRequest(ask({ pendingRequest: null, vat: 0.375 }))).toMatchObject({ amount: 1005.375 });
  });
  it("reads a balance enquiry by the card's own id", () => {
    expect(gatewayRequest({ type: "card.balance", data: { object: { _id: "card1" } } })).toEqual({ kind: "balance", sudoCardId: "card1" });
  });
  it("ignores anything it cannot identify", () => {
    expect(gatewayRequest(ask({ card: null }))).toBeNull();
    expect(gatewayRequest(ask({ _id: "" }))).toBeNull();
    expect(gatewayRequest({ type: "transaction.created", data: { object: { _id: "t" } } })).toBeNull();
    expect(gatewayRequest(null)).toBeNull();
  });
  it("puts only a positive naira amount to the balance", () => {
    expect(payable({ amount: 1005, currency: "NGN" })).toBe(true);
    expect(payable({ amount: 10, currency: "USD" })).toBe(false);
    expect(payable({ amount: 0, currency: "NGN" })).toBe(false);
  });
});

describe("float cards: what the card provider is told", () => {
  it("approves only an explicit approval", () => {
    expect(gatewayAnswer({ approved: true, reason: "approved" })).toEqual({ status: 200, body: { statusCode: 200, responseCode: "00", data: { responseCode: "00" } } });
    for (const r of [{ approved: "true" }, { approved: 1 }, {}, null, undefined]) expect(gatewayAnswer(r as never).status).toBe(400);
  });
  it("says not enough money, refused, or could not decide", () => {
    expect(gatewayAnswer({ approved: false, reason: "insufficient_funds" }).body).toMatchObject({ statusCode: 400, data: { responseCode: "51" } });
    expect(gatewayAnswer({ approved: false, reason: "card_inactive" }).body).toMatchObject({ data: { responseCode: "05" } });
    expect(gatewayAnswer(null).body).toMatchObject({ data: { responseCode: "96" } });
    expect(declineCode("not_allowed")).toBe("05");
  });
  it("answers a balance enquiry, never below zero, and refuses a card it does not keep", () => {
    expect(balanceAnswer("1234.50").body).toMatchObject({ statusCode: 200, data: { responseCode: "00", balance: 1234.5 } });
    expect(balanceAnswer(-20).body).toMatchObject({ data: { balance: 0 } });
    expect(balanceAnswer(null).status).toBe(400);
  });
});

describe("float cards: later alerts", () => {
  it("reads a completed payment, a refund and a hold that never completed", () => {
    expect(floatSettlement({ type: "transaction.created", data: { object: { _id: "tx1", authorization: "auth1", amount: -1005, fee: -5 } } })).toEqual({ event: "capture", auth: "auth1", tx: "tx1", amount: 1005, providerFee: 5, providerVat: 0 });
    expect(floatSettlement({ type: "transaction.refund", data: { object: { _id: "tx2", authorization: "auth1", amount: 1005, fee: 5 } } })).toEqual({ event: "refund", auth: "auth1", tx: "tx2", amount: 1005, providerFee: 5, providerVat: 0 });
    expect(floatSettlement({ type: "authorization.declined", data: { object: { _id: "auth1", amount: -1005 } } })).toEqual({ event: "release", auth: "auth1", tx: null, amount: 0, providerFee: 0, providerVat: 0 });
    expect(floatSettlement({ type: "card.updated", data: { object: { _id: "card1" } } })).toBeNull();
  });
  it("reads the funding source a new card was given", () => {
    expect(attachedSource({ fundingSource: "fs1" })).toBe("fs1");
    expect(attachedSource({ fundingSource: { _id: "fs1", type: "gateway" } })).toBe("fs1");
    expect(attachedSource({})).toBeNull();
  });
});

describe("float cards: total processing fee", () => {
  it("charges ₦20 in all when Sudo charges ₦5 plus ₦0.38 VAT, leaving ₦14.62 for Quarter", () => {
    expect(cardPurchaseFee(computeFee("0", ruleFor("card_purchase", null)), 5, 0.375)).toEqual({ quarterFee: "14.62", totalFee: "20.00", providerCost: "5.38" });
  });
  it("never adds a second ₦20 on top of the provider's charge, and never takes a negative margin", () => {
    expect(cardPurchaseFee(computeFee("0", ruleFor("card_purchase", null)), 25, 1.875)).toEqual({ quarterFee: "0.00", totalFee: "26.88", providerCost: "26.88" });
  });
  it("keeps the whole processing fee for Quarter", () => {
    expect(ruleFor("card_purchase", null)).toMatchObject({ flat: "20", partner_pct: 0, platform_only: true });
  });
});

describe("float cards: Quarter's recorded margin", () => {
  it("records ₦4.62 once for a completed purchase and nothing for a decline", async () => {
    const inserted: Record<string, any>[] = [];
    const sb = {
      rpc: async () => ({ data: { applied: true, partner_id: "p1", customer_id: "c1", quarter_fee: 4.62 }, error: null }),
      from: (table: string) => ({ insert: async (row: Record<string, any>) => { if (table === "rails_transactions") inserted.push(row); return { error: null }; } }),
    };
    const event = { type: "transaction.created", data: { object: { _id: "tx1", authorization: "auth1", amount: -7.38, fee: -5, vat: -0.38 } } };
    expect(await settleFloatCard(sb, "card1", event)).toEqual({ ok: true, quarterFee: "4.62" });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ kind: "card_purchase", amount: "7.38", fee: "4.62", partner_share: "0.00", platform_share: "4.62", status: "successful", idempotency_key: "card-purchase-tx1" });
    expect(inserted[0]?.details).toMatchObject({ provider_fee: "5.00", provider_vat: "0.38", quarter_fee: "4.62", total_card_fee: "10.00" });
    expect((await settleFloatCard(sb, "card1", { type: "authorization.declined", data: { object: { _id: "auth1", amount: 0 } } })).quarterFee).toBeNull();
    expect(inserted).toHaveLength(1);
  });
});

describe("float cards: price and label", () => {
  it("charges a float business its agreed ₦200 per card, all of it Quarter's", () => {
    const platform = { card_issuance: { flat: "500", partner_pct: 0 } };
    const schedule = effectiveSchedule(platform, { card_issuance: { flat: "200", partner_pct: 0 } });
    expect(computeFee("0", ruleFor("card_issuance", schedule))).toBe(computeFee("0", { flat: "200" }));
    expect(ruleFor("card_issuance", schedule).partner_pct).toBe(0);
  });
  it("labels a float card as such", () => {
    expect(publicCard({ id: "c", funding: "float" }).funding).toBe("float");
    expect(publicCard({ id: "c", funding: "account" }).funding).toBe("account");
    expect(publicCard({ id: "c" }).funding).toBe("prepaid");
  });
});

// Owner decision 24 Dec 2026: KeshPay pays ₦50 per card top-up (all Quarter's) on top of its ₦200 card price.
describe("KeshPay's negotiated card prices", () => {
  const saved = { card_issuance: { flat: 200, partner_pct: 0 }, card_topup: { flat: 50, partner_pct: 0 } } as unknown as FeeSchedule;
  const priced = effectiveSchedule(null, saved, {});
  it("charges ₦50 on a top-up whatever the amount", () => {
    expect(fromUnits(computeFee("800", ruleFor("card_topup", priced)), 2)).toBe("50.00");
    expect(fromUnits(computeFee("250000.50", ruleFor("card_topup", priced)), 2)).toBe("50.00");
  });
  it("keeps the card price at ₦200", () => {
    expect(fromUnits(computeFee("0", ruleFor("card_issuance", priced)), 2)).toBe("200.00");
  });
  it("leaves every other business's top-up free", () => {
    expect(fromUnits(computeFee("800", ruleFor("card_topup", effectiveSchedule(null, {}, {}))), 2)).toBe("0.00");
  });
});
