import { describe, expect, it } from "vitest";
import { RELOAD_GAP_MS, isNewVersionError, mayReload } from "../page-recovery";

describe("a page that cannot be drawn", () => {
  it("treats a missing piece of an updated site as a new version, in every browser's wording", () => {
    expect(isNewVersionError(new TypeError("Failed to fetch dynamically imported module: https://usequarter.com/assets/dashboard-abc.js"))).toBe(true);
    expect(isNewVersionError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isNewVersionError(new Error("error loading dynamically imported module"))).toBe(true);
    expect(isNewVersionError(new Error("Unable to preload CSS for /assets/styles-abc.css"))).toBe(true);
    expect(isNewVersionError(Object.assign(new Error("x"), { name: "ChunkLoadError" }))).toBe(true);
  });

  it("does not treat an ordinary failure as a new version", () => {
    expect(isNewVersionError(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(isNewVersionError(null)).toBe(false);
    expect(isNewVersionError("oops")).toBe(false);
  });

  it("reloads quietly for every new version, but never twice in a row", () => {
    const now = 1_800_000_000_000;
    expect(mayReload(null, now)).toBe(true);
    expect(mayReload(now - 1_000, now)).toBe(false);
    expect(mayReload(now - RELOAD_GAP_MS - 1, now)).toBe(true);
    expect(mayReload(Number.NaN, now)).toBe(true);
  });
});
