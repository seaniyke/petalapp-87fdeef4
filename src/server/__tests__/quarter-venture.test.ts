import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovedBrief, VentureNotice, buildBrief } from "@/lib/quarter-venture";
import { openingRequest, hmacHex } from "../rails/custard";
import { handleCustardNotice } from "../rails/custard.server";
import { readProductBrief, openBusiness } from "../rails/custard-api.server";
import { GUIDANCE_VERSION } from "../rails/custard-guidance";
const ID = "7b0c1f6e-0f0a-4c57-9a55-0d6c6b8f2a11", WS = "a36ca2de-1111-4222-8333-444455556666";
export const approved = { schema: "custard.product_brief.v1" as const, brief_id: "brief-one", version: 1, approved_at: "2026-12-29T18:00:00.000Z", brief: { product_name: "Market Pay", summary: "Payments for market traders", problem: null, product_type: "payments" as const, audience: "Market traders", countries: ["NG"], features: [{ name: "Payment links", detail: "Links for sellers" }], money_in: "Bank transfers", money_out: "Seller payouts", pricing: "To be decided", brand_direction: "Warm and simple", existing_product: null, launch_scope: "One market", later: ["Later-only reminders"], success_measure: null, target_launch: null, open_questions: ["Unconfirmed interest"] } };
const notice = { ...approved, event: "custard.venture.brief_approved", sent_at: approved.approved_at, workspace_id: WS, external_id: ID, workspace_name: "Market Pay" };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function database(path = "build") {
  let saved: typeof approved | null = null;
  const p = { id: ID, name: "Market Pay", start_path: path, status: "testing", brief: null, parts: null, owner_user_id: ID, custard_workspace_id: WS, custard_mode: path === "build" ? "venture" : "default", custard_guidance_version: GUIDANCE_VERSION };
  const rpc = vi.fn(async (_name: string, args: any) => { if (!saved || args.p_version > saved.version) saved = { schema: args.p_schema, brief_id: args.p_brief_id, version: args.p_version, approved_at: args.p_approved_at, brief: args.p_brief }; return { data: true, error: null }; });
  const reads = vi.fn();
  const sb = { rpc, auth: { admin: { getUserById: async () => ({ data: { user: { email: "owner@example.com", email_confirmed_at: approved.approved_at } } }) } }, from: (table: string) => {
    const filters: Record<string, string> = {}; let update: any;
    const q: any = { select: () => q, eq: (k: string, v: string) => { filters[k] = v; return q; }, update: (v: any) => { update = v; return q; }, is: () => q, not: () => q, limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => { if (update) Object.assign(p, update); reads(table); return { data: table === "rails_product_briefs" ? saved : filters["id"] && filters["id"] !== ID || filters["custard_workspace_id"] && filters["custard_workspace_id"] !== WS ? null : p, error: null }; },
      then: (resolve: any) => { Object.assign(p, update); return Promise.resolve(resolve({ error: null, data: p })); },
    }; return q;
  } };
  return { sb, rpc, reads, p, saved: () => saved };
}
async function request(n: unknown, good = true) {
  vi.stubEnv("QUARTER_CUSTARD_WEBHOOK_SECRET", "fixture-signature-key");
  const body = JSON.stringify(n), t = Math.floor(Date.now()/1000);
  const signature = await hmacHex(good ? "fixture-signature-key" : "different-key", `${t}.${body}`);
  return new Request("https://usequarter.com/api/public/custard/webhook", { method: "POST", headers: { "x-custard-signature": `t=${t},v1=${signature}` }, body });
}
describe("venture approval contract", () => {
  it("opens Build with no idea and venture mode, while Launch and Embed keep their opening body", () => {
    const b = { id: ID, name: "Market Pay", brief: null, email: "owner@example.com", emailConfirmed: true };
    expect(openingRequest({ ...b, mode: "venture" })).toMatchObject({ mode: "venture", external_id: ID });
    expect(openingRequest({ ...b, mode: "venture" })).not.toHaveProperty("brief");
    expect(openingRequest({ ...b, emailConfirmed: false, mode: "venture" })).toBeNull();
    for (const brief of ["Launch my financial app", "Embed services in my app"]) expect(openingRequest({ ...b, brief })).not.toHaveProperty("mode");
  });
  it("requires all fields and a genuine structured approval", () => {
    expect(VentureNotice.safeParse(notice).success).toBe(true);
    expect(ApprovedBrief.safeParse({ ...approved, approved_at: null }).success).toBe(false);
    expect(ApprovedBrief.safeParse({ ...approved, brief: { summary: "spoken yes" } }).success).toBe(false);
  });
  it("rejects a forged signature before reading or saving anything", async () => {
    const d = database(); expect((await handleCustardNotice(await request(notice, false), d.sb)).status).toBe(401);
    expect(d.reads).not.toHaveBeenCalled(); expect(d.rpc).not.toHaveBeenCalled();
  });
  it("stores a signed approval without starting a build, ignores repeats and older approvals", async () => {
    const d = database();
    for (const n of [notice, notice, { ...notice, brief_id: "brief-one", version: 2 }, notice]) expect((await handleCustardNotice(await request(n), d.sb)).status).toBe(200);
    expect(d.saved()?.version).toBe(2); expect(d.saved()?.brief_id).toBe("brief-one");
    expect(d.reads.mock.calls.flat()).not.toContain("quarter_products");
  });
  it("refuses another business's workspace and ignores approvals after a path switch", async () => {
    const d = database(); expect((await handleCustardNotice(await request({ ...notice, external_id: WS }), d.sb)).status).toBe(400); expect(d.rpc).not.toHaveBeenCalled();
    const launch = database("launch"); expect((await handleCustardNotice(await request(notice), launch.sb)).status).toBe(200); expect(launch.rpc).not.toHaveBeenCalled();
  });
  it("reads and stores a missed approval before build, never exposes a draft", async () => {
    vi.stubEnv("QUARTER_CUSTARD_API_KEY", "fixture-only-key"); const d = database();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...approved, mode: "venture", status: "approved", revising: true })));
    const facts = await readProductBrief(d.sb, ID); expect(facts.approved?.brief_id).toBe(approved.brief_id); expect(facts.revising).toBe(true);
    const draft = database(); vi.stubGlobal("fetch", vi.fn(async () => Response.json({ mode: "venture", status: "drafting", revising: false, brief: null })));
    expect((await readProductBrief(draft.sb, ID)).approved).toBeNull();
  });
  it("preserves an approved version when the service is unavailable; errors are not empty approvals", async () => {
    const d = database(); await handleCustardNotice(await request(notice), d.sb);
    vi.stubEnv("QUARTER_CUSTARD_API_KEY", "fixture-only-key"); vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    const f = await readProductBrief(d.sb, ID); expect(f.available).toBe(false); expect(f.approved?.version).toBe(1);
  });
  it("syncs an existing business into venture mode and back to default", async () => {
    vi.stubEnv("QUARTER_CUSTARD_API_KEY", "fixture-only-key");
    for (const path of ["build", "launch", "embed"]) {
      const d = database(path); d.p.custard_mode = "old";
      const mode = path === "build" ? "venture" : "default";
      const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
        expect(JSON.parse(String(init.body)).mode).toBe(mode);
        return Response.json({ ok: true, partner: { external_id: ID, workspace_id: WS, mode } });
      }); vi.stubGlobal("fetch", fetcher);
      expect(await openBusiness(d.sb, ID, true)).toEqual({ state: "linked" }); expect(d.p.custard_mode).toBe(mode);
    }
  });
  it("keeps an already-live Build business in default co-founder mode instead of venture mode", async () => {
    const d = database("build");
    d.p.status = "active";
    d.p.custard_mode = null as any;
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await openBusiness(d.sb, ID)).toEqual({ state: "linked" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("persists a legacy inferred Build path before accepting its approval", async () => {
    const d = database(); Object.assign(d.p, { start_path: null, brief: "A new payments product for traders" });
    expect((await handleCustardNotice(await request(notice), d.sb)).status).toBe(200);
    expect(d.p.start_path).toBe("build"); expect(d.saved()?.version).toBe(1);
  });
  it("builds the approved narrative without open questions or later-only items", () => {
    const text = buildBrief(approved); expect(text).toContain("Market Pay"); expect(text).toContain("Seller payouts"); expect(text).not.toContain("Unconfirmed interest"); expect(text).not.toContain("Later-only reminders"); expect(text).toContain("website");
  });
});
