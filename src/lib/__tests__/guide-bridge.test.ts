import { describe, expect, it } from "vitest";
import { needsIsolation } from "../page-isolation";
import { BRIDGE, closeStage, createLedger, isSecretField, parseRequest, result, stateMessage, toolNames, trustedSender } from "../guide-bridge";

const ask = (over: Record<string, unknown> = {}) => ({
  type: BRIDGE.action, tool: "send_money", request_id: "ca_m3x9k2ab",
  parameters: { currency: "NGN", amount_kobo: 2500000, destination_account_number: "0123456789", destination_bank_name: "Access Bank", recipient_name: "Babatunde Adeleke" }, ...over,
});

describe("the names agreed with Custard AI", () => {
  it("uses Custard's three message names and three surfaces", () => {
    expect(BRIDGE).toEqual({ action: "quarter:action", result: "quarter:action_result", state: "quarter:state_update" });
    expect(toolNames("landing")).toEqual(["quarter_navigate", "quarter_simulate_crypto", "quarter_select_card_finish"]);
    expect(toolNames("partner_dashboard")).toEqual(["quarter_partner_action", "partner_step", "studio_part", "studio_build", "product_change", "product_undo", "product_status", "partner_change", "partner_report"]);
    expect(toolNames("customer_bank")).toEqual(expect.arrayContaining(["start_signup", "send_money", "pay_bill", "schedule_payment", "card_action", "quarter_bank_customer_action", "crypto_quote", "crypto_swap"]));
  });
});

describe("who may ask a page for something", () => {
  it("listens only to a script running in the page itself", () => {
    expect(trustedSender({ origin: "https://usequarter.com", own: "https://usequarter.com", sameWindow: true })).toBe(true);
  });
  it("ignores every other window and website, including Custard's own address and a site that frames the bank", () => {
    expect(trustedSender({ origin: "https://custardai.dev", own: "https://usequarter.com", sameWindow: false })).toBe(false);
    expect(trustedSender({ origin: "https://monex.example", own: "https://usequarter.com", sameWindow: false })).toBe(false);
    expect(trustedSender({ origin: "https://usequarter.com", own: "https://usequarter.com", sameWindow: false })).toBe(false);
  });
});

