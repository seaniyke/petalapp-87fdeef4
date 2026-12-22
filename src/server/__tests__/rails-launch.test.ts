import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LAUNCH_FEE_USD, PREVIEW_CUSTOMER_LIMIT, isPreview, launchFeeWords, launchPaid, launchRef, mayOpenCustomer, previewSlots } from "@/server/rails/launch";
import { payLaunch } from "@/server/rails/launch.server";

/**
 * Going live: the fee the owner settled on 18 Dec 2026, the ten-account preview cap, and the one charge per
 * business. These are the rules the studio, the address form and the bank's sign-up all read.
 */
describe("going live", () => {
  it("costs the fee the owner settled, with the domain's own price named as separate", () => {
    expect(LAUNCH_FEE_USD).toBe("199.99");
    expect(launchFeeWords()).toBe("$199.99 in credit, plus the domain's own price");
  });

  it("lets a preview open ten customer accounts and no more", () => {
    expect(PREVIEW_CUSTOMER_LIMIT).toBe(10);
    expect(previewSlots("testing", 0)).toBe(10);
    expect(previewSlots("testing", 9)).toBe(1);
    expect(previewSlots("testing", 10)).toBe(0);
    expect(previewSlots("testing", 40)).toBe(0);
  });

  it("puts no cap on a business that is live", () => {
    expect(previewSlots("active", 500)).toBeNull();
    expect(mayOpenCustomer("active", 500)).toBe(true);
  });

  it("refuses one more account only once the preview is full", () => {
    expect(mayOpenCustomer("testing", 9)).toBe(true);
    expect(mayOpenCustomer("testing", 10)).toBe(false);
  });

  it("treats a business with no customer count yet as empty, not full", () => {
    expect(previewSlots("testing", null)).toBe(10);
    expect(mayOpenCustomer("testing", undefined)).toBe(true);
  });

  it("marks a business paid only when the launch has a time on it", () => {
    expect(launchPaid({ launch_paid_at: null })).toBe(false);
    expect(launchPaid({})).toBe(false);
    expect(launchPaid({ launch_paid_at: "2026-12-18T18:00:00.000Z" })).toBe(true);
  });

  it("names the charge one per business, ever", () => {
    expect(launchRef("abc")).toBe("launch:abc");
    expect(launchRef("abc")).toBe(launchRef("abc"));
    expect(launchRef("abc")).not.toBe(launchRef("def"));
  });

  it("calls only a business still in test mode a preview", () => {
    expect(isPreview("testing")).toBe(true);
    expect(isPreview("active")).toBe(false);
    expect(isPreview("suspended")).toBe(false);
  });
});

/** The database settles the fee in one call; these check the studio is told the truth about each answer. */
describe("paying the launch fee", () => {
  /** `product` is the business's built product, when it has one; `unread` makes that lookup fail. */
  const sbReturning = (result: unknown, error: unknown = null, product: unknown = null, unread = false) => {
    const fees: unknown[] = [];
    return { fees, rpc: async (_name: string, args: { p_fee: unknown }) => { fees.push(args.p_fee); return { data: result, error }; }, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: product, error: unread ? { message: "down" } : null }) }) }) }) };
  };

  it("charges a ready built product its own price step, and everyone else the own-address fee", async () => {
    const plain = sbReturning({ status: "paid", paid_at: "x" }), built = sbReturning({ status: "paid", paid_at: "x" }, null, { state: "ready", price_usd: "499.99" });
    await payLaunch(plain, { id: "abc", launch_paid_at: null });
    await payLaunch(built, { id: "abc", launch_paid_at: null });
    expect([plain.fees, built.fees]).toEqual([["199.99"], ["499.99"]]);
  });

  it("takes nothing when the built product cannot be read", async () => {
    const sb = sbReturning({ status: "paid", paid_at: "x" }, null, null, true);
    await expect(payLaunch(sb, { id: "abc", launch_paid_at: null })).resolves.toMatchObject({ ok: false, code: "not_charged" });
    expect(sb.fees).toEqual([]);
  });

  it("takes the fee once and marks the business paid", async () => {
    const sb = sbReturning({ status: "paid", paid_at: "2026-12-18T18:00:00Z" });
    await expect(payLaunch(sb, { id: "abc", launch_paid_at: null })).resolves.toEqual({ ok: true, already: false, paid_at: "2026-12-18T18:00:00Z" });
  });

  it("does not skip a product payment because the bank address was paid", async () => {
    const sb = sbReturning({ status: "paid", paid_at: "new" }, null, { state: "ready", price_usd: "199.99" });
    await expect(payLaunch(sb, { id: "abc", launch_paid_at: "old" })).resolves.toMatchObject({ ok: true, already: false });
    expect(sb.fees).toEqual(["199.99"]);
  });

  it("never charges an unfinished or unpriced product", async () => {
    for (const product of [{ state: "building" }, { state: "shipping" }, { state: "failed" }, { state: "ready", price_usd: null }, { state: "ready", price_usd: "39.99" }]) {
      const sb = sbReturning({ status: "paid" }, null, product);
      await expect(payLaunch(sb, { id: "abc", launch_paid_at: "old" })).resolves.toMatchObject({ ok: false, code: "not_charged" });
      expect(sb.fees).toEqual([]);
    }
  });

  it("refuses a business whose credit cannot cover the fee, naming what it has", async () => {
    const out = await payLaunch(sbReturning({ status: "insufficient", balance: 4 }), { id: "abc", launch_paid_at: null });
    expect(out).toMatchObject({ ok: false, code: "insufficient_credit" });
    expect((out as { message: string }).message).toContain("$4.00");
  });

  it("returns the earlier result when the fee was already taken", async () => {
    await expect(payLaunch(sbReturning({ status: "already", paid_at: "2026-12-18T17:00:00Z" }), { id: "abc", launch_paid_at: null }))
      .resolves.toMatchObject({ ok: true, already: true });
  });

  it("changes nothing when the database cannot settle", async () => {
    await expect(payLaunch(sbReturning(null, { message: "boom" }), { id: "abc", launch_paid_at: null }))
      .resolves.toMatchObject({ ok: false, code: "not_charged" });
  });
});


