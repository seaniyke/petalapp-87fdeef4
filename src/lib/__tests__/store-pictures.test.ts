import { describe, expect, it } from "vitest";
import { storePictures } from "../store-pictures";

describe("store screenshots a business gets", () => {
  const every = [false, true].flatMap((cards) => [false, true].flatMap((crypto) => [false, true].map((dollars) => ({ cards, crypto, dollars }))));
  it("is always five or six, with no picture twice", () => {
    for (const parts of every) {
      const got = storePictures(parts);
      expect(got.length).toBeGreaterThanOrEqual(5);
      expect(got.length).toBeLessThanOrEqual(6);
      expect(new Set(got).size).toBe(got.length);
    }
  });
  it("shows a part only when the business offers it", () => {
    for (const parts of every) {
      const got = storePictures(parts);
      expect(got.includes("cards")).toBe(parts.cards);
      expect(got.includes("crypto")).toBe(parts.crypto);
      expect(got.includes("dollars")).toBe(parts.dollars);
    }
  });
  it("leads with the balance and everyday payments", () => {
    expect(storePictures({ cards: true, crypto: true, dollars: true })).toEqual(["balance", "payments", "cards", "crypto", "dollars", "welcome"]);
    expect(storePictures({ cards: false, crypto: false, dollars: false })).toEqual(["balance", "payments", "welcome", "activity", "security"]);
  });
});
