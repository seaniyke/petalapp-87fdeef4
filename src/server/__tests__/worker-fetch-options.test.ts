import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** The live server rejects fetch's redirect "error" before sending, so every such call fails only after publishing. */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" || name === "node_modules" ? [] : files(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

describe("fetch options the live server accepts", () => {
  it("never asks fetch to error on redirects", () => {
    const bad = files(join(process.cwd(), "src")).filter((f) => /redirect:\s*["']error["']/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
});
