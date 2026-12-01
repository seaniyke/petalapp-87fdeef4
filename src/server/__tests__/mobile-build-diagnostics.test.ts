import { afterEach, describe, expect, it, vi } from "vitest";
import { mobileBuildFailure } from "../mobile-build-diagnostics";
import { codemagicProvider } from "../mobile-service.server";

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("Dev54 failure reasons", () => {
  it("explains the repository failure before compilation starts without exposing runner credentials", () => {
    const failure = mobileBuildFailure({ status: "failed", message: "Cannot access the repository: remote: Invalid username or token. https://user:private-token@github.com/private/repo" });
    expect(failure?.code).toBe("repository_unavailable");
    expect(failure?.stage).toBe("repository");
    expect(failure?.responsibility).toBe("petal");
    expect(failure?.retryable).toBe(false);
    expect(JSON.stringify(failure)).not.toContain("private-token");
    expect(JSON.stringify(failure)).not.toContain("private/repo");
  });
  it("includes a known failed step for logging", () => {
    expect(mobileBuildFailure({ status: "failed", buildActions: [{ name: "Native scroll polish", status: "failed" }] })?.failedStep).toBe("Native scroll polish");
  });
  it("never passes arbitrary runner messages or step names through", () => {
    const failure = mobileBuildFailure({ status: "failed", message: "SECRET=private-value", buildActions: [{ name: "SECRET=private-value", status: "failed" }] });
    expect(failure?.code).toBe("build_failed");
    expect(failure?.failedStep).toBeNull();
    expect(JSON.stringify(failure)).not.toContain("private-value");
  });
  it("returns no error while queued, running or successfully finished", () => {
    for (const status of ["queued", "building", "finished"]) expect(mobileBuildFailure({ status })).toBeNull();
  });
  it("reports timeouts and cancellations rather than leaving them unexplained", () => {
    expect(mobileBuildFailure({ status: "timeout" })?.code).toBe("build_timeout");
    expect(mobileBuildFailure({ status: "cancelled" })?.code).toBe("build_canceled");
  });
  it("distinguishes store credential configuration failures", () => {
    expect(mobileBuildFailure({ status: "failed", message: "Provisioning profile not found" })?.code).toBe("signing_failed");
  });
});

describe("runner response interpretation", () => {
  function respond(body: unknown, status = 200) {
    vi.stubEnv("CODEMAGIC_API_TOKEN", "test-token");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(body, { status })));
  }
  it("reads the provider's actual message field into a safe failure", async () => {
    respond({ build: { status: "failed", message: "Cannot access the repository" } });
    expect((await codemagicProvider.getBuild("test-build")).error?.code).toBe("repository_unavailable");
  });
  it("does not conceal a missing provider build as perpetually queued", async () => {
    respond({});
    await expect(codemagicProvider.getBuild("test-build")).rejects.toThrow("unrecognized status");
  });
  it("treats the runner's concurrency 'waiting' state as queued, not an outage", async () => {
    respond({ build: { status: "waiting", createdAt: "2026-12-01T15:19:50Z", startedAt: null } });
    const b = await codemagicProvider.getBuild("test-build");
    expect(b.status).toBe("queued");
    expect(b.queuedAt).toBe("2026-12-01T15:19:50Z");
  });
  it("does not conceal an unknown provider status as perpetually queued", async () => {
    respond({ build: { status: "unexpected-provider-status" } });
    await expect(codemagicProvider.getBuild("test-build")).rejects.toThrow("unrecognized status");
  });
  it("never echoes a provider HTTP error body containing secrets", async () => {
    respond({ error: "signing-private-value" }, 503);
    await expect(codemagicProvider.getBuild("test-build")).rejects.toThrow(/^Codemagic request failed \[503\]$/);
  });
});