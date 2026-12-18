import { describe, expect, it } from "vitest";
import { DESK } from "@/components/quarter/Desk";
import { SECTORS, nearestTurn } from "@/components/quarter/Sectors";

describe("who Quarter is for", () => {
  it("shows only naira, dollars and crypto, never pounds or euros", () => {
    for (const s of SECTORS) expect(`${s.line} ${s.steps.join(" ")} ${s.amount}`).not.toMatch(/[£€]|pound|euro/i);
  });
  it("uses no dashes in its wording", () => {
    for (const s of SECTORS) expect(`${s.name} ${s.line} ${s.steps.join(" ")} ${s.you} ${s.act} ${s.did} ${s.title} ${s.note}`).not.toMatch(/[-–—]/);
    for (const d of DESK) expect(`${d.kind} ${d.text} ${d.did} ${d.act} ${d.done} ${d.cap} ${d.bars.map(b => b.label).join(" ")}`).not.toMatch(/[-–—]/);
  });
  it("includes identity checks and customer support in every example", () => {
    for (const s of SECTORS) {
      expect(s.steps[0]).toMatch(/identity checks/i);
      expect(s.steps[s.steps.length - 1]).toMatch(/support/i);
    }
  });
  it("spins the shortest way to the chosen name", () => {
    expect(nearestTurn(0, 7, 8)).toBe(-1);
    expect(nearestTurn(9, 3, 8)).toBe(11);
    expect(nearestTurn(-1, 0, 8)).toBe(0);
  });
});
