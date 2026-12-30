import { describe, expect, it } from "vitest";
import { ONRAMP_APP_ID, RemitCreateInput, cardLink, payeeName, practiceRemit, remitState, remitView, wantsRemit } from "../quarter-remit";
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
