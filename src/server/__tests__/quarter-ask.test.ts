import { describe, expect, it } from "vitest";
import { ASK_RULES, ASK_SAFE, DASH_RULES, askSetup, ASK_TURNS, AskInput, allowedReply, readAnswer, visitorBucket } from "@/server/rails/quarter-ask";

describe("Ask Quarter on the front page", () => {
  it("takes a short conversation that ends with the visitor", () => {
    expect(AskInput.safeParse({ messages: [{ role: "user", content: "What is Quarter?" }] }).success).toBe(true);
    expect(AskInput.safeParse({ messages: [{ role: "user", content: "Hi" }, { role: "assistant", content: "Hello" }] }).success).toBe(false);
    expect(AskInput.safeParse({ messages: [] }).success).toBe(false);
  });
  it("refuses long questions and long conversations", () => {
    expect(AskInput.safeParse({ messages: [{ role: "user", content: "x".repeat(601) }] }).success).toBe(false);
    const many = Array.from({ length: ASK_TURNS + 1 }, () => ({ role: "user" as const, content: "again" }));
    expect(AskInput.safeParse({ messages: many }).success).toBe(false);
  });
  it("keeps only a usable reply and a known place on the page", () => {
    expect(readAnswer(JSON.stringify({ reply: "  Your own bank.  ", go: "crypto" }))).toEqual({ reply: "Your own bank.", go: "crypto" });
    expect(readAnswer(JSON.stringify({ reply: "Hi", go: "admin" }))).toEqual({ reply: "Hi", go: "none" });
    expect(readAnswer(JSON.stringify({ reply: "", go: "none" }))).toBeNull();
    expect(readAnswer("not json")).toBeNull();
    expect(readAnswer(JSON.stringify({ reply: "y".repeat(2000), go: "none" }))?.reply.length).toBe(700);
  });
  it("replaces an answer that names a provider or quotes a figure", () => {
    for (const bad of ["We use Safe Haven for accounts.", "Cards cost ₦1,000.", "You keep 40% of fees.", "Signing up is free.", "It costs 2.50 dollars."]) {
      expect(allowedReply(bad)).toBe(false);
      expect(readAnswer(JSON.stringify({ reply: bad, go: "cards" }))).toEqual(ASK_SAFE);
    }
    expect(allowedReply("They get the price shown at the moment they paid, and it is ready in under an hour.")).toBe(true);
    expect(allowedReply("Customers approve every payment with a PIN and can hold Bitcoin, USDT and Ethereum.")).toBe(true);
  });
  it("never keeps a visitor's address, only a scrambled counter name", async () => {
    const a = await visitorBucket("203.0.113.9");
    expect(a).toMatch(/^v:[0-9a-f]{24}$/);
    expect(await visitorBucket("203.0.113.9")).toBe(a);
    expect(await visitorBucket("203.0.113.10")).not.toBe(a);
  });
  it("names no provider, pound or euro in what the helper is told", () => {
    expect(ASK_RULES).not.toMatch(/safe ?haven|quidax|maplerad|didit|sudo|pounds?|euros?|£|€/i);
  });
});

describe("The guide inside the business dashboard", () => {
  it("leads only to dashboard screens", () => {
    expect(readAnswer(JSON.stringify({ reply: "Open Earnings and choose Cash out.", go: "earnings" }), "dashboard")).toEqual({ reply: "Open Earnings and choose Cash out.", go: "earnings" });
    expect(readAnswer(JSON.stringify({ reply: "See the cards.", go: "crypto" }), "dashboard")).toEqual({ reply: "See the cards.", go: "none" });
    expect(readAnswer(JSON.stringify({ reply: "Open Keys.", go: "keys" }))).toEqual({ reply: "Open Keys.", go: "none" });
  });
  it("replaces an answer that names a provider or quotes a figure, without sending them anywhere", () => {
    expect(readAnswer(JSON.stringify({ reply: "Your fee is 2%.", go: "settings" }), "dashboard")).toEqual(askSetup("dashboard").safe);
    expect(askSetup("dashboard").safe.go).toBe("none");
  });
  it("names no provider in what the guide is told, and defaults to the front page", () => {
    expect(DASH_RULES).not.toMatch(/safe ?haven|quidax|maplerad|didit|sudo|pounds?|euros?|£|€/i);
    expect(AskInput.parse({ messages: [{ role: "user", content: "Hello there" }] }).surface).toBe("landing");
    expect(AskInput.safeParse({ surface: "bank", messages: [{ role: "user", content: "Hello there" }] }).success).toBe(false);
  });
});
