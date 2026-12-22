import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { CREDITS_PER_USD } from "@/lib/credit-units";
import { CREDIT_USE, agreementBody } from "@/lib/quarter-agreement";
import { cloudCharge, cloudRef, cloudWindow, lagosDay } from "../rails/cloud-day";
import { sweepCloudDays } from "../rails/cloud-day.server";
import { DEFAULT_SCHEDULE, ruleFor } from "../rails/economics";
import { creditLine } from "../rails/partner-credit";

describe("the daily charge for running a business's app", () => {
  it("is 0.7 credits for a day the app is used", () => {
    const usd = cloudCharge(ruleFor("cloud_day", null));
    expect(usd).toBe("0.0700");
    expect(Number(usd) * CREDITS_PER_USD).toBeCloseTo(0.7, 6);
    expect(Number(usd) * CREDITS_PER_USD * 30).toBeCloseTo(21, 6);
  });

  it("follows a business's own rule, and a zero rule charges nothing", () => {
    expect(cloudCharge(ruleFor("cloud_day", { cloud_day: { flat: "0.05" } }))).toBe("0.0500");
    expect(Number(cloudCharge(ruleFor("cloud_day", { cloud_day: { flat: "0" } })))).toBe(0);
  });

  it("counts days on Lagos time and looks at yesterday and today", () => {
    expect(lagosDay(new Date("2026-12-22T22:59:59Z"))).toBe("2026-12-22");
    expect(lagosDay(new Date("2026-12-22T23:00:00Z"))).toBe("2026-12-23");
    expect(cloudWindow(new Date("2026-12-22T23:30:00Z"))).toEqual({ from: "2026-12-22", to: "2026-12-23" });
  });

  it("names one charge per day and shows it as running the app", () => {
    expect(cloudRef("2026-12-22")).toBe("cloud-2026-12-22");
    expect(cloudRef("yesterday")).toBeNull();
    expect(creditLine({ id: "1", kind: "cloud", amount_usd: "-0.07" })).toMatchObject({ added: false, amount: "0.70", label: "Running your app" });
  });

  it("prints in the agreement the same figures the price rules charge", () => {
    expect(Number(DEFAULT_SCHEDULE.cloud_day?.flat) * CREDITS_PER_USD).toBeCloseTo(Number(CREDIT_USE.app_day), 6);
    expect(DEFAULT_SCHEDULE.kyc_lookup?.flat).toBe(CREDIT_USE.lookup_naira);
    expect(Number(DEFAULT_SCHEDULE.kyc_verification?.flat) * CREDITS_PER_USD).toBeCloseTo(Number(CREDIT_USE.id_check), 6);
    expect(DEFAULT_SCHEDULE.support_resolution?.free_per_month).toBe(CREDIT_USE.assistant_free);
    const words = JSON.stringify(agreementBody({ kind: "individual", legal_name: "Chidi Emmanuel Nwosu", address: "4 Park Lane, GRA, Enugu, Nigeria" }));
    expect(words).toContain("uses 0.7 credits for each day your customers use it");
    expect(words).toContain("never uses your credits");
    expect(words).toContain("Credits are never taken from your customers' money");
    expect(words).toContain("your customers are not cut off");
  });
});

