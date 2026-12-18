import { describe, expect, it } from "vitest";
import { cleanParts, planFromBrief, plansItself, shows } from "@/lib/quarter-plan";
import { customerCapabilities, slugFromName } from "@/server/rails/bank";

describe("what a business's customers see", () => {
  it("switches on only what the owner's words name", () => {
    expect(planFromBrief("A crypto app for traders in Lagos").parts).toEqual(["crypto"]);
    expect(planFromBrief("Remittance for Nigerians abroad").parts).toEqual(["dollars"]);
    expect(planFromBrief("A savings group for market women").parts).toEqual([]);
  });
  it("gives a whole bank every part", () => {
    expect(planFromBrief("I want to launch a neobank for students").parts).toEqual(["cards", "crypto", "dollars"]);
  });
  it("knows someone adding money to a product they already have", () => {
    expect(planFromBrief("I run a clinic and want to add payments to my app").kind).toBe("existing");
    expect(planFromBrief("A new fintech for freelancers").kind).toBe("new");
  });
  it("never plans over a working bank or an earlier choice", () => {
    expect(plansItself({ status: "testing", brief: null, parts: null })).toBe(true);
    expect(plansItself({ status: "active", brief: null, parts: null })).toBe(false);
    expect(plansItself({ status: "testing", brief: "A crypto app", parts: null })).toBe(false);
    expect(plansItself({ status: "testing", brief: null, parts: ["cards"] })).toBe(false);
  });
  it("treats no saved choice as everything", () => {
    expect(cleanParts(null)).toBeNull();
    expect(cleanParts(["cards", "crypto", "dollars"])).toBeNull();
    expect(cleanParts(["crypto", "nonsense"])).toEqual(["crypto"]);
    expect(shows(null, "crypto")).toBe(true);
    expect(shows(["cards"], "crypto")).toBe(false);
  });
  it("keeps a switched off part out of a customer's bank", () => {
    expect(customerCapabilities({ parts: ["cards"] })).toEqual(["identity", "account", "cards", "payments"]);
    expect(customerCapabilities({ parts: [] })).toEqual(["identity", "account", "payments"]);
    expect(customerCapabilities({ parts: null })).toEqual(["identity", "account", "cards", "payments", "crypto", "usd"]);
  });
  it("makes a short name for a bank from the business name", () => {
    expect(slugFromName("Monex Pay & Co.")).toBe("monex-pay-co");
    expect(slugFromName("!!")).toBeNull();
    expect(slugFromName("Bank")).toBeNull();
  });
});
