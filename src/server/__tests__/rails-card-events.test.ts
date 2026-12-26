import { beforeEach, describe, expect, it, vi } from "vitest";
import { cardTransaction, publicCardLedgerTransaction, declineReason, sudoCardEvent, sudoWebhookToken } from "../rails/card-events";

const card = { id: "rails-card-1", customer_id: "cust-1" };
const purchase = {
  _id: "evt-1", type: "transaction.created", environment: "production",
  data: { _id: "d-1", object: {
    _id: "txn-1", card: "sudo-card-1", customer: "sudo-cus", account: "sudo-acc", amount: -2500, fee: 5, currency: "NGN", type: "capture",
    merchant: { name: "Paystack", category: "5399", city: "Ikeja GRA ", state: "-", country: "NG", merchantId: "-" },
    transactionMetadata: { channel: "web", type: "purchase", reference: "ref-88" }, createdAt: "2026-12-15T09:00:00.000Z",
  } },
};
const otp = { _id: "evt-otp", type: "authorization.code", data: { object: { code: "734715", card: {
  _id: "sudo-card-1", maskedPan: "506099******4021",
  customer: { name: "John Doe", phoneNumber: "+2348012345678", individual: { identity: { type: "BVN", number: "22212345678" } } },
  account: { accountNumber: "1000123456" },
} } } };

