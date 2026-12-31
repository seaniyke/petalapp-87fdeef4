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

describe("a business is named by the product it built, never by one service (owner, 30 Dec 2026)", () => {
  it("never calls a built or thrift product a card or wallet program", async () => {
    const { ownProduct, standaloneOf, programGuide } = await import("../quarter-plan");
    expect(ownProduct({ path: "build", product_type: null })).toBe(true);
    expect(ownProduct({ path: "launch", product_type: "thrift" })).toBe(true);
    expect(ownProduct({ path: "embed", product_type: null })).toBe(false);
    expect(standaloneOf(["cards"])).toBe("cards");
    expect(standaloneOf(["crypto"])).toBe("wallet");
    expect(standaloneOf(["cards"], true)).toBeNull();
    expect(programGuide(["cards"], false, true)).not.toMatch(/card program/i);
  });
  it("opens a built product on its own app, not on one service inside it", () => {
    expect(serviceAddress(bank, ["cards"], true)).toBe(bank);
    expect(serviceAddress(bank, ["crypto"], true)).toBe(bank);
  });
  it("keeps bills in every product and adds thrift groups to a thrift one", async () => {
    const { FOUNDATION, includedLine } = await import("../quarter-archetypes");
    expect(FOUNDATION).toContain("bills");
    expect(includedLine({})).toBe("Sign in, identity checks, accounts, transfers, bills, payment links and customer support.");
    expect(includedLine({ thrift: true })).toBe("Sign in, identity checks, accounts, transfers, bills, thrift groups, payment links and customer support.");
  });
  it("names a product from the owner's own words, most specific kind first, and asks when they name none", async () => {
    const { archetypeOf, ARCHETYPES } = await import("../quarter-archetypes");
    expect(archetypeOf("A thrift app where members can also spend with cards")?.key).toBe("thrift");
    expect(archetypeOf("Send money home from the diaspora, paid in dollars")?.key).toBe("remittance");
    expect(archetypeOf("An esusu wallet for market women")?.key).toBe("thrift");
    expect(archetypeOf("Pay salaries to my staff every month")?.key).toBe("payroll");
    expect(archetypeOf("Something for my customers")).toBeNull();
    // Lending was left out by the owner; it is never a kind.
    expect(ARCHETYPES.some((a) => /lend|loan/i.test(a.name))).toBe(false);
    expect(ARCHETYPES.filter((a) => a.built).map((a) => a.key)).toEqual(["thrift", "akawo", "remittance", "savings", "crypto", "wallet"]);
  });
});