describe("what a page accepts", () => {
  it("reads Custard's transfer example", () => {
    expect(parseRequest(ask(), "customer_bank")).toEqual({ ok: true, request: { requestId: "ca_m3x9k2ab", tool: "send_money", params: {
      currency: "NGN", amount_kobo: 2500000, destination_account_number: "0123456789", destination_bank_name: "Access Bank", recipient_name: "Babatunde Adeleke" } } });
  });
  it("treats blank details as not given and leaves out details it does not know", () => {
    const r = parseRequest(ask({ parameters: { amount_kobo: "2500000", destination_bank_code: "", narration: "rent", favourite_colour: "blue" } }), "customer_bank");
    expect(r).toEqual({ ok: true, request: { requestId: "ca_m3x9k2ab", tool: "send_money", params: { amount_kobo: 2500000, narration: "rent" } } });
  });
  it("refuses a request that carries a PIN, a code or an identity number", () => {
    for (const secret of ["pin", "otp", "bvn", "nin", "cvv", "card_number", "transaction_pin", "password"]) {
      expect(parseRequest(ask({ parameters: { amount_kobo: 2500000, [secret]: "1234" } }), "customer_bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    }
    expect(isSecretField("destination_bank_code")).toBe(false);
  });
  it("refuses a request meant for another page, and names that do not exist", () => {
    expect(parseRequest(ask(), "landing")).toMatchObject({ ok: false, reason: "wrong_surface" });
    expect(parseRequest(ask({ tool: "send_money_now" }), "customer_bank")).toMatchObject({ ok: false, reason: "unknown_action", requestId: "ca_m3x9k2ab" });
    expect(parseRequest(ask({ tool: "constructor", parameters: {} }), "customer_bank")).toMatchObject({ ok: false, reason: "unknown_action" });
  });
  it("refuses malformed details, so nothing unexpected reaches a form", () => {
    expect(parseRequest(ask({ parameters: { amount_kobo: -5 } }), "customer_bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ parameters: { amount_kobo: 100.5 } }), "customer_bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ parameters: { destination_account_number: "12345" } }), "customer_bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ tool: "pay_bill", parameters: { category: "rent" } }), "customer_bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ tool: "partner_change", parameters: { change: "update_fee", fee_percent: 250 } }), "partner_dashboard")).toMatchObject({ ok: false, reason: "invalid_request" });
  });
  it("refuses a request with no usable id, and anything that is not a request", () => {
    expect(parseRequest(ask({ request_id: "x" }), "customer_bank")).toMatchObject({ ok: false, requestId: null });
    expect(parseRequest("quarter:action", "customer_bank")).toMatchObject({ ok: false, requestId: null });
    expect(parseRequest({ type: "quarter:copilot_action", tool: "send_money", request_id: "ca_m3x9k2ab" }, "customer_bank")).toMatchObject({ ok: false, requestId: null });
  });
  it("reads a bill, a card load, a crypto price and a dashboard change", () => {
    expect(parseRequest(ask({ tool: "pay_bill", parameters: { category: "Airtime", biller: "MTN", amount_kobo: 200000, customer_reference: "08031234567" } }), "customer_bank"))
      .toMatchObject({ ok: true, request: { params: { category: "airtime", biller: "MTN", amount_kobo: 200000, customer_reference: "08031234567" } } });
    expect(parseRequest(ask({ tool: "card_action", parameters: { action: "fund", card_currency: "usd", amount_minor: 5000, fund_from: "NGN" } }), "customer_bank"))
      .toMatchObject({ ok: true, request: { params: { action: "fund", card_currency: "USD", amount_minor: 5000, fund_from: "NGN" } } });
    expect(parseRequest(ask({ tool: "crypto_quote", parameters: { side: "buy", asset: "usdt", amount: "50000", amount_in: "NGN" } }), "customer_bank"))
      .toMatchObject({ ok: true, request: { params: { side: "buy", asset: "USDT", amount: 50000, amount_in: "NGN" } } });
    expect(parseRequest(ask({ tool: "partner_change", parameters: { change: "update_fee", fee_type: "crypto_exchange", fee_percent: 1.2 } }), "partner_dashboard"))
      .toMatchObject({ ok: true, request: { params: { change: "update_fee", fee_type: "crypto_exchange", fee_percent: 1.2 } } });
  });
});