describe("card activity projection", () => {
  it("shows a purchase as a debit with merchant, channel and reference", () => {
    expect(cardTransaction(purchase.data.object, card)).toEqual({
      id: "txn-1", card_id: "rails-card-1", customer_id: "cust-1", type: "capture", direction: "debit",
      amount: "2500.00", currency: "ngn", purchase_amount: "2495.00", fee: "5.00",
      merchant: { name: "Paystack", category: "5399", city: "Ikeja GRA", country: "NG" },
      channel: "web", reference: "ref-88", created_at: "2026-12-15T09:00:00.000Z",
      explanation: "₦2,495.00 · Card fee ₦5.00 · Total ₦2,500.00.",
    });
  });
  it("combines all card costs into one fee", () => {
    // The two payments made on a Keshpay card on 24 Dec 2026, as the card provider reported them.
    const pos = cardTransaction({ _id: "t-pos", amount: -7.38, merchantAmount: -2, fee: -5, vat: -0.38, currency: "NGN", type: "capture", merchant: { name: "MX10152, 3IPG0001", category: "3401", country: "NG" }, transactionMetadata: { channel: "pos" } }, card);
    expect(pos).toMatchObject({ amount: "7.38", purchase_amount: "2.00", fee: "5.38", direction: "debit" });
    expect(pos.explanation).toBe("₦2.00 · Card fee ₦5.38 · Total ₦7.38.");
    // A shop the network names only by a number is not named.
    const web = cardTransaction({ _id: "t-web", amount: -6.38, merchantAmount: -1, fee: -5, vat: -0.38, currency: "NGN", type: "capture", merchant: { name: "261224014639532849", category: "7399" }, transactionMetadata: { channel: "web" } }, card);
    expect(web.explanation).toBe("₦1.00 · Card fee ₦5.38 · Total ₦6.38.");
    expect(Number(web.purchase_amount) + Number(web.fee)).toBeCloseTo(Number(web.amount), 2);
    // No charge, no extra sentence; a refund says the money came back.
    expect(cardTransaction({ _id: "t3", amount: -1500, merchantAmount: -1500, currency: "NGN", merchant: { name: "Shoprite" } }, card).explanation).toBe("₦1,500.00 · Card fee ₦0.00 · Total ₦1,500.00.");
    expect(cardTransaction({ _id: "t4", amount: 1500, currency: "NGN", type: "refund", merchant: { name: "Shoprite" } }, card).explanation).toBe("₦1,500.00 returned to your card.");
  });
  it("returns a single ₦20 combined fee without revealing internal costs", () => {
    const pos = cardTransaction({ _id: "t-float", amount: -7.38, merchantAmount: -2, fee: -5, vat: -0.38, currency: "NGN", type: "capture", merchant: { name: "MX10152, 3IPG0001", category: "3401", country: "NG" }, transactionMetadata: { channel: "pos" } }, { ...card, quarter_fee: "14.62" });
    expect(pos).toMatchObject({ amount: "22.00", purchase_amount: "2.00", fee: "20.00" });
    expect(pos.explanation).toBe("₦2.00 · Card fee ₦20.00 · Total ₦22.00.");
    for (const key of ["vat", "quarter_fee", "total_fee", "provider_fee"]) expect(pos).not.toHaveProperty(key);
    expect(Number(pos.purchase_amount) + Number(pos.fee)).toBe(Number(pos.amount));
  });
  it("hides internal allocation in general partner ledger records too", () => {
    const row = publicCardLedgerTransaction({ id: "tx", kind: "card_purchase", amount: "305.38", fee: "14.62", provider: "sudo", platform_share: "14.62", details: { provider_fee: "5.00", provider_vat: "0.38", quarter_fee: "14.62" } });
    expect(row).toEqual({ id: "tx", kind: "card_purchase", amount: "320.00", purchase_amount: "300.00", fee: "20.00" });
    const bank = { kind: "bank_transfer", amount: "300.00", fee: "10.00" };
    expect(publicCardLedgerTransaction(bank)).toBe(bank);
  });
  it("preserves an old charged fee rather than repricing history", () => {
    const old = cardTransaction({ amount: -305.38, merchantAmount: -300, fee: -5, vat: -0.38, currency: "NGN" }, { ...card, quarter_fee: "4.62" });
    expect(old).toMatchObject({ purchase_amount: "300.00", fee: "10.00", amount: "310.00" });
  });
  it("never prints a breakdown that does not add up to what left the card", () => {
    // The shop's figure equal to the total, with charges beside it: the shop's part is what is left after the charges.
    const odd = cardTransaction({ _id: "t5", amount: -10, merchantAmount: -10, fee: -5, vat: -0.375, currency: "NGN", merchant: { name: "Jumia" } }, card);
    expect(Number(odd.purchase_amount) + Number(odd.fee)).toBeCloseTo(Number(odd.amount), 1);
    // A shop charging in another currency: its figure is never shown as naira.
    const abroad = cardTransaction({ _id: "t6", amount: -1605.38, merchantAmount: -1, merchantCurrency: "USD", fee: -5, vat: -0.38, currency: "NGN", merchant: { name: "Netflix" }, transactionMetadata: { channel: "web" } }, card);
    expect(abroad.purchase_amount).toBe("1600.00");
    expect(abroad.explanation).toBe("₦1,600.00 · Card fee ₦5.38 · Total ₦1,605.38.");
    // Charges larger than the total cannot be reconciled: only the total is said.
    expect(cardTransaction({ _id: "t7", amount: -3, fee: -5, vat: -0.38, currency: "NGN", merchant: { name: "Jumia" } }, card).explanation).toBe("Total ₦3.00.");
  });
  it("explains a refused payment without the issuer's wording", () => {
    // A float card's refusal may carry the figure only in the pending request; with no figure at all, none is printed.
    expect(sudoCardEvent({ type: "authorization.declined", data: { object: { _id: "a8", card: "sudo-card-1", amount: 0, pendingRequest: { amount: 40 }, currency: "NGN" } } })!.build(card).data["explanation"]).toBe("A payment of ₦40.00 was not approved. Card issuer declined the transaction. No money was taken.");
    expect(sudoCardEvent({ type: "authorization.declined", data: { object: { _id: "a7", card: "sudo-card-1", amount: 0, currency: "NGN" } } })!.build(card).data["explanation"]).toBe("A payment was not approved. Card issuer declined the transaction. No money was taken.");
    const out = sudoCardEvent({ type: "authorization.declined", data: { object: { _id: "a9", card: "sudo-card-1", amount: 25.49, currency: "NGN", requestHistory: [{ narration: "No sufficient funds on acct 1000123456" }] } } })!.build(card);
    expect(out.data["explanation"]).toBe("A payment of ₦25.49 was not approved. Insufficient card balance. No money was taken.");
  });
  it("shows a refund as a credit", () => {
    const e = sudoCardEvent({ type: "transaction.refund", data: { object: { _id: "t2", card: "sudo-card-1", amount: 20005, fee: 5, currency: "NGN", type: "refund" } } });
    expect(e?.build(card)).toMatchObject({ type: "card.transaction.refunded", data: { direction: "credit", amount: "20005.00" } });
  });
  it("notifies partners of a refund delivered under transaction.created without adding a purchase fee", () => {
    const e = sudoCardEvent({ type: "transaction.created", data: { object: { _id: "refund1", card: "sudo-card-1", amount: 56.38, fee: 5, vat: 0.38, currency: "NGN", type: "refund" } } });
    expect(e?.build({ ...card, quarter_fee: "14.62" })).toMatchObject({ type: "card.transaction.refunded", data: { direction: "credit", amount: "56.38", explanation: "₦56.38 returned to your card." } });
  });
  it("maps Sudo events to partner event names", () => {
    expect(sudoCardEvent(purchase)?.build(card).type).toBe("card.transaction.successful");
    expect(sudoCardEvent({ type: "card.updated", data: { object: { _id: "sudo-card-1", status: "canceled" } } })).toMatchObject({ sudoCardId: "sudo-card-1", status: "canceled" });
    expect(sudoCardEvent({ type: "authorization.request", data: { object: { card: "sudo-card-1" } } })).toBeNull();
    expect(sudoCardEvent({ type: "transfer.updated", data: { object: {} } })).toBeNull();
  });
  it("reports a decline with a safe reason, never the issuer's wording", () => {
    const declined = { type: "authorization.declined", data: { object: { _id: "a1", card: "sudo-card-1", amount: -25.49, currency: "NGN", merchant: {}, requestHistory: [{ reason: "not_allowed", narration: "No sufficient funds on acct 1000123456" }] } } };
    const out = sudoCardEvent(declined)!.build(card);
    expect(out).toMatchObject({ type: "card.transaction.declined", data: { amount: "25.49", status: "declined", reason: "Insufficient card balance.", merchant: null } });
    expect(JSON.stringify(out)).not.toContain("1000123456");
    expect(declineReason({ requestHistory: [{ reason: "not_allowed" }] })).toBe("Transaction not allowed on this card.");
    expect(declineReason({})).toBe("Card issuer declined the transaction.");
  });
  it("sends the one-time code to the partner but never keeps it or the cardholder's details", () => {
    const e = sudoCardEvent(otp)!;
    expect(e.build(card)).toEqual({ type: "card.authorization_code", data: { card_id: "rails-card-1", customer_id: "cust-1", code: "734715" } });
    const kept = JSON.stringify(e.stored(card));
    for (const secret of ["734715", "22212345678", "+2348012345678", "1000123456", "John Doe"]) expect(kept).not.toContain(secret);
    expect(JSON.stringify(e.build(card))).not.toContain("22212345678");
  });
  it("reads the Sudo token from the Authorization header, with or without Bearer", () => {
    expect(sudoWebhookToken("Bearer abc", null)).toBe("abc");
    expect(sudoWebhookToken("abc", null)).toBe("abc");
    expect(sudoWebhookToken(null, "q")).toBe("q");
  });
});