describe("launch settlement in PostgreSQL", () => {
  let db: PGlite;
  const partner = "00000000-0000-0000-0000-000000000001";
  const project = "00000000-0000-0000-0000-000000000002";
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table rails_partners(id uuid primary key, assistant_enabled boolean not null default false, launch_paid_at timestamptz, updated_at timestamptz default now());
      create table rails_partner_credits(partner_id uuid, amount_usd numeric, kind text, ref text, details jsonb, unique(partner_id,ref));
      create table turn_economics(project_id uuid, credits_charged numeric, credits_refunded numeric);`);
    await db.exec(readFileSync("drizzle/migrations/0069_quarter_products.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0070_quarter_product_launch_safety.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0077_quarter_domain_price_and_helper_default.sql", "utf8"));
  }, 60000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("delete from quarter_products; delete from rails_partner_credits; delete from rails_partners; delete from turn_economics;");
    await db.query("insert into rails_partners(id) values($1)", [partner]);
    await db.query("insert into rails_partner_credits values($1,3000,'topup','start','{}')", [partner]);
  });
  const settle = async (fee: string) => (await db.query<{ v: { status: string } }>("select settle_quarter_launch($1,$2) as v", [partner, fee])).rows[0]?.v;
  const product = async (state = "ready", price: string | null = "199.99") => {
    await db.query("insert into quarter_products(partner_id,project_id,brief,state,url,price_usd) values($1,$2,'a product',$3,'https://product.example',$4)", [partner, project, state, price]);
  };
  const charges = async () => (await db.query<{ amount_usd: string }>("select amount_usd from rails_partner_credits where kind='launch' order by ref")).rows.map((r) => r.amount_usd);
  it("refuses building, shipping, failed and unpriced products without debiting", async () => {
    for (const [state, price] of [["building","199.99"], ["shipping","199.99"], ["failed","199.99"], ["ready",null]] as const) {
      await db.exec("delete from quarter_products");
      await product(state, price);
      expect(await settle("39.99")).toMatchObject({ status: "not_ready" });
      expect(await charges()).toEqual([]);
    }
  });
  it("rejects a smaller caller fee and settles a typical $199.99 product only once", async () => {
    await product();
    expect(await settle("39.99")).toMatchObject({ status: "fee_changed" });
    const paid = await Promise.all([settle("199.99"), settle("199.99")]);
    expect(paid.map((r) => r?.status).sort()).toEqual(["already","paid"]);
    expect(await charges()).toEqual(["-199.99"]);
  });
  it("keeps a bank address payment valid but charges a later product separately", async () => {
    // The old $39.99 is refused; an own domain name costs the starting price.
    expect(await settle("39.99")).toMatchObject({ status: "fee_changed" });
    expect(await settle("199.99")).toMatchObject({ status: "paid" });
    expect(await settle("199.99")).toMatchObject({ status: "already" });
    await product("ready", "499.99");
    expect(await settle("499.99")).toMatchObject({ status: "paid" });
    expect(await settle("499.99")).toMatchObject({ status: "already" });
    expect(await charges()).toEqual(["-199.99", "-499.99"]);
    expect((await db.query<{ paid: boolean }>("select launch_paid_at is not null as paid from rails_partners")).rows[0]?.paid).toBe(true);
  });
  it("switches the customer helper on for a new business", async () => {
    expect((await db.query<{ on: boolean }>("select assistant_enabled as on from rails_partners")).rows[0]?.on).toBe(true);
  });
  it("refuses insufficient credit without marking the product paid", async () => {
    await db.exec("update rails_partner_credits set amount_usd=5");
    await product();
    expect(await settle("199.99")).toMatchObject({ status: "insufficient" });
    expect(await charges()).toEqual([]);
    expect((await db.query<{ paid_at: string | null }>("select paid_at from quarter_products")).rows[0]?.paid_at).toBeNull();
  });
  it("totals every billed run and refuses missing economics", async () => {
    const work = async () => (await db.query<{ n: string | null }>("select quarter_product_work($1) as n", [project])).rows[0]?.n;
    expect(await work()).toBeNull();
    await db.query("insert into turn_economics values($1,40,2),($1,30,3)", [project]);
    expect(await work()).toBe("65");
  });
});