/** The database decides which days are owed; run in real PostgreSQL. */
describe("which days are charged", () => {
  let db: PGlite;
  const live = "11111111-1111-1111-1111-111111111111", testing = "22222222-2222-2222-2222-222222222222", quiet = "33333333-3333-3333-3333-333333333333";
  const due = async (from: string, to: string) => (await db.query<{ partner_id: string; day: string }>("select partner_id, to_char(day, 'YYYY-MM-DD') as day from quarter_cloud_days_due($1::date, $2::date)", [from, to])).rows;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table rails_partners (id uuid primary key, status text not null, revenue_share_pct numeric, fee_schedule jsonb, markups jsonb);
      create table rails_transactions (id uuid primary key default gen_random_uuid(), partner_id uuid not null, created_at timestamptz not null);
      create table rails_sessions (id uuid primary key default gen_random_uuid(), partner_id uuid not null, created_at timestamptz not null, last_seen_at timestamptz);
      create table rails_partner_credits (id uuid primary key default gen_random_uuid(), partner_id uuid not null, amount_usd numeric not null, kind text not null, ref text not null, details jsonb, created_at timestamptz not null default now(), unique (partner_id, ref));
      create table rails_fee_defaults (operation text primary key, rule jsonb not null);`);
    await db.exec(readFileSync("drizzle/migrations/0081_quarter_cloud_active_days.sql", "utf8"));
  });
  afterAll(async () => { await db.close(); });
  beforeEach(async () => {
    await db.exec("delete from rails_partner_credits; delete from rails_sessions; delete from rails_transactions; delete from rails_partners;");
    await db.query("insert into rails_partners (id, status) values ($1, 'active'), ($2, 'testing'), ($3, 'active')", [live, testing, quiet]);
  });

  it("charges a live business for a day money moved or a customer signed in, once for the day", async () => {
    await db.query("insert into rails_transactions (partner_id, created_at) values ($1, '2026-12-22T09:00:00Z'), ($1, '2026-12-22T15:00:00Z')", [live]);
    await db.query("insert into rails_sessions (partner_id, created_at, last_seen_at) values ($1, '2026-12-20T09:00:00Z', '2026-12-23T08:00:00Z')", [live]);
    expect(await due("2026-12-22", "2026-12-23")).toEqual([{ partner_id: live, day: "2026-12-22" }, { partner_id: live, day: "2026-12-23" }]);
  });

  it("never charges a quiet day or a business still in test mode", async () => {
    await db.query("insert into rails_transactions (partner_id, created_at) values ($1, '2026-12-22T09:00:00Z')", [testing]);
    expect(await due("2026-12-22", "2026-12-23")).toEqual([]);
  });

  it("puts a late evening movement on the Lagos day it happened", async () => {
    await db.query("insert into rails_transactions (partner_id, created_at) values ($1, '2026-12-22T23:30:00Z')", [live]);
    expect(await due("2026-12-22", "2026-12-23")).toEqual([{ partner_id: live, day: "2026-12-23" }]);
  });

  it("does not list a day that was already charged", async () => {
    await db.query("insert into rails_transactions (partner_id, created_at) values ($1, '2026-12-22T09:00:00Z')", [live]);
    await db.query("insert into rails_partner_credits (partner_id, amount_usd, kind, ref) values ($1, -0.07, 'cloud', 'cloud-2026-12-22')", [live]);
    expect(await due("2026-12-22", "2026-12-23")).toEqual([]);
  });

  it("takes 0.7 credits for a used day and nothing more when looked at again", async () => {
    await db.query("insert into rails_transactions (partner_id, created_at) values ($1, '2026-12-22T09:00:00Z')", [live]);
    // A small stand-in for the database client, speaking to the same PostgreSQL.
    const sb: any = {
      rpc: async (_: string, a: { p_from: string; p_to: string }) => ({ data: await due(a.p_from, a.p_to), error: null }),
      from: (table: string) => table === "rails_partners"
        ? { select: () => ({ in: async (_c: string, ids: string[]) => ({ data: (await db.query("select id, revenue_share_pct, fee_schedule, markups from rails_partners where id = any($1::uuid[])", [ids])).rows, error: null }) }) }
        : table === "rails_fee_defaults" ? { select: async () => ({ data: [], error: null }) }
        : { insert: async (r: any) => { try { await db.query("insert into rails_partner_credits (partner_id, amount_usd, kind, ref, details) values ($1, $2, $3, $4, $5)", [r.partner_id, r.amount_usd, r.kind, r.ref, JSON.stringify(r.details)]); return { error: null }; } catch { return { error: { code: "23505" } }; } } },
    };
    const now = new Date("2026-12-22T20:00:00Z");
    expect(await sweepCloudDays(sb, now)).toEqual({ due: 1, charged: 1 });
    expect(await sweepCloudDays(sb, now)).toEqual({ due: 0, charged: 0 });
    const rows = (await db.query<{ total: string; n: number }>("select sum(amount_usd)::text as total, count(*)::int as n from rails_partner_credits where partner_id = $1", [live])).rows[0];
    expect(rows?.n).toBe(1);
    expect(Number(rows?.total) * CREDITS_PER_USD).toBeCloseTo(-0.7, 6);
  });
});