// ───── webhook handler ─────
const state = vi.hoisted(() => ({
  events: [] as Record<string, any>[],
  cards: [] as Record<string, any>[],
  partnerFetch: vi.fn(),
}));
vi.mock("@/server/service-api.server", () => ({ json: (data: unknown, status = 200) => Response.json(data, { status }), verifyServiceKey: () => null }));
vi.mock("../rails/providers.server", () => ({
  hmacHex: async (secret: string, value: string) => `sig(${secret}|${value.length})`,
  safeEqual: (a: string, b: string) => a === b,
  sha256Hex: async (value: string) => `sha-${value.length}`,
  safeHaven: vi.fn(), quidax: vi.fn(), sudo: vi.fn(), safeHavenConfigured: () => true, quidaxConfigured: () => true, sudoConfigured: () => true, randomToken: () => "unused",
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: Record<string, unknown> = {};
    let op: "select" | "insert" | "update" = "select";
    let values: Record<string, any> = {};
    const resolve = () => {
      if (table === "rails_webhook_events") {
        const hit = state.events.find((e) => e["provider"] === (values["provider"] ?? filters["provider"]) && e["event_id"] === (values["event_id"] ?? filters["event_id"]));
        if (op === "insert") { if (hit) return { data: null, error: { code: "23505" } }; state.events.push({ processed_at: null, ...values }); return { data: values, error: null }; }
        if (op === "update" && hit) Object.assign(hit, values);
        return { data: hit ?? null, error: null };
      }
      if (table === "rails_cards") {
        const hit = state.cards.find((c) => (filters["sudo_card_id"] ? c["sudo_card_id"] === filters["sudo_card_id"] : c["id"] === filters["id"]));
        if (op === "update" && hit) Object.assign(hit, values);
        return { data: hit ?? null, error: null };
      }
      if (table === "rails_partners") return { data: { webhook_url: "https://partner.example/hook", webhook_secret: "whsec_test" }, error: null };
      return { data: null, error: null };
    };
    const q: any = {
      select: () => q, insert: (v: Record<string, any>) => { op = "insert"; values = v; return q; }, update: (v: Record<string, any>) => { op = "update"; values = v; return q; },
      eq: (k: string, v: unknown) => { filters[k] = v; return q; }, maybeSingle: async () => resolve(), single: async () => resolve(),
      then: (yes: (v: unknown) => unknown, no?: (r: unknown) => unknown) => Promise.resolve(resolve()).then(yes, no),
    };
    return q;
  },
} }));

