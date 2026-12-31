import { describe, expect, it } from "vitest";
import { ACTIONS, CONFIRMS, DOCKS, HEROES, SHAPES, SURFACES, TYPES, WELCOMES, cleanDesign, designAttrs, designFor, nextDesign } from "@/lib/quarter-app-design";

describe("each built app gets a design of its own", () => {
  it("gives one business the same design every time", () => {
    expect(designFor("biz-1", "A savings app", null)).toEqual(designFor("biz-1", "A savings app", null));
  });
  it("gives different businesses with the same words different designs", () => {
    const seen = new Set(Array.from({ length: 60 }, (_, i) => JSON.stringify(designFor(`biz-${i}`, "A digital bank for traders", "wallet"))));
    expect(seen.size).toBeGreaterThanOrEqual(55);
  });
  it("only ever chooses from the lists", () => {
    for (let i = 0; i < 80; i++) {
      const d = designFor(`b${i}`, "", null);
      expect(SURFACES).toContain(d.surface); expect(HEROES).toContain(d.hero); expect(ACTIONS).toContain(d.actions); expect(DOCKS).toContain(d.dock);
      expect(SHAPES).toContain(d.shape); expect(TYPES).toContain(d.type); expect(WELCOMES).toContain(d.welcome); expect(CONFIRMS).toContain(d.confirm);
      expect(d.color).toMatch(/^#[0-9A-F]{6}$/);
      expect(cleanDesign(d)).toEqual(d);
    }
  });
});

describe("the founder's own words about the feel win", () => {
  it("follows a named colour and a dark surface", () => {
    const d = designFor("x", "A dark, premium app in green for traders", null);
    expect(d.surface).toBe("dark"); expect(d.color).toBe("#0B6E4F"); expect(d.hero).toBe("ink"); expect(d.type).toBe("editorial");
  });
  it("follows playful, minimal, glass and slide to send", () => {
    expect(designFor("x", "A playful app for students", null)).toMatchObject({ hero: "mesh", shape: "round", actions: "orbs" });
    expect(designFor("x", "Keep it minimal and clean", null)).toMatchObject({ hero: "plain", shape: "crisp" });
    expect(designFor("x", "A frosted glass look with swipeable cards and slide to send", null)).toMatchObject({ hero: "glass", deck: true, confirm: "slide" });
  });
  it("does not take a thing ruled out as a wish for it", () => {
    const plain = designFor("seed-7", "A savings app", null);
    expect(designFor("seed-7", "A savings app, not dark and no playful colours", null)).toEqual(plain);
  });
  it("starts a crypto product dark and a digital bank on swipeable cards, unless told otherwise", () => {
    expect(designFor("x", "A crypto exchange", "crypto").surface).toBe("dark");
    expect(designFor("x", "A bright crypto exchange", "crypto").surface).toBe("light");
    expect(designFor("x", "A digital bank", "wallet").deck).toBe(true);
  });
});

describe("a stored design is read safely", () => {
  it("refuses anything that is not a whole design from the lists", () => {
    const d = designFor("x", "", null);
    expect(cleanDesign(null)).toBeNull();
    expect(cleanDesign({ ...d, hero: "url(javascript:alert(1))" })).toBeNull();
    expect(cleanDesign({ ...d, deck: "yes" })).toBeNull();
    expect(cleanDesign({ ...d, color: "red; background:url(x)" })?.color).toBeNull();
  });
  it("gives a screen nothing to wear when there is no design", () => {
    expect(designAttrs(null)).toEqual({});
    expect(designAttrs(designFor("x", "", null))).toHaveProperty("data-hero");
  });
  it("offers a different look on each turn", () => {
    const looks = new Set([0, 1, 2, 3, 4, 5].map((t) => JSON.stringify(nextDesign("biz", "", null, t))));
    expect(looks.size).toBeGreaterThanOrEqual(5);
  });
});
