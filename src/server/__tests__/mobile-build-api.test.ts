import { beforeEach, describe, expect, it, vi } from "vitest";
import { mobileBuildFailure } from "../mobile-build-diagnostics";

const mocks = vi.hoisted(() => ({
  start: vi.fn(), get: vi.fn(), charge: vi.fn(), cancel: vi.fn(), verify: vi.fn(), caller: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ createFileRoute: () => (options: unknown) => ({ options }) }));
vi.mock("@/server/service-api.server", () => ({
  verifyApiCaller: mocks.verify, callerOf: mocks.caller, serviceUserId: async () => "service-user",
  json: (body: unknown, status = 200) => Response.json(body, { status }), preflight: () => new Response(null, { status: 204 }),
}));
vi.mock("@/server/mobile-service.server", () => ({
  codemagicProvider: { startBuild: mocks.start, getBuild: mocks.get }, cancelCodemagicBuild: mocks.cancel,
  ESTIMATED_BUILD_COST_USD: { unsigned: 0.2, signed: 0.4 }, publicArtifactUrl: vi.fn(),
}));
vi.mock("@/server/runtime-wallet.server", () => ({ chargeRuntime: mocks.charge }));
import { Route as postRoute } from "../../routes/api/public/v1/mobile/builds";
import { Route as getRoute } from "../../routes/api/public/v1/mobile/builds.$buildId";
import { buildWrapperSource, signBuildHandle, verifyWrapperSourceLink } from "../mobile-wrapper.server";

// Router types describe production context; this harness invokes the actual handlers.
const post = (postRoute.options.server?.handlers as unknown as { POST: (ctx: { request: Request }) => Promise<Response> }).POST;
const get = (getRoute.options.server?.handlers as unknown as { GET: (ctx: { request: Request; params: { buildId: string } }) => Promise<Response> }).GET;
const secret = "test-only-signing-secret";
const request = () => new Request("https://api.custardai.dev/api/public/v1/mobile/builds", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ appName: "CreatorOS", url: "https://creatoros.africa", bundleId: "dev.dev54.creatoros", platform: "android" }),
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("MOBILE_CODEMAGIC_WEBHOOK_SECRET", secret);
  vi.stubEnv("CODEMAGIC_API_TOKEN", "test-runner-token");
  vi.stubEnv("CODEMAGIC_APP_ID", "legacy-unreachable-runner");
  vi.stubEnv("MOBILE_WRAPPER_CODEMAGIC_APP_ID", "verified-wrapper-runner");
  mocks.verify.mockResolvedValue(null);
  mocks.caller.mockReturnValue({ kind: "developer", keyId: "dev54-key" });
  mocks.start.mockResolvedValue({ id: "6b0e5157c3a67ff67b97c09f", status: "queued" });
  mocks.get.mockResolvedValue({ status: "queued", error: null });
  mocks.charge.mockResolvedValue({ ok: true });
});