import { handleRailsWebhook } from "../rails/router.server";

const TOKEN = "sudo-webhook-test-token-123";
const post = (body: unknown, auth: string | null = TOKEN) => handleRailsWebhook(new Request("https://api.example/api/public/rails/webhooks/sudo", {
  method: "POST", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}) }, body: JSON.stringify(body),
}), "sudo");

describe("Sudo card webhook", () => {
  beforeEach(() => {
    state.events = []; state.cards = [{ id: "rails-card-1", partner_id: "p1", customer_id: "cust-1", sudo_card_id: "sudo-card-1", status: "active" }];
    state.partnerFetch = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", state.partnerFetch);
    process.env["SUDO_WEBHOOK_TOKEN"] = TOKEN;
  });

  it("rejects a missing or wrong token", async () => {
    expect((await post(purchase, null)).status).toBe(401);
    expect((await post(purchase, "wrong")).status).toBe(401);
    delete process.env["SUDO_WEBHOOK_TOKEN"];
    expect((await post(purchase, "")).status).toBe(401);
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });
  it("sends a signed purchase alert to the card's partner once", async () => {
    expect(await (await post(purchase)).json()).toEqual({ ok: true, delivered: true });
    expect(await (await post(purchase)).json()).toEqual({ ok: true, duplicate: true });
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
    const [url, init] = state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://partner.example/hook");
    expect(JSON.parse(String(init.body))).toMatchObject({ type: "card.transaction.successful", data: { card_id: "rails-card-1", amount: "2500.00", direction: "debit" } });
    expect((init.headers as Record<string, string>)["X-Rails-Signature"]).toMatch(/^t=\d+,s=sig\(whsec_test\|/);
  });
  it("ignores cards Rails did not issue", async () => {
    const other = { ...purchase, data: { object: { ...purchase.data.object, card: "someone-elses-card" } } };
    expect(await (await post(other)).json()).toEqual({ ok: true, ignored: true });
    expect(state.events).toHaveLength(0);
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });
  it("delivers a one-time code without saving it", async () => {
    await post(otp);
    const [, init] = state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).data.code).toBe("734715");
    expect(JSON.stringify(state.events)).not.toContain("734715");
  });
  it("sends again when the partner did not accept the first delivery", async () => {
    state.partnerFetch.mockResolvedValueOnce(new Response("down", { status: 500 }));
    expect((await post(purchase)).status).toBe(502);
    // An immediate overlap is not sent twice; a later re-send is.
    state.events[0]!["created_at"] = new Date().toISOString();
    expect((await post(purchase)).status).toBe(202);
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
    state.events[0]!["created_at"] = new Date(Date.now() - 60_000).toISOString();
    expect(await (await post(purchase)).json()).toEqual({ ok: true, delivered: true });
    expect(state.partnerFetch).toHaveBeenCalledTimes(2);
  });
  it("saves a card's new status", async () => {
    await post({ type: "card.updated", data: { object: { _id: "sudo-card-1", status: "canceled" } } });
    expect(state.cards[0]?.["status"]).toBe("canceled");
  });
});
