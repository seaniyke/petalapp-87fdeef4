import { describe, expect, it } from "vitest";
import { cleanParts, programFromBrief, programOf, programParts, serviceAddress, serviceCapabilities } from "../quarter-plan";
import { quarterPrompt } from "@/components/quarter/prompt";

const bank = "https://usequarter.com/bank/example";
describe("one saved choice throughout the program", () => {
  it("cards and stablecoins stay separate", () => {
    expect(programParts("cards")).toEqual(["cards"]);
    expect(programParts("wallet")).toEqual(["crypto"]);
    expect(programParts("bank")).toBeNull();
  });
  it("uses the saved parts, including after adding another service", () => {
    expect(programOf(["cards"])).toBe("cards");
    expect(programOf(["crypto"])).toBe("wallet");
    expect(programOf(["cards", "crypto"])).toBeNull();
    expect(programOf(cleanParts(["cards", "crypto", "dollars"]))).toBe("bank");
  });
  it("carries the landing idea into the correct signup choice", () => {
    expect(programFromBrief("Add naira cards to my existing app")).toBe("cards");
    expect(programFromBrief("Add stablecoin checkout to my existing app")).toBe("wallet");
    expect(programFromBrief("Build a full bank")).toBe("bank");
  });
  it("focuses the same protected bank without changing its origin or losing other parameters", () => {
    expect(serviceAddress(bank, ["cards"])).toBe(bank + "?view=cards");
    expect(serviceAddress(bank + "?tab=me#account", ["crypto"])).toBe(bank + "?tab=me&view=wallet#account");
    expect(serviceAddress(bank, null)).toBe(bank);
    expect(serviceAddress("https://bank.example.com", ["crypto"])).toBe("https://bank.example.com/bank?view=wallet");
  });
  it("session snippets include only selected products while retaining security dependencies", () => {
    expect(serviceCapabilities(["cards"])).toEqual(["identity", "account", "payments", "cards"]);
    expect(serviceCapabilities(["crypto"], true)).toEqual(["identity", "account", "payments", "crypto", "support"]);
    expect(serviceCapabilities(["cards", "crypto"])).not.toContain("usd");
  });
  it("a card connection uses card routes and never instructs the app to add a stablecoin wallet", () => {
    const prompt = quarterPrompt({ name: "Example", bank, parts: ["cards"], live: false });
    expect(prompt).toContain("?view=cards");
    expect(prompt).toContain("POST /customers/{id}/cards");
    expect(prompt).not.toContain("POST /crypto/checkouts");
    expect(prompt).toContain("funding=account");
    expect(prompt).toContain("test mode");
  });
  it("a wallet connection has checkout routes and never issues cards", () => {
    const prompt = quarterPrompt({ name: "Example", bank, parts: ["crypto"] });
    expect(prompt).toContain("?view=wallet");
    expect(prompt).toContain("POST /crypto/checkouts");
    expect(prompt).not.toContain("POST /customers/{id}/cards");
    expect(prompt).toContain("never resend a money movement");
  });
});
