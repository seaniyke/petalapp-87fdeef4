import { describe, expect, it } from "vitest";
import { ONRAMP_APP_ID, RemitCreateInput, RemitSendInput, SEND_NETS, cardLink, deskSummary, nairaFor, payeeName, practiceRemit, practiceRemitSend, receiptText, remitRef, remitState, remitView, sendState, sendView, wantsRemit } from "../quarter-remit";
import { SEND_NETWORKS, addressProblem } from "@/server/rails/bank";
import { consoleRouteAllowed, testRouteAllowed } from "@/server/rails/console";
import { pathAllowed } from "../quarter-team";
import { leadOf } from "../quarter-thrift";

const key = "abcdefgh12345678";
describe("money from abroad (owner, 30 Dec 2026)", () => {
  it("takes a dollar amount from $10 to $10,000, or none so the sender chooses", () => {
    expect(RemitCreateInput.safeParse({ key }).success).toBe(true);
    expect(RemitCreateInput.safeParse({ key, amount: "100" }).success).toBe(true);
    expect(RemitCreateInput.safeParse({ key, amount: "9.99" }).success).toBe(false);
    expect(RemitCreateInput.safeParse({ key, amount: "10001" }).success).toBe(false);
    expect(RemitCreateInput.safeParse({ key, amount: "100", bank_code: "044" }).success).toBe(false);
  });
  it("waits until dollars arrive, and a link nobody paid ends", () => {
    expect(remitState({ status: "pending", received: "0" }, null).state).toBe("waiting");
    expect(remitState({ status: "expired", received: "0" }, null).state).toBe("ended");
  });
  it("never fails once dollars have arrived: it is processing until the naira is in the bank", () => {
    expect(remitState({ status: "paid", received: "100" }, null)).toMatchObject({ state: "processing", step: 2 });
    expect(remitState({ status: "underpaid", received: "40" }, { status: "processing", progress: { step: 3 } })).toMatchObject({ state: "processing", step: 3 });
    expect(remitState({ status: "expired", received: "100" }, null).state).toBe("processing");
    expect(remitState({ status: "paid", received: "100" }, { status: "completed" })).toMatchObject({ state: "paid", step: 4 });
  });
  it("holds the dollars, and says so, when the sale could not start", () => {
    const at = remitState({ status: "paid", received: "100" }, { status: "failed" });
    expect(at.state).toBe("held");
    expect(at.message).not.toMatch(/fail/i);
  });
  it("shows a link only while it is waiting, and the naira only once sold", () => {
    const k = { id: "11111111-1111-4111-8111-111111111111", amount: "100", received: "0", status: "pending", metadata: { from: "Uncle Emeka", note: "School fees" } };
    const open = remitView(k, null, "https://usequarter.com/");
    expect(open.link).toBe("https://usequarter.com/send/11111111-1111-4111-8111-111111111111");
    expect(open).toMatchObject({ amount: "100.00", from: "Uncle Emeka", note: "School fees", naira: null });
    const paid = remitView({ ...k, received: "100", status: "paid" }, { status: "completed", naira: "152000.00" }, "https://usequarter.com");
    expect(paid).toMatchObject({ state: "paid", link: null, naira: "152000.00", received: "100.00" });
  });
  it("names the person being paid by first name and one letter only", () => {
    expect(payeeName("Chidi", "Okafor")).toBe("Chidi O.");
    expect(payeeName("", "Okafor")).toBe("your contact");
  });
  it("opens the card page only with the request's own address, in USDC on Polygon", () => {
    const url = new URL(cardLink("0x1111111111111111111111111111111111111111", "100.00")!);
    expect(url.origin + url.pathname).toBe("https://onramp.money/main/buy/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ appId: ONRAMP_APP_ID, walletAddress: "0x1111111111111111111111111111111111111111", coinCode: "usdc", network: "matic20", coinAmount: "100.00" });
    expect(cardLink("not-an-address", "100")).toBeNull();
    expect(cardLink("0x1111111111111111111111111111111111111111&appId=2", null)).toBeNull();
  });
  it("leads a remittance product's app with money from abroad, and a thrift product's with thrift", () => {
    expect(leadOf({ product_type: "remittance" })).toBe("remittance");
    expect(leadOf({ thrift: true, product_type: "thrift" })).toBe("thrift");
    expect(leadOf({ product_type: null })).toBeNull();
  });
  it("hears a remittance product in a founder's own words", () => {
    expect(wantsRemit("An app for Nigerians in the diaspora to send money home")).toBe(true);
    expect(wantsRemit("A savings club for market women")).toBe(false);
  });
  it("practice mode makes no link and plays the money arriving once", () => {
    let n = 0; const ctx = { now: "2026-12-30T10:00:00.000Z", id: () => `p${++n}` };
    const made = practiceRemit([], "remit.create", { key, amount: "50" }, ctx);
    expect(made.list[0]).toMatchObject({ state: "waiting", link: null, amount: "50.00" });
    const landed = practiceRemit(made.list, "remit.arrive", { id: "p1" }, ctx);
    expect(landed.list[0]).toMatchObject({ state: "paid", naira: "75000.00" });
    expect(landed.credit?.amount).toBe(75000);
    expect(practiceRemit(landed.list, "remit.arrive", { id: "p1" }, ctx).credit).toBeUndefined();
  });
});

const tron = "TQn9Y2khEsLJW1ChVWFMSMeRDow5KcbLSE", evm = "0x52908400098527886E0F7030069857D2E4169EE7";
const send = { amount: "50", network: "trc20", address: tron, naira: "80000", rate: "1560.5", key };
describe("sending abroad (owner, 31 Dec 2026)", () => {
  it("travels on the same networks the wallet can send USDT on", () => {
    expect(SEND_NETS.map((n) => n.id)).toEqual(SEND_NETWORKS["usdt"]!.map((n) => n.id));
    expect(addressProblem("usdt", "trc20", tron)).toBeNull();
    expect(addressProblem("usdt", "trc20", evm)).not.toBeNull();
  });
  it("takes $5 to $5,000 with the cost the customer approved, and nothing else", () => {
    expect(RemitSendInput.safeParse(send).success).toBe(true);
    expect(RemitSendInput.safeParse({ ...send, amount: "4.99" }).success).toBe(false);
    expect(RemitSendInput.safeParse({ ...send, amount: "5001" }).success).toBe(false);
    expect(RemitSendInput.safeParse({ ...send, naira: "80000.50" }).success).toBe(false);
    expect(RemitSendInput.safeParse({ ...send, address: "not an address!" }).success).toBe(false);
    expect(RemitSendInput.safeParse({ ...send, bank_code: "044" }).success).toBe(false);
  });
  it("takes enough naira to cover the dollars and any fixed charge, rounded up", () => {
    expect(nairaFor(51, 1500)).toBe(76501);
    expect(nairaFor(51, 1500.4, 200)).toBeGreaterThanOrEqual(51 * 1500.4 + 200);
  });
  it("is never failed once the naira is taken: it moves, is sent, or is kept as dollars", () => {
    expect(sendState({ state: "buying" })).toMatchObject({ state: "buying", step: 1 });
    expect(sendState({ state: "sending" })).toMatchObject({ state: "sending", step: 2 });
    expect(sendState({ state: "sending", send_tx_id: "x" })).toMatchObject({ state: "sending", step: 3 });
    expect(sendState({ state: "sent", send_tx_id: "x" })).toMatchObject({ state: "sent", step: 4 });
    expect(sendState({ state: "kept" }).message).toMatch(/safe in your wallet/);
    expect(sendState({ state: "ended" }).message).toMatch(/nothing was taken/);
  });
  it("shows only the end of the wallet address", () => {
    const v = sendView({ id: "0f8fad5b-d9cb-469f-a165-70867728950e", address: tron, network: "trc20", amount: 50, naira: 80000, state: "sent", sent_amount: 50 });
    expect(v.address_end).toBe(tron.slice(-6));
    expect(JSON.stringify(v)).not.toContain(tron);
    expect(v.ref).toBe("0F8FAD5B");
  });
  it("practice takes practice money once and sends nothing", () => {
    const ctx = { now: "2026-12-31T00:00:00.000Z", id: () => "p1", balance: 100_000 };
    const q = practiceRemitSend([], "remit.send_quote", { amount: "50", network: "trc20" }, ctx).result as { ok: boolean; quote: { naira: string; rate: string } };
    expect(q.ok).toBe(true);
    const done = practiceRemitSend([], "remit.send", { ...send, naira: q.quote.naira, rate: q.quote.rate, pin: "1234" }, ctx);
    expect(done.debit?.amount).toBe(Number(q.quote.naira));
    expect(done.list[0]).toMatchObject({ state: "sent", sent: "50.00" });
    expect(practiceRemitSend([], "remit.send", { ...send, naira: "200000", pin: "1234" }, ctx).debit).toBeUndefined();
  });
});
describe("return and receipt", () => {
  it("brings the sender back only to this link's own page", () => {
    const back = "https://usequarter.com/send/0f8fad5b-d9cb-469f-a165-70867728950e?paid=1";
    expect(new URL(cardLink(evm, "100", back)!).searchParams.get("redirectUrl")).toBe(back);
    expect(new URL(cardLink(evm, "100", "https://evil.example/send/0f8fad5b-d9cb-469f-a165-70867728950e?paid=1&x=1")!).searchParams.has("redirectUrl")).toBe(false);
    expect(new URL(cardLink(evm, "100", "http://usequarter.com/send/0f8fad5b-d9cb-469f-a165-70867728950e?paid=1")!).searchParams.has("redirectUrl")).toBe(false);
  });
  it("says only what happened", () => {
    const text = receiptText({ side: "sender", business: "Homeward", who: "Ada O.", dollars: "100", naira: "150000", at: "2026-12-31T08:00:00Z", ref: remitRef("0f8fad5b-d9cb-469f-a165-70867728950e") });
    expect(text).toBe("Homeward receipt\n$100.00 sent to Ada O.\n₦150,000.00 paid into their bank account\n31 Dec 2026 · Ref 0F8FAD5B");
    expect(receiptText({ side: "receiver", who: null, dollars: "100", naira: null, ref: "AB" })).toBe("Receipt\n$100.00 received\nRef AB");
  });
  it("reads the business's totals as plain figures", () => {
    expect(deskSummary({ in_total: 3, in_usd: 250.5, in_naira: "375000", earned: null })).toMatchObject({ in_total: 3, in_usd: "250.50", in_naira: "375000.00", earned: "0.00", out_total: 0 });
  });
});

describe("the business's own view", () => {
  it("only reads: the dashboard can look at cross-border money and never start or change it", () => {
    expect(consoleRouteAllowed("GET", ["remit"])).toBe(true);
    expect(testRouteAllowed("GET", ["remit"])).toBe(true);
    expect(consoleRouteAllowed("POST", ["remit"])).toBe(false);
    expect(consoleRouteAllowed("POST", ["customers", "x", "remit", "sends"])).toBe(false);
    expect(consoleRouteAllowed("GET", ["customers", "x", "remit"])).toBe(false);
  });
  it("sits with Customers for a team member", () => {
    expect(pathAllowed("support", "/dashboard/abroad")).toBe(true);
  });
});
