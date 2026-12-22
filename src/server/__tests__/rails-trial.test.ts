import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { previewRefusal, trialNotice, trialOf } from "@/server/rails/trial";
import { trialWorker } from "@/server/rails/trial-worker";
import { StoreDetails, storeNext } from "@/lib/quarter-store";
const start = "2026-12-22T00:00:00Z";
const at = (days: number) => Date.parse(start) + days * 86_400_000;
const unpaid = { trial_started_at: start, paid_at: null };
describe("the 14-day product trial", () => {
  it("starts at readiness and expires at exactly fourteen days", () => {
    expect(trialOf({ paid_at: null, trial_started_at: null }, at(50)).state).toBe("waiting");
    expect(trialOf(unpaid, at(0))).toMatchObject({ state: "active", days_left: 14 });
    expect(trialOf(unpaid, at(14) - 1).state).toBe("active");
    expect(trialOf(unpaid, at(14))).toMatchObject({ state: "expired", days_left: 0 });
  });
  it("payment reactivates an expired product and has no new expiry", () => {
    expect(trialOf({ ...unpaid, paid_at: start }, at(90))).toEqual({ state: "paid", expires_at: null, days_left: null });
  });
  it("caps unpaid products at ten regardless of partner approval, but not standalone banks", () => {
    expect(previewRefusal(unpaid, 9, at(3))).toBeNull();
    expect(previewRefusal(unpaid, 10, at(3))).toBe("preview_full");
    expect(previewRefusal(unpaid, 0, at(14))).toBe("trial_expired");
    expect(previewRefusal(null, 200, at(50))).toBeNull();
    expect(previewRefusal({ ...unpaid, paid_at: start }, 200, at(50))).toBeNull();
  });
  it("reminds at day twelve and expiry once, never warning after expiry", () => {
    expect(trialNotice(unpaid, at(11.9))).toBeNull();
    expect(trialNotice(unpaid, at(12))).toBe("warning");
    expect(trialNotice({ ...unpaid, trial_warning_at: start }, at(12))).toBeNull();
    expect(trialNotice(unpaid, at(14))).toBe("expired");
    expect(trialNotice({ ...unpaid, trial_expired_notice_at: start }, at(15))).toBeNull();
    expect(trialNotice({ ...unpaid, paid_at: start }, at(13))).toBeNull();
  });
});
describe("immutable and stable Pages address protection", () => {
  afterEach(() => vi.unstubAllGlobals());
  async function worker() { return (await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(trialWorker("123", "https://usequarter.com")).toString("base64")}`)).default; }
  it("blocks all paths after expiry without touching assets", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ allowed: false, paid: false })));
    const assets = vi.fn();
    const w = await worker();
    for (const path of ["/", "/dashboard", "/assets/main.js"]) {
      const r = await w.fetch(new Request(`https://immutable.pages.dev${path}`), { ASSETS: { fetch: assets } });
      expect(r.status).toBe(402);
      expect(r.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(assets).not.toHaveBeenCalled();
  });
  it("fails closed when trial state cannot be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect((await (await worker()).fetch(new Request("https://stable.pages.dev/"), { ASSETS: {} })).status).toBe(503);
  });
  it("serves a paid product immediately without the unpaid badge", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ allowed: true, paid: true })));
    const assets = vi.fn(async () => new Response("paid app", { headers: { "Content-Type": "text/html" } }));
    const r = await (await worker()).fetch(new Request("https://immutable.pages.dev/"), { ASSETS: { fetch: assets } });
    expect(await r.text()).toBe("paid app");
    expect(assets).toHaveBeenCalledOnce();
  });
  it("adds Quarter branding to unpaid HTML at the serving boundary", async () => {
    let added = "";
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ allowed: true, paid: false })));
    vi.stubGlobal("HTMLRewriter", class { on(_tag: string, handler: any) { handler.element({ append: (s: string) => { added = s; } }); return this; } transform(r: Response) { return r; } });
    await (await worker()).fetch(new Request("https://immutable.pages.dev/"), { ASSETS: { fetch: async () => new Response("app", { headers: { "Content-Type": "text/html" } }) } });
    expect(added).toContain("Powered by Quarter");
  });
});
describe("store guidance never claims an undelivered package is ready", () => {
  const base = { platform: "ios" as const, app_name: "Circle", description: "A savings app", support_email: "hello@example.com", privacy_url: "https://example.com/privacy", account_ready: true, bundle_id: "com.circle.app" };
  it("waits on the package even with all owner details filled", () => expect(storeNext(base, false)).toBe("package"));
  it("requires the owner's account and product-specific details", () => {
    expect(storeNext({ ...base, account_ready: false }, true)).toBe("account");
    expect(storeNext({ ...base, privacy_url: "" }, true)).toBe("details");
  });
  it("refuses insecure privacy links and invalid support email", () => {
    expect(StoreDetails.safeParse({ ...base, privacy_url: "http://example.com" }).success).toBe(false);
    expect(StoreDetails.safeParse({ ...base, support_email: "secret" }).success).toBe(false);
  });
});
describe("database trial authority", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE rails_partners(id uuid PRIMARY KEY);
      CREATE TABLE rails_customers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), partner_id uuid, account_type text);
      CREATE TABLE quarter_products(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), partner_id uuid, project_id uuid, state text, paid_at timestamptz);`);
    await db.exec(readFileSync("drizzle/migrations/0072_quarter_trial_and_store.sql", "utf8"));
  }, 60000);
  afterAll(async () => db?.close());
  const p = "00000000-0000-0000-0000-000000000001";
  it("starts once when ready, not while building or on later edits", async () => {
    await db.query("INSERT INTO rails_partners VALUES($1)", [p]);
    await db.query("INSERT INTO quarter_products(partner_id,state) VALUES($1,'building')", [p]);
    expect((await db.query<{ trial_started_at: string | null }>("SELECT trial_started_at FROM quarter_products")).rows[0]?.trial_started_at).toBeNull();
    await db.exec("UPDATE quarter_products SET state='ready'");
    const first = (await db.query<{ trial_started_at: string }>("SELECT trial_started_at FROM quarter_products")).rows[0]?.trial_started_at;
    await db.exec("UPDATE quarter_products SET trial_started_at=now()+interval '10 days'");
    expect((await db.query<{ trial_started_at: string }>("SELECT trial_started_at FROM quarter_products")).rows[0]?.trial_started_at).toEqual(first);
  });
  it("serializes the tenth account and rejects the eleventh without altering existing accounts", async () => {
    for (let i=0;i<9;i++) await db.query("INSERT INTO rails_customers(partner_id,account_type) VALUES($1,'individual')", [p]);
    const results = await Promise.allSettled([db.query("INSERT INTO rails_customers(partner_id,account_type) VALUES($1,'individual')", [p]), db.query("INSERT INTO rails_customers(partner_id,account_type) VALUES($1,'individual')", [p])]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM rails_customers")).rows[0]?.n).toBe(10);
  });
  it("expired trial blocks a new account at the database boundary without changing existing customers", async () => {
    const other = "00000000-0000-0000-0000-000000000002";
    await db.query("INSERT INTO rails_partners VALUES($1)", [other]);
    await db.query("INSERT INTO quarter_products(partner_id,state,trial_started_at) VALUES($1,'ready',now()-interval '15 days')", [other]);
    await expect(db.query("INSERT INTO rails_customers(partner_id,account_type) VALUES($1,'individual')", [other])).rejects.toThrow(/quarter_trial_expired/);
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM rails_customers")).rows[0]?.n).toBe(10);
  });
  it("payment removes the cap and private store details have RLS with no public grants", async () => {
    await db.exec("UPDATE quarter_products SET paid_at=now()");
    await db.query("INSERT INTO rails_customers(partner_id,account_type) VALUES($1,'individual')", [p]);
    expect((await db.query<{ n: number }>("SELECT count(*)::int AS n FROM rails_customers")).rows[0]?.n).toBe(11);
    expect((await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE relname='quarter_store_submissions'")).rows[0]?.relrowsecurity).toBe(true);
    expect((await db.query<{ allowed: boolean }>("SELECT has_table_privilege('authenticated','quarter_store_submissions','SELECT') AS allowed")).rows[0]?.allowed).toBe(false);
  });
});

vi.mock("@/server/rails/credit-email.server", () => ({ deliver: vi.fn(async () => true) }));
vi.mock("@/server/rails/owner-email.server", () => ({ ownerAddress: vi.fn(async () => ({ name: "Trial business", to: "nobody@example.com" })) }));
describe("trial reminders use the existing sender and durable delivery state", () => {
  async function pass(prior: string | null = null, paid = false, sends = true) {
    const { deliver } = await import("@/server/rails/credit-email.server");
    const { sweepTrialNotices } = await import("@/server/rails/trial.server");
    vi.mocked(deliver).mockReset().mockResolvedValue(sends);
    const writes: Record<string, unknown>[] = [];
    const row = { id: "product", partner_id: "business", ...unpaid, trial_notice_after: start, trial_warning_at: null, trial_expired_notice_at: null };
    const sb = { from(table: string) {
      let writing = false;
      const q: any = { select: () => q, eq: () => q, is: () => q, lte: () => q, order: () => q,
        limit: async () => ({ data: [row], error: null }),
        update: (change: Record<string, unknown>) => { writing = true; writes.push(change); return q; },
        maybeSingle: async () => ({ data: writing ? { id: row.id } : table === "quarter_email_messages" ? prior ? { status: prior } : null : { paid_at: paid ? start : null }, error: null }),
        then: (resolve: (v: any) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve),
      }; return q;
    } };
    const result = await sweepTrialNotices(sb, new Date(at(14)));
    return { result, writes, deliver };
  }
  it("sends a single expiry notice and saves its completion", async () => {
    const { result, writes, deliver } = await pass();
    expect(result.sent).toBe(1);
    expect(deliver).toHaveBeenCalledWith("nobody@example.com", "business", "quarter-trial-expired-product", expect.any(String), expect.anything(), "account");
    expect(writes.some((w) => w["trial_expired_notice_at"])).toBe(true);
  });
  it("never re-sends a recorded notice or sends after a concurrent payment", async () => {
    const prior = await pass("accepted");
    expect(prior.deliver).not.toHaveBeenCalled();
    const paid = await pass(null, true);
    expect(paid.result.sent).toBe(0);
    expect(paid.deliver).not.toHaveBeenCalled();
  });
  it("does not mark a failed email complete, and retries it later", async () => {
    const failed = await pass("failed", false, false);
    expect(failed.result.sent).toBe(0);
    expect(failed.writes.some((w) => w["trial_expired_notice_at"])).toBe(false);
    expect(failed.writes[0]?.["trial_notice_after"]).toBe(new Date(at(14)+3_600_000).toISOString());
  });
});
