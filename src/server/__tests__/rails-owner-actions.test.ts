import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { priceForm, priceRule } from "@/lib/quarter-prices";
import { FeeRuleZ } from "@/server/rails/economics";
import { actingCard, actingCustomer, businessMove, holdApplies } from "@/server/rails/owner-actions";

const A = "3f2c1a10-1111-4222-8333-444455556666", B = "3f2c1a10-1111-4222-8333-444455557777";

describe("a customer on hold", () => {
  it("can be looked at but nothing can be changed, sent or spent for them", () => {
    expect(holdApplies("GET", ["customers", A])).toBe(false);
    expect(holdApplies("GET", ["customers", A, "balance"])).toBe(false);
    expect(holdApplies("POST", ["transfers"])).toBe(true);
    expect(holdApplies("POST", ["vas", "airtime"])).toBe(true);
    expect(holdApplies("PATCH", ["cards", A])).toBe(true);
  });
  it("never has a card's full details shown", () => {
    expect(holdApplies("GET", ["cards", A, "secure"])).toBe(true);
    expect(holdApplies("GET", ["cards", A, "token"])).toBe(true);
    expect(holdApplies("GET", ["cards", A, "transactions"])).toBe(false);
  });
  it("is the one sending, never the one receiving", () => {
    expect(actingCustomer(["transfers", "wallet"], { customer_id: A, to_customer_id: B })).toBe(A);
    expect(actingCustomer(["transfers", "wallet"], { to_customer_id: B })).toBeNull();
    expect(actingCustomer(["customers", A, "cards"], { customer_id: B })).toBe(A);
    expect(actingCustomer(["vas", "airtime"], { customer_id: "x" })).toBeNull();
    expect(actingCard(["cards", A, "fund"])).toBe(A);
    expect(actingCard(["customers", A])).toBeNull();
  });
});

describe("switching a business", () => {
  it("needs its share before it leaves test mode for real money", () => {
    expect(businessMove({ status: "testing", revenue_share_pct: 0 }, { status: "active" })).toMatchObject({ ok: false, code: "share_needed" });
    expect(businessMove({ status: "testing", revenue_share_pct: 0 }, { status: "active", revenue_share_pct: 20 })).toEqual({ ok: true, patch: { status: "active", revenue_share_pct: 20 }, wentLive: true });
  });
  it("switches off and back on without touching the share", () => {
    expect(businessMove({ status: "active", revenue_share_pct: 20 }, { status: "suspended" })).toEqual({ ok: true, patch: { status: "suspended" }, wentLive: false });
    expect(businessMove({ status: "suspended", revenue_share_pct: 20 }, { status: "active" })).toEqual({ ok: true, patch: { status: "active" }, wentLive: false });
  });
  it("refuses a share outside 0 to 100, an unknown state and no change", () => {
    expect(businessMove({ status: "active", revenue_share_pct: 20 }, { revenue_share_pct: 101 }).ok).toBe(false);
    expect(businessMove({ status: "active", revenue_share_pct: 20 }, { status: "closed" }).ok).toBe(false);
    expect(businessMove({ status: "active", revenue_share_pct: 20 }, { status: "active", revenue_share_pct: 20 })).toMatchObject({ ok: false, code: "no_change" });
  });
});

describe("editing one of Quarter's prices", () => {
  it("saves exactly the rule it was shown when nothing is changed", () => {
    for (const rule of [
      { flat: "100", partner_pct: 0 }, { partner_max_bps: 500, partner_max_usdt: "5", spread_bps: 200, usdt_fee: "0" },
      { min: "0.50", partner_pct: 0, percent: 1.5, platform_only: true, spread_bps: 300 }, { cost_markup_pct: 50, flat: "0", free_per_month: 5 },
      { tiers: [{ from: "0", fee: "15", platform: "10" }, { from: "5000", fee: "25", platform: "15" }] },
    ]) {
      const built = priceRule(priceForm(rule));
      expect(built).toEqual({ ok: true, rule });
      expect(FeeRuleZ.strict().safeParse(built.ok ? built.rule : null).success).toBe(true);
    }
  });
  it("turns a typed margin of 2.5% into 250 and a new fee into the saved amount", () => {
    const form = priceForm({ flat: "100", spread_bps: 200 });
    form.values.flat = "150"; form.values.spread_bps = "2.5";
    expect(priceRule(form)).toEqual({ ok: true, rule: { flat: "150", spread_bps: 250 } });
  });
  it("refuses a band where Quarter's part is more than the fee, and anything that is not a number", () => {
    expect(priceRule({ values: {}, bands: [{ from: "0", fee: "15", platform: "20" }], platformOnly: false }).ok).toBe(false);
    expect(priceRule({ values: { flat: "1e3" }, bands: null, platformOnly: false }).ok).toBe(false);
    expect(priceRule({ values: { partner_pct: "120" }, bands: null, platformOnly: false }).ok).toBe(false);
  });
});

describe("putting a customer on hold in PostgreSQL", () => {
  let db: PGlite;
  const owner = "00000000-0000-0000-0000-00000000000a", partner = "00000000-0000-0000-0000-000000000001";
  const hold = async (id: string, on: boolean, why: string | null = null) => (await db.query<{ r: Record<string, unknown> }>("select quarter_hold_customer($1,$2,$3,$4) r", [owner, id, on, why])).rows[0]?.r;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table rails_customers(id uuid primary key, partner_id uuid, pooled boolean not null default false);
      create table rails_sessions(id serial primary key, customer_id uuid, expires_at timestamptz);`);
    await db.exec(readFileSync("drizzle/migrations/0071_quarter_owner_controls.sql", "utf8"));
  }, 60000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("delete from quarter_owner_actions; delete from rails_sessions; delete from rails_customers;");
    await db.query("insert into rails_customers(id, partner_id, pooled) values($1,$3,false),($2,$3,true)", [A, B, partner]);
    await db.query("insert into rails_sessions(customer_id, expires_at) values($1, now() + interval '1 hour'),($2, now() + interval '1 hour')", [A, B]);
  });
  it("signs them out everywhere, leaves everyone else signed in, and records who did it", async () => {
    expect(await hold(A, true, "  chargeback  ")).toMatchObject({ ok: true, held: true, changed: true });
    const live = await db.query<{ customer_id: string }>("select customer_id from rails_sessions where expires_at > now()");
    expect(live.rows.map((r) => r.customer_id)).toEqual([B]);
    const log = await db.query<{ action: string; actor_user_id: string; detail: { note?: string } }>("select action, actor_user_id, detail from quarter_owner_actions");
    expect(log.rows).toEqual([{ action: "customer_hold", actor_user_id: owner, detail: { note: "chargeback" } }]);
  });
  it("does nothing the second time, and release clears the hold", async () => {
    await hold(A, true);
    expect(await hold(A, true)).toMatchObject({ ok: true, changed: false });
    expect(await hold(A, false)).toMatchObject({ ok: true, held: false, changed: true });
    expect((await db.query<{ held_at: string | null }>("select held_at from rails_customers where id=$1", [A])).rows[0]?.held_at).toBeNull();
    expect((await db.query<{ n: number }>("select count(*)::int n from quarter_owner_actions")).rows[0]?.n).toBe(2);
  });
  it("refuses a business's company customer and someone who does not exist", async () => {
    expect(await hold(B, true)).toMatchObject({ ok: false, code: "company_customer" });
    expect(await hold(owner, true)).toMatchObject({ ok: false, code: "not_found" });
  });
});
