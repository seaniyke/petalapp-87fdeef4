import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LAUNCH_FEE_USD, PREVIEW_CUSTOMER_LIMIT, isPreview, launchFeeWords, launchPaid, mayOpenCustomer, previewSlots } from "@/server/rails/launch";

/**
 * Going live: the fee the owner settled on 18 Dec 2026, the ten-account preview cap, and the one charge per
 * business. These are the rules the studio, the address form and the bank's sign-up all read.
 */
describe("going live", () => {
  it("costs the fee the owner settled, with the domain's own price named as separate", () => {
    expect(LAUNCH_FEE_USD).toBe("199.99");
    expect(launchFeeWords()).toBe("$199.99 by bank transfer, plus the domain's own price");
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

  it("calls only a business still in test mode a preview", () => {
    expect(isPreview("testing")).toBe(true);
    expect(isPreview("active")).toBe(false);
    expect(isPreview("suspended")).toBe(false);
  });
});

/**
 * Every payment to Quarter is an invoice paid by one bank transfer. These run the real database rules: what an
 * invoice costs, and that the bank's confirmation pays it and does what it bought exactly once.
 */
describe("invoices paid by bank transfer, in PostgreSQL", () => {
  let db: PGlite;
  const partner = "00000000-0000-0000-0000-000000000001";
  const project = "00000000-0000-0000-0000-000000000002";
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table rails_partners(id uuid primary key, name text not null default 'Acme', status text not null default 'active', revenue_share_pct numeric default 0, assistant_enabled boolean not null default false, launch_paid_at timestamptz, updated_at timestamptz default now());
      create table rails_partner_credits(partner_id uuid, amount_usd numeric, kind text, ref text, details jsonb, unique(partner_id,ref));
      create table turn_economics(project_id uuid, credits_charged numeric, credits_refunded numeric);
      create table quarter_applications(id uuid primary key default gen_random_uuid(), partner_id uuid unique, status text, share numeric, answers jsonb not null default '{}');
      create sequence quarter_invoice_seq start 1001;
      create table quarter_invoices(id uuid primary key default gen_random_uuid(), partner_id uuid not null, number text not null unique, ref text not null unique, description text not null, amount_usd numeric not null, status text not null default 'open', billed_to jsonb not null default '{}', issued_at timestamptz not null default now(), paid_at timestamptz);
      create table rails_credit_topups(id uuid primary key default gen_random_uuid(), partner_id uuid not null, amount_usd numeric not null, amount_ngn numeric not null, rate numeric not null default 1500, status text not null default 'pending', session_id text unique, paid_amount numeric, paid_at timestamptz, review_reason text, invoice_id uuid, updated_at timestamptz default now());`);
    await db.exec(readFileSync("drizzle/migrations/0069_quarter_products.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0070_quarter_product_launch_safety.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0077_quarter_domain_price_and_helper_default.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0079_quarter_invoices_one_payment_path.sql", "utf8"));
    // The price rule that replaced the four fixed amounts; this database holds one of the three functions it rewrites.
    await db.exec(readFileSync("drizzle/migrations/0116_product_price_by_work.sql", "utf8").replace("if v_seen <> 3", "if v_seen < 1"));
    // Domain names bought through Quarter, and the payment step as it stands with them.
    await db.exec(readFileSync("drizzle/migrations/0137_quarter_domain_orders.sql", "utf8"));
    // Current credit purchase limits (and the $20 minimum preceding them).
    await db.exec(`DO $$ DECLARE definition text; BEGIN
      SELECT pg_get_functiondef('public.quarter_open_invoice(uuid,text,numeric)'::regprocedure) INTO definition;
      EXECUTE replace(definition, 'p_amount < 5 or p_amount > 500 then', 'p_amount < 20 or p_amount > 500 then');
    END $$;`);
    await db.exec(readFileSync("drizzle/migrations/0138_quarter_credit_purchase_limit_5000.sql", "utf8"));
  }, 60000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("delete from quarter_domain_orders; delete from rails_credit_topups; delete from quarter_invoices; delete from quarter_applications; delete from quarter_products; delete from rails_partner_credits; delete from rails_partners; delete from turn_economics;");
    await db.query("insert into rails_partners(id) values($1)", [partner]);
  });
  type Opened = { status: string; invoice_id?: string };
  const open = async (kind: string, amount: number | null = null) => (await db.query<{ v: Opened }>("select quarter_open_invoice($1,$2,$3) as v", [partner, kind, amount])).rows[0]?.v as Opened;
  const product = async (state = "ready", price: string | null = "199.99") => {
    await db.query("insert into quarter_products(partner_id,project_id,brief,state,url,price_usd) values($1,$2,'a product',$3,'https://product.example',$4)", [partner, project, state, price]);
  };
  /** A bank transfer for an invoice, then the bank's confirmation of `naira` arriving. */
  const transfer = async (invoice: string, naira = 300000, session = "s1") => {
    const amount = (await db.query<{ amount_usd: string }>("select amount_usd from quarter_invoices where id=$1", [invoice])).rows[0]?.amount_usd;
    const id = (await db.query<{ id: string }>("insert into rails_credit_topups(partner_id,amount_usd,amount_ngn,invoice_id) values($1,$2,300000,$3) returning id", [partner, amount, invoice])).rows[0]?.id;
    return (await db.query<{ status: string; review_reason: string | null }>("select status, review_reason from confirm_rails_credit_topup($1,$2,$3,now())", [id, session, naira])).rows[0];
  };
  const invoice = async (id: string) => (await db.query<{ status: string; amount_usd: string; kind: string; went_live: boolean }>("select status, amount_usd, kind, went_live from quarter_invoices where id=$1", [id])).rows[0];
  const credit = async () => (await db.query<{ n: string }>("select coalesce(sum(amount_usd),0)::text as n from rails_partner_credits")).rows[0]?.n;

  it("invoices a bought domain name at the price read from the seller, and paying it marks the order paid and unlocks nothing else", async () => {
    const order = (await db.query<{ id: string }>("insert into quarter_domain_orders(partner_id,hostname,way) values($1,'acme.com','buy') returning id", [partner])).rows[0]?.id;
    const ask = async (price: number) => (await db.query<{ v: Opened }>("select quarter_open_name_invoice($1,$2,$3,$4) as v", [partner, order, price, 1199])).rows[0]?.v as Opened;
    const state = async () => (await db.query<{ state: string; price_usd: string }>("select state, price_usd::text from quarter_domain_orders where id=$1", [order])).rows[0];
    const first = await ask(14.99);
    expect(first.status).toBe("open");
    expect(await invoice(first.invoice_id!)).toMatchObject({ kind: "name", amount_usd: "14.99", status: "open" });
    expect(await state()).toEqual({ state: "invoiced", price_usd: "14.99" });
    // Asking again, even at another price, returns the invoice already open.
    expect((await ask(19.99)).invoice_id).toBe(first.invoice_id);
    expect((await invoice(first.invoice_id!))?.amount_usd).toBe("14.99");
    expect((await transfer(first.invoice_id!))?.status).toBe("paid");
    expect((await state())?.state).toBe("paid");
    expect(await invoice(first.invoice_id!)).toMatchObject({ status: "paid", went_live: false });
    // Paying for a name is not paying for the right to use an own domain name, and adds no credit.
    expect((await db.query<{ launch_paid_at: string | null }>("select launch_paid_at from rails_partners where id=$1", [partner])).rows[0]?.launch_paid_at).toBeNull();
    expect(await credit()).toBe("0");
    // A second transfer is held for Quarter, and the order is not paid twice or reopened.
    expect(await transfer(first.invoice_id!, 300000, "s2")).toMatchObject({ status: "review", review_reason: "invoice_already_paid" });
    expect((await ask(14.99)).status).toBe("already");
    expect((await state())?.state).toBe("paid");
  });
  it("opens a domain name's invoice only for a live business, only for a name it is buying, and only at a real price", async () => {
    const own = (await db.query<{ id: string }>("insert into quarter_domain_orders(partner_id,hostname,way) values($1,'mine.ng','own') returning id", [partner])).rows[0]?.id;
    const buy = (await db.query<{ id: string }>("insert into quarter_domain_orders(partner_id,hostname,way) values($1,'acme.com','buy') returning id", [partner])).rows[0]?.id;
    const ask = async (order: string | undefined, price: number | null) => (await db.query<{ v: Opened }>("select quarter_open_name_invoice($1,$2,$3,1199) as v", [partner, order, price])).rows[0]?.v as Opened;
    expect((await ask(own, 14.99)).status).toBe("not_found");
    expect((await ask(buy, 0)).status).toBe("invalid_amount");
    expect((await ask(buy, 14.999)).status).toBe("invalid_amount");
    expect((await ask(buy, 900)).status).toBe("invalid_amount");
    await db.query("update rails_partners set status='testing' where id=$1", [partner]);
    expect((await ask(buy, 14.99)).status).toBe("not_live");
    expect((await db.query<{ n: number }>("select count(*)::int as n from quarter_invoices")).rows[0]?.n).toBe(0);
  });
  it("no longer has a way to pay anything out of a business's credit", async () => {
    const left = (await db.query<{ n: number }>("select count(*)::int as n from pg_proc where proname in ('settle_quarter_launch','settle_quarter_invoice')")).rows[0]?.n;
    expect(left).toBe(0);
  });
  it("invoices an own domain name at $199.99, once, and unlocks it only when the transfer arrives", async () => {
    const first = await open("domain"), again = await open("domain");
    expect(first.status).toBe("open");
    expect(again.invoice_id).toBe(first.invoice_id);
    expect(await invoice(first.invoice_id as string)).toMatchObject({ amount_usd: "199.99", kind: "domain", status: "open" });
    expect((await db.query<{ paid: boolean }>("select launch_paid_at is not null as paid from rails_partners")).rows[0]?.paid).toBe(false);
    expect(await transfer(first.invoice_id as string)).toMatchObject({ status: "paid" });
    expect(await invoice(first.invoice_id as string)).toMatchObject({ status: "paid" });
    expect((await db.query<{ paid: boolean }>("select launch_paid_at is not null as paid from rails_partners")).rows[0]?.paid).toBe(true);
    // Nothing touched the credit balance, and there is nothing more to invoice.
    expect(await credit()).toBe("0");
    expect((await open("domain")).status).toBe("already");
  });
  it("holds a second transfer for a paid invoice, and never applies it twice", async () => {
    const inv = (await open("credit", 50)).invoice_id as string;
    expect(await transfer(inv, 300000, "s1")).toMatchObject({ status: "paid" });
    expect(await transfer(inv, 300000, "s2")).toMatchObject({ status: "review", review_reason: "invoice_already_paid" });
    expect(await credit()).toBe("50");
  });
  it("adds credits only for a credit invoice, in whole dollars from $20 to $5,000", async () => {
    for (const bad of [19, 5001, 20.5]) expect((await open("credit", bad)).status).toBe("invalid_amount");
    const inv = (await open("credit", 100)).invoice_id as string;
    expect(await credit()).toBe("0");
    expect(await transfer(inv)).toMatchObject({ status: "paid" });
    expect(await credit()).toBe("100");
    expect(await invoice(inv)).toMatchObject({ status: "paid", kind: "credit" });
  });
  it("invoices $5,000 and credits it only once after the exact bank transfer", async () => {
    const inv = (await open("credit", 5000)).invoice_id as string;
    expect(await invoice(inv)).toMatchObject({ amount_usd: "5000", status: "open" });
    expect((await open("credit", 5000)).invoice_id).toBe(inv);
    expect(await credit()).toBe("0");
    expect(await transfer(inv)).toMatchObject({ status: "paid" });
    expect(await credit()).toBe("5000");
    expect(await transfer(inv, 300000, "s2")).toMatchObject({ status: "review", review_reason: "invoice_already_paid" });
    expect(await credit()).toBe("5000");
  });
  it("leaves an invoice open when the wrong amount arrives", async () => {
    const inv = (await open("credit", 20)).invoice_id as string;
    expect(await transfer(inv, 1000)).toMatchObject({ status: "review", review_reason: "amount_mismatch" });
    expect(await invoice(inv)).toMatchObject({ status: "open" });
    expect(await credit()).toBe("0");
  });
  it("invoices a ready product at its own price, and refuses one that is unfinished, unpriced or still in test mode", async () => {
    for (const [state, price] of [["building", "199.99"], ["failed", "199.99"], ["ready", null], ["ready", "39.99"], ["ready", "250.00"], ["ready", "3009.99"], ["ready", "189.99"]] as const) {
      await db.exec("delete from quarter_products");
      await product(state, price);
      expect((await open("launch")).status).toBe("not_ready");
    }
    await db.exec("delete from quarter_products");
    await product("ready", "249.99");
    // A product comes with its domain name, so there is no separate domain invoice.
    expect((await open("domain")).status).toBe("built");
    await db.exec("update rails_partners set status='testing'");
    expect((await open("launch")).status).toBe("apply_first");
    await db.exec("update rails_partners set status='active'");
    const inv = (await open("launch")).invoice_id as string;
    expect(await invoice(inv)).toMatchObject({ amount_usd: "249.99", kind: "launch" });
    expect(await transfer(inv)).toMatchObject({ status: "paid" });
    expect((await db.query<{ paid: boolean }>("select paid_at is not null as paid from quarter_products")).rows[0]?.paid).toBe(true);
    expect((await open("launch")).status).toBe("already");
  });
  it("takes an approved business live, at its agreed share, the moment its launch invoice is paid", async () => {
    await product();
    await db.exec("update rails_partners set status='testing'");
    await db.query("insert into quarter_applications(partner_id,status,share) values($1,'approved',75)", [partner]);
    const inv = (await db.query<{ id: string }>("insert into quarter_invoices(partner_id,number,ref,description,amount_usd) values($1,'QTR-2026-01001','product:x','Product launch',199.99) returning id", [partner])).rows[0]?.id as string;
    expect((await db.query<{ status: string }>("select status from rails_partners")).rows[0]?.status).toBe("testing");
    expect(await transfer(inv)).toMatchObject({ status: "paid" });
    expect((await db.query<{ status: string; revenue_share_pct: string }>("select status, revenue_share_pct from rails_partners")).rows[0]).toMatchObject({ status: "active", revenue_share_pct: "75" });
    expect(await invoice(inv)).toMatchObject({ status: "paid", went_live: true });
  });
  it("switches the customer helper on for a new business", async () => {
    expect((await db.query<{ on: boolean }>("select assistant_enabled as on from rails_partners")).rows[0]?.on).toBe(true);
  });
  it("totals every billed run and refuses missing economics", async () => {
    const work = async () => (await db.query<{ n: string | null }>("select quarter_product_work($1) as n", [project])).rows[0]?.n;
    expect(await work()).toBeNull();
    await db.query("insert into turn_economics values($1,40,2),($1,30,3)", [project]);
    expect(await work()).toBe("65");
  });
});
