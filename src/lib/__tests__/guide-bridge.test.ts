import { describe, expect, it } from "vitest";
import { BRIDGE, closeStatus, createLedger, parseRequest, result, stateMessage, trustedSender } from "../guide-bridge";

const ask = (over: Record<string, unknown> = {}) => ({ v: 1, type: BRIDGE.request, requestId: "req_12345678", action: "prepare_transfer", params: { amount: "25000", account_number: "0123456789", bank_name: "Access Bank" }, ...over });

describe("who may ask a page for something", () => {
  it("listens to Custard's own address and to a script in the page itself", () => {
    expect(trustedSender({ origin: "https://custardai.dev", own: "https://usequarter.com", sameWindow: false })).toBe(true);
    expect(trustedSender({ origin: "https://usequarter.com", own: "https://usequarter.com", sameWindow: true })).toBe(true);
  });
  it("ignores every other website, including one that frames the bank", () => {
    expect(trustedSender({ origin: "https://custardai.dev.evil.example", own: "https://usequarter.com", sameWindow: false })).toBe(false);
    expect(trustedSender({ origin: "https://monex.example", own: "https://usequarter.com", sameWindow: false })).toBe(false);
    expect(trustedSender({ origin: "https://usequarter.com", own: "https://usequarter.com", sameWindow: false })).toBe(false);
  });
});

describe("what a page accepts", () => {
  it("reads a transfer to prepare", () => {
    const r = parseRequest(ask(), "bank");
    expect(r).toEqual({ ok: true, request: { requestId: "req_12345678", action: "prepare_transfer", params: { amount: "25000", account_number: "0123456789", bank_name: "Access Bank" } } });
  });
  it("refuses a request meant for another page", () => {
    expect(parseRequest(ask(), "landing")).toMatchObject({ ok: false, reason: "unknown_action" });
    expect(parseRequest(ask({ surface: "dashboard" }), "bank")).toMatchObject({ ok: false, reason: "wrong_surface" });
  });
  it("refuses unknown names, including ones every object carries", () => {
    expect(parseRequest(ask({ action: "send_money_now" }), "bank")).toMatchObject({ ok: false, reason: "unknown_action", requestId: "req_12345678" });
    expect(parseRequest(ask({ action: "constructor", params: {} }), "bank")).toMatchObject({ ok: false, reason: "unknown_action" });
  });
  it("refuses extra or malformed details, so nothing unexpected reaches a form", () => {
    expect(parseRequest(ask({ params: { amount: "25000", pin: "1234" } }), "bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ params: { amount: "-5" } }), "bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ params: { account_number: "12345" } }), "bank")).toMatchObject({ ok: false, reason: "invalid_request" });
  });
  it("refuses a request with no usable id or the wrong version, and anything that is not a request", () => {
    expect(parseRequest(ask({ requestId: "x" }), "bank")).toMatchObject({ ok: false, requestId: null });
    expect(parseRequest(ask({ v: 2 }), "bank")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest("quarter:copilot_action", "bank")).toMatchObject({ ok: false, requestId: null });
  });
});

describe("what a page reports back", () => {
  const req = { requestId: "req_12345678", action: "prepare_transfer" };
  it("a filled-in form and the PIN pad are not the end of the story", () => {
    expect(result("bank", req, "prepared").final).toBe(false);
    expect(result("bank", req, "awaiting_approval").final).toBe(false);
  });
  it("only a confirmed payment, a shown screen, a refusal to act or a closed form ends it", () => {
    expect(result("bank", req, "completed", { outcome: "successful" })).toMatchObject({ final: true, outcome: "successful" });
    expect(result("bank", req, "shown").final).toBe(true);
    expect(result("bank", req, "rejected", { reason: "unavailable" }).final).toBe(true);
    expect(result("bank", req, "cancelled").final).toBe(true);
  });
  it("a refused payment stays open while the customer can correct it, and ends as failed when they leave", () => {
    expect(result("bank", req, "failed", { nothingMoved: true }).final).toBe(false);
    expect(closeStatus("failed")).toBe("failed");
    expect(result("bank", req, closeStatus("failed"), {}, true).final).toBe(true);
    expect(closeStatus("awaiting_approval")).toBe("cancelled");
    expect(closeStatus("prepared")).toBe("cancelled");
  });
  it("answers the same request again from memory, marked as a repeat", () => {
    const ledger = createLedger(2);
    expect(ledger.get("req_12345678")).toBeUndefined();
    ledger.set(result("bank", req, "prepared"));
    ledger.set(result("bank", req, "completed", { outcome: "pending" }));
    expect(ledger.get("req_12345678")).toMatchObject({ status: "completed", outcome: "pending", repeat: true });
    ledger.set(result("bank", { requestId: "req_bbbbbbbb", action: "open_tab" }, "shown"));
    ledger.set(result("bank", { requestId: "req_cccccccc", action: "open_tab" }, "shown"));
    expect(ledger.get("req_12345678")).toBeUndefined();
  });
  it("tells the guide where the person is and what may be asked, and nothing about who they are", () => {
    const m = stateMessage("bank", { tab: "home", can_pay: true }, ["open_tab"]);
    expect(m).toEqual({ v: 1, type: BRIDGE.state, surface: "bank", actions: ["open_tab"], state: { tab: "home", can_pay: true } });
  });
});
