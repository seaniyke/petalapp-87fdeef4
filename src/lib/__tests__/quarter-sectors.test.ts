import { describe, expect, it } from "vitest";
import { SECTORS, nearestTurn } from "@/components/quarter/Sectors";

describe("who Quarter is for", () => {
  it("shows only naira, dollars and crypto, never pounds or euros", () => {
    for (const s of SECTORS) expect(`${s.line} ${s.amount}`).not.toMatch(/[£€]|pound|euro/i);
  });
  it("spins the shortest way to the chosen name", () => {
    expect(nearestTurn(0, 7, 8)).toBe(-1);
    expect(nearestTurn(9, 3, 8)).toBe(11);
    expect(nearestTurn(-1, 0, 8)).toBe(0);
  });
});