describe("what a page reports back", () => {
  const req = { requestId: "ca_m3x9k2ab", tool: "send_money" };
  it("says nothing while the person is still looking at the form or the PIN pad", () => {
    expect(result("customer_bank", req, "prepared")).toBeNull();
    expect(result("customer_bank", req, "awaiting_approval")).toBeNull();
  });
  it("answers in Custard's three words, with the confirmed figures", () => {
    expect(result("customer_bank", req, "completed", { outcome: "successful" }, { amount: 25000, fee: 50, total: 25050, currency: "NGN" }))
      .toEqual({ type: "quarter:action_result", surface: "customer_bank", tool: "send_money", request_id: "ca_m3x9k2ab", status: "completed", outcome: "successful", amount: 25000, fee: 50, total: 25050, currency: "NGN" });
    expect(result("customer_bank", req, "shown")).toMatchObject({ status: "completed" });
    expect(result("customer_bank", req, "rejected", { reason: "not_offered" })).toMatchObject({ status: "failed", reason: "not_offered" });
    expect(result("customer_bank", req, "cancelled")).toMatchObject({ status: "cancelled" });
  });
  it("never lets a PIN, a card number or anything off the list leave with an answer", () => {
    const leaky = { amount: 25000, pin: "1234", card_number: "5399000011112222", new_balance: 159200, account_name: "Ada" } as Record<string, string | number>;
    const r = result("customer_bank", req, "completed", {}, leaky);
    expect(r).toMatchObject({ amount: 25000 });
    for (const k of ["pin", "card_number", "new_balance", "account_name"]) expect(r).not.toHaveProperty(k);
  });
  it("a refused payment stays open while the person can correct it, and ends as failed when they leave", () => {
    expect(result("customer_bank", req, "failed", { nothingMoved: true })).toBeNull();
    expect(closeStage("failed")).toBe("failed");
    expect(result("customer_bank", req, closeStage("failed"), {}, {}, true)).toMatchObject({ status: "failed" });
    expect(closeStage("awaiting_approval")).toBe("cancelled");
    expect(closeStage("prepared")).toBe("cancelled");
  });
  it("answers the same request again from memory, marked as a repeat", () => {
    const ledger = createLedger(2);
    expect(ledger.get("ca_m3x9k2ab")).toBeUndefined();
    ledger.set(result("customer_bank", req, "completed", { outcome: "pending" })!);
    expect(ledger.get("ca_m3x9k2ab")).toMatchObject({ status: "completed", outcome: "pending", repeat: true });
    ledger.set(result("customer_bank", { requestId: "ca_bbbbbbbb", tool: "open_tab" }, "shown")!);
    ledger.set(result("customer_bank", { requestId: "ca_cccccccc", tool: "open_tab" }, "shown")!);
    expect(ledger.get("ca_m3x9k2ab")).toBeUndefined();
  });
  it("tells the assistant where the person is in flat values, with the surface on every message and nothing secret", () => {
    const m = stateMessage("customer_bank", { partner_id: "p1", environment: "live", screen: "home", available_routes: ["home", "cards"], can_pay: true, open_form: null, pin: "1234", surface: "landing" }, ["send_money"]);
    expect(m).toEqual({ type: "quarter:state_update", surface: "customer_bank", partner_id: "p1", environment: "live", screen: "home", available_routes: ["home", "cards"], can_pay: true, available_actions: ["send_money"] });
  });
});

describe("the co-founder's own frame", () => {
  const own = "https://usequarter.com";
  it("is heard only when it is the frame this page opened and speaks from Custard AI's address", () => {
    expect(trustedSender({ origin: "https://custardai.dev", own, sameWindow: false, cofounderFrame: true })).toBe(true);
    expect(trustedSender({ origin: "https://custardai.dev", own, sameWindow: false, cofounderFrame: false })).toBe(false);
    expect(trustedSender({ origin: "https://custardai.dev.evil.io", own, sameWindow: false, cofounderFrame: true })).toBe(false);
    expect(trustedSender({ origin: "http://custardai.dev", own, sameWindow: false, cofounderFrame: true })).toBe(false);
    expect(trustedSender({ origin: own, own, sameWindow: false, cofounderFrame: true })).toBe(false);
  });
  it("may suggest switching a part of the bank on or off, as the co-founder sends it", () => {
    const ask = (parameters: unknown) => parseRequest({ type: "quarter:action", action: "app_action", tool: "studio_part", name: "studio_part", request_id: "xa_m3x9k2ab", from: "executive", parameters }, "partner_dashboard");
    expect(ask({ part: "cards", state: true })).toEqual({ ok: true, request: { requestId: "xa_m3x9k2ab", tool: "studio_part", params: { part: "cards", state: "on" } } });
    expect(ask({ part: "Helper", state: "off" })).toMatchObject({ ok: true, request: { params: { part: "helper", state: "off" } } });
    expect(ask({ part: "transfers", state: "off" })).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(ask({ part: "cards" })).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest({ type: "quarter:action", tool: "studio_part", request_id: "xa_m3x9k2ab", parameters: { part: "cards", state: "on" } }, "customer_bank")).toMatchObject({ ok: false, reason: "wrong_surface" });
  });
});

describe("which pages may show Custard AI's screens inside them", () => {
  it("leaves Quarter's pages open and keeps the engine's pages sealed", () => {
    for (const p of ["/", "/dashboard", "/dashboard/earnings", "/bank", "/bank/monex", "/embed/abc"]) expect(needsIsolation(p, false)).toBe(false);
    for (const p of ["/builder", "/admin", "/dashboards", "/banking", "/project/1"]) expect(needsIsolation(p, false)).toBe(true);
    expect(needsIsolation("/builder", true)).toBe(false);
  });
});
