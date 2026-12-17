import { describe, expect, it } from "vitest";
import { ASK_RULES, ASK_TURNS, AskInput, readAnswer, visitorBucket } from "@/server/rails/quarter-ask";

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
