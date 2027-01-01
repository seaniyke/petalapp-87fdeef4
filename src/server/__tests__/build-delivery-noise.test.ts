import { describe, it, expect } from "vitest";
import { injectPreviewGuard, defaultIngestUrl } from "@/server/preview-guard.server";
import { isPropagating } from "@/server/deploy-verify.server";
import { isNoiseFrom } from "../../../builder/src/console-noise";

const page = '<html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>';
const guardOf = (opts?: { projectId?: string; ingestUrl?: string }) => injectPreviewGuard([{ path: "index.html", content: page }], opts).files.find((f) => f.path === "index.html")!.content;

describe("what a finished product's check must not blame on the product", () => {
  it("reports crashes to an address that takes them, never the brand address that answers 405", () => {
    expect(defaultIngestUrl({})).toBe("https://petalapp.lovable.app/api/public/track-runtime-error");
    expect(defaultIngestUrl({ PETAL_PUBLIC_ORIGIN: "https://api.custardai.dev/" })).toBe("https://api.custardai.dev/api/public/track-runtime-error");
    expect(guardOf({ projectId: "5432eea1-ef39-4d96-bb7b-72cf63a1514a" })).not.toContain("buildwithpetal.com");
  });
  it("uses the address it is given, and only one guard remains when it is placed twice", () => {
    const once = injectPreviewGuard([{ path: "index.html", content: page }], { projectId: "p" }).files;
    const twice = injectPreviewGuard(once, { projectId: "p", ingestUrl: "https://usequarter.com/api/public/track-runtime-error" }).files[0]!.content;
    expect(twice.match(/data-petal-preview-guard-version/g)).toHaveLength(1);
    expect(twice).toContain("https://usequarter.com/api/public/track-runtime-error");
  });
  it("ignores a failed crash report by the address it came from", () => {
    const line = "Failed to load resource: the server responded with a status of 405 ()";
    expect(isNoiseFrom(line, "https://buildwithpetal.com/api/public/track-runtime-error")).toBe(true);
    expect(isNoiseFrom(line, "https://usequarter.com/api/public/quarter/app/x/read")).toBe(false);
    expect(isNoiseFrom(line, undefined)).toBe(false);
    expect(isNoiseFrom(line, "")).toBe(false);
  });
  it("waits for a fresh upload that answers not found, and still fails a refusal", () => {
    expect(isPropagating(404)).toBe(true);
    expect(isPropagating(503)).toBe(true);
    expect(isPropagating(402)).toBe(false);
    expect(isPropagating(403)).toBe(false);
    expect(isPropagating(null)).toBe(false);
  });
});

describe("the array safety fixer", () => {
  it("never rewrites a name inside quoted text or a comment", async () => {
    const { fixArraySafety } = await import("@/server/array-safety-fixer.server");
    const src = [
      'function Groups({ thrift }) {',
      '  // thrift.join is the request, thrift.map is not',
      '  const a = await quarter.ask("thrift.join", { code });',
      "  const b = await quarter.ask('thrift.join', { code });",
      '  const c = `thrift.join ${thrift.length}`;',
      '  return <ul>{thrift.map((g) => <li key={g.id}>{g.name}</li>)}</ul>;',
      '}',
    ].join("\n");
    const out = fixArraySafety([{ path: "src/pages/CustomerApp.tsx", content: src }]).files[0]?.content ?? "";
    expect(out).toContain('quarter.ask("thrift.join", { code })');
    expect(out).toContain("quarter.ask('thrift.join', { code })");
    expect(out).toContain("// thrift.join is the request, thrift.map is not");
    expect(out).toContain("`thrift.join ${(thrift ?? []).length}`");
    expect(out).toContain("{(thrift ?? []).map(");
    expect(out).not.toContain('"(thrift');
  });
});
