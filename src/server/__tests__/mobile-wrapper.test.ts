import { describe, expect, it } from "vitest";
import {
  WrapperBuildSchema,
  buildWrapperSource,
  signBuildHandle,
  signWrapperSourceLink,
  verifyBuildHandle,
  verifyWrapperSourceLink,
  workflowFor,
} from "@/server/mobile-wrapper.server";

const base = { appName: "Monex", url: "https://getmonex.app", bundleId: "com.monex.app" };
const SECRET = "test-secret-0123456789";

describe("mobile wrapper API", () => {
  it("accepts an Android preview with only app details (no runner credentials)", () => {
    const r = WrapperBuildSchema.safeParse({ ...base, platform: "android" });
    expect(r.success).toBe(true);
    if (r.success) expect(workflowFor(r.data)).toBe("petal-default");
  });

  it("delivers iPhone apps only through TestFlight", () => {
    expect(WrapperBuildSchema.safeParse({ ...base, platform: "ios", delivery: "preview" }).success).toBe(false);
    const r = WrapperBuildSchema.safeParse({ ...base, platform: "ios", delivery: "testflight" });
    expect(r.success && workflowFor(r.data)).toBe("petal-ios-testflight");
  });

  it("requires signing details for signed Android builds", () => {
    expect(WrapperBuildSchema.safeParse({ ...base, platform: "android", delivery: "signed" }).success).toBe(false);
  });

  it("rejects non-https websites", () => {
    expect(WrapperBuildSchema.safeParse({ ...base, url: "http://getmonex.app", platform: "android" }).success).toBe(false);
  });

  it("generates a shell that loads the website and allows only its hosts", () => {
    const { files } = buildWrapperSource({ ...base, features: ["microphone"], allowedHosts: ["custardai.dev"] });
    const cap = JSON.parse(files.find((f) => f.path === "capacitor.config.json")!.content);
    expect(cap.server.url).toBe("https://getmonex.app");
    expect(cap.server.allowNavigation).toEqual(["getmonex.app", "*.getmonex.app", "custardai.dev"]);
    expect(JSON.parse(files.find((f) => f.path === "petal.native.json")!.content).features).toEqual(["microphone"]);
  });

  it("source links reject tampering and expiry", async () => {
    const link = new URL(await signWrapperSourceLink({ baseUrl: "https://x.dev", config: { ...base, features: [], allowedHosts: [] }, secret: SECRET, nowSeconds: 1000 }));
    const args = { c: link.searchParams.get("c")!, exp: Number(link.searchParams.get("e")), sig: link.searchParams.get("s")!, secret: SECRET };
    expect((await verifyWrapperSourceLink({ ...args, nowSeconds: 1000 }))?.url).toBe(base.url);
    expect(await verifyWrapperSourceLink({ ...args, c: args.c + "A", nowSeconds: 1000 })).toBeNull();
    expect(await verifyWrapperSourceLink({ ...args, nowSeconds: 1000 + 3 * 3600 })).toBeNull();
  });

  it("a build handle only works for the key that started it", async () => {
    const h = await signBuildHandle("6b0c5718ae6be334d3d1c8b0", "key:a", SECRET);
    expect(await verifyBuildHandle(h, "key:a", SECRET)).toBe("6b0c5718ae6be334d3d1c8b0");
    expect(await verifyBuildHandle(h, "key:b", SECRET)).toBeNull();
  });
});

describe("Dev54 build spec", () => {
  it("accepts all six native features and drops duplicates", () => {
    const r = WrapperBuildSchema.safeParse({ ...base, platform: "android", features: ["biometrics", "haptics", "camera", "microphone", "push", "sharing", "haptics"] });
    expect(r.success && r.data.features).toEqual(["biometrics", "haptics", "camera", "microphone", "push", "sharing"]);
    expect(WrapperBuildSchema.safeParse({ ...base, platform: "android", features: ["contacts"] }).success).toBe(false);
  });

  it("watermarks unless the caller sends watermark: false", () => {
    const free = WrapperBuildSchema.parse({ ...base, platform: "android" });
    const paid = WrapperBuildSchema.parse({ ...base, platform: "android", watermark: false });
    expect(free.watermark).toBe(true);
    expect(paid.watermark).toBe(false);
    const native = (w: boolean) => JSON.parse(buildWrapperSource({ ...base, features: [], allowedHosts: [], watermark: w }).files.find((f) => f.path === "petal.native.json")!.content);
    expect(native(true).watermark).toBe(true);
    expect(native(false).watermark).toBe(false);
  });

  it("passes url scheme and app-link domains to the shell, rejecting web schemes", () => {
    const r = WrapperBuildSchema.parse({ ...base, platform: "android", urlScheme: "MyApp", associatedDomains: ["getmonex.app"] });
    const n = JSON.parse(buildWrapperSource({ ...r }).files.find((f) => f.path === "petal.native.json")!.content);
    expect(n.linkSchemes).toEqual(["myapp"]);
    expect(n.linkHosts).toEqual(["getmonex.app"]);
    expect(WrapperBuildSchema.safeParse({ ...base, platform: "android", urlScheme: "https" }).success).toBe(false);
  });
});