describe("Dev54 actual mobile API handlers", () => {
  it("forwards purchase SDK configuration through the accepted build's signed source", async () => {
    const purchases = { androidApiKey: 'goog_publicSDK1234' };
    const response = await post({ request: new Request('https://api.custardai.dev/api/public/v1/mobile/builds', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appName: 'Store App', url: 'https://store.example', bundleId: 'dev.dev54.store', platform: 'android', features: ['purchases'], purchases }),
    }) });
    expect(response.status).toBe(202);
    expect((await response.json()).nativeBridgeVersion).toBe('1.3.0');
    const sourceUrl = mocks.start.mock.calls[0]?.[0]?.sourceUrl;
    if (typeof sourceUrl !== 'string') throw new Error('No source handed to runner');
    const link = new URL(sourceUrl), c = link.searchParams.get('c'), sig = link.searchParams.get('s');
    if (!c || !sig) throw new Error('Missing signature');
    const config = await verifyWrapperSourceLink({ c, sig, exp: Number(link.searchParams.get('e')), secret });
    if (!config) throw new Error('Source failed verification');
    const native = buildWrapperSource(config).files.find(f => f.path === 'petal.native.json');
    if (!native) throw new Error('Native configuration missing');
    expect(JSON.parse(native.content).purchases).toEqual(purchases);
  });
  it('accepts an explicit Test Store preview and exposes its environment to Dev54', async () => {
    const purchases = { mode: 'test_store', testApiKey: 'test_publicSDK1234' };
    const response = await post({ request: new Request('https://api.custardai.dev/api/public/v1/mobile/builds', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appName: 'Store Test', url: 'https://store.example', bundleId: 'dev.dev54.store', platform: 'android', features: ['purchases'], purchases }),
    }) });
    expect(response.status).toBe(202);
    const body = await response.json();
    expect(body.purchaseEnvironment).toBe('test_store'); expect(body.watermark).toBe(true);
    expect(body.configurationWarnings).toContainEqual(expect.objectContaining({ code: 'test_store_purchases' }));
    const sourceUrl = mocks.start.mock.calls[0]?.[0]?.sourceUrl;
    if (typeof sourceUrl !== 'string') throw new Error('Missing source');
    const link = new URL(sourceUrl), c = link.searchParams.get('c'), sig = link.searchParams.get('s');
    if (!c || !sig) throw new Error('Missing signature');
    const cfg = await verifyWrapperSourceLink({ c, sig, exp: Number(link.searchParams.get('e')), secret });
    expect(cfg?.purchases).toEqual(purchases); expect(cfg?.delivery).toBe('preview');
    expect(mocks.start.mock.calls[0]?.[0]?.workflowId).toBe('petal-default');
  });
  it('rejects Test Store release promotion before scheduling or charging any build', async () => {
    for (const extra of [{ delivery: 'signed' }, { platform: 'ios', delivery: 'testflight' }, { watermark: false }]) {
      const response = await post({ request: new Request('https://api.custardai.dev/api/public/v1/mobile/builds', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appName: 'Store Test', url: 'https://store.example', bundleId: 'dev.dev54.store', platform: 'android', features: ['purchases'], purchases: { mode: 'test_store', testApiKey: 'test_publicSDK1234' }, ...extra }),
      }) });
      expect(response.status).toBe(400); expect((await response.json()).error).toBe('invalid_request');
    }
    expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.charge).not.toHaveBeenCalled();
  });
  it("exposes the verified public certificate evidence through the owner's build handle", async () => {
    const buildId = await signBuildHandle("6b0e5157c3a67ff67b97c09f", "key:dev54-key", secret);
    const signing = { android: { certificateSha256Fingerprint: Array(32).fill("AB").join(":"), certificateKind: "upload", bundleId: "dev.dev54.creatoros" } };
    mocks.get.mockResolvedValue({ status: "succeeded", error: null, signing });
    const response = await get({ request: new Request("https://api.custardai.dev"), params: { buildId } });
    expect((await response.json()).signing).toEqual(signing);
  });
  it("selects the verified wrapper runner instead of the inaccessible legacy app", async () => {
    expect((await post({ request: request() })).status).toBe(202);
    expect(mocks.start.mock.calls[0]?.[0]?.codemagicAppId).toBe("verified-wrapper-runner");
  });
  it("returns a pre-start repository failure and never charges for it", async () => {
    mocks.get.mockResolvedValue({ status: "failed", error: mobileBuildFailure({ status: "failed", message: "Cannot access the repository" }) });
    const response = await post({ request: request() });
    expect(response.status).toBe(502);
    expect((await response.json()).details.code).toBe("repository_unavailable");
    expect(mocks.charge).not.toHaveBeenCalled();
  });
  it("exposes a structured failure through the original key's status handle", async () => {
    const buildId = await signBuildHandle("6b0e5157c3a67ff67b97c09f", "key:dev54-key", secret);
    mocks.get.mockResolvedValue({ status: "failed", error: mobileBuildFailure({ status: "failed", message: "Cannot access the repository" }) });
    const response = await get({ request: new Request(`https://api.custardai.dev/api/public/v1/mobile/builds/${buildId}`), params: { buildId } });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("failed");
    expect(body.error.code).toBe("repository_unavailable");
    expect(body.downloadUrl).toBeNull();
  });
  it("refuses another partner's handle before reading the runner", async () => {
    const buildId = await signBuildHandle("6b0e5157c3a67ff67b97c09f", "key:someone-else", secret);
    expect((await get({ request: new Request("https://api.custardai.dev"), params: { buildId } })).status).toBe(404);
    expect(mocks.get).not.toHaveBeenCalled();
  });
  it("returns a safe retryable reason when the status provider is unavailable", async () => {
    const buildId = await signBuildHandle("6b0e5157c3a67ff67b97c09f", "key:dev54-key", secret);
    mocks.get.mockRejectedValue(new Error("temporary runner outage"));
    const response = await get({ request: new Request("https://api.custardai.dev"), params: { buildId } });
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("30");
    expect(mocks.get).toHaveBeenCalledTimes(2);
    const body = await response.json();
    expect(body.status).toBe("unknown");
    expect(body.details.retryable).toBe(true);
  });
  it("does not turn an initial status outage into a failed accepted build", async () => {
    mocks.get.mockRejectedValue(new Error("temporary runner outage"));
    expect((await post({ request: request() })).status).toBe(202);
    expect(mocks.charge).toHaveBeenCalledOnce();
  });
});