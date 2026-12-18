import { describe, expect, it } from "vitest";
import { freshIdea, IDEA_DAYS, IDEA_MAX } from "../quarter-idea";

const DAY = 86_400_000;
const saved = (text: unknown, at: unknown) => JSON.stringify({ text, at });

describe("the idea a visitor typed before signing up", () => {
  it("is still there when they come back after signing up", () => {
    expect(freshIdea(saved("  An ajo app for market traders  ", 1000), 1000 + DAY)).toBe("An ajo app for market traders");
  });
  it("is forgotten after a week", () => {
    expect(freshIdea(saved("An ajo app", 0), IDEA_DAYS * DAY + 1)).toBeNull();
  });
  it("is nothing when they typed nothing or the saved value is broken", () => {
    expect(freshIdea(null, 0)).toBeNull();
    expect(freshIdea(saved(" ", 0), 0)).toBeNull();
    expect(freshIdea("not json", 0)).toBeNull();
    expect(freshIdea(saved(42, 0), 0)).toBeNull();
  });
  it("is never longer than the limit", () => {
    expect(freshIdea(saved("a".repeat(IDEA_MAX + 50), 0), 0)).toHaveLength(IDEA_MAX);
  });
});
