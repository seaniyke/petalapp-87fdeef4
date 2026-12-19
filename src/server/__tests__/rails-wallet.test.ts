import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { DEFAULT_LEVELS } from "../rails/levels";
import { definiteRefusal, fundingOf, recipientQuery, transferRoute, walletGate } from "../rails/wallet";

describe("owner's wallet rules", () => {
  it("an unverified customer can buy bills and a dollar card, never send", () => {
    expect(walletGate(0, DEFAULT_LEVELS, "bill_payments")).toBeNull();
    expect(walletGate(0, DEFAULT_LEVELS, "usd_card")).toBeNull();
    expect(walletGate(0, DEFAULT_LEVELS, "wallet_transfer")?.required_level).toBe(1);
    for (const p of ["bank_transfer", "ngn_card", "crypto", "usd_account"] as const) expect(walletGate(0, DEFAULT_LEVELS, p)).not.toBeNull();
  });
  it("funding never aliases an individual's wallet to the company's pooled customer", () => {
    expect(fundingOf({ safehaven_account_number: null })).toBe("wallet");
    expect(fundingOf({ pooled: true })).toBe("pooled");
    expect(transferRoute("pooled", "wallet")).toBeNull();
  });
  it("resolves PayTags, emails and phone numbers without accepting filter syntax", () => {
    expect(recipientQuery("@ada_1")).toEqual({ by: "username", value: "ada_1" });
    expect(recipientQuery("+2348012345678")).toEqual({ by: "phone", value: "8012345678" });
    expect(recipientQuery("Ada@example.com")).toEqual({ by: "email", value: "ada@example.com" });
    expect(recipientQuery("x,partner_id.eq.other")).toBeNull();
  });
  it("timeouts and rate limits never release a money hold", () => {
    for (const status of [408, 429, 500, 502]) expect(definiteRefusal({ status, ok: false })).toBe(false);
    expect(definiteRefusal({ status: 201, ok: true, data: { statusCode: 400 } })).toBe(true);
  });
});

let sql: PGlite;
const partner = "00000000-0000-0000-0000-000000000001", from = "00000000-0000-0000-0000-000000000002", to = "00000000-0000-0000-0000-000000000003";
beforeAll(async () => {
  sql = new PGlite();
  await sql.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE rails_partners(id uuid PRIMARY KEY);
    CREATE TABLE rails_customers(id uuid PRIMARY KEY,partner_id uuid,pooled boolean DEFAULT false,safehaven_account_number text,kyc_level integer DEFAULT 0);
    CREATE TABLE rails_level_rules(level integer PRIMARY KEY,rule jsonb);
    CREATE TABLE rails_transfer_holds(partner_id uuid,idempotency_key text,customer_id uuid,amount numeric,created_at timestamptz DEFAULT now(),released_at timestamptz,UNIQUE(partner_id,idempotency_key));
    CREATE TABLE rails_transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),partner_id uuid,customer_id uuid,kind text,provider text,provider_ref text,idempotency_key text,currency text,amount numeric,fee numeric DEFAULT 0,partner_share numeric DEFAULT 0,platform_share numeric DEFAULT 0,status text DEFAULT 'pending',details jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now(),UNIQUE(partner_id,idempotency_key));`);
  await sql.exec(readFileSync("drizzle/migrations/0014_rails_collections.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0056_rails_customer_wallet.sql", "utf8").replace(/ALTER TABLE public.rails_partners ADD COLUMN IF NOT EXISTS blocked_products[^;]*;/, ""));
  await sql.exec(readFileSync("drizzle/migrations/0057_rails_wallet_reservations.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0058_rails_wallet_account_openings.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0059_rails_wallet_daily_limit.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0060_rails_wallet_transfer_receipts.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0061_rails_bank_opening_recovery.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0062_rails_wallet_expired_capacity.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0063_rails_bank_transfer_reservations.sql", "utf8"));
  await sql.exec(readFileSync("drizzle/migrations/0064_rails_transfer_event_projection.sql", "utf8"));
  await sql.query("INSERT INTO rails_partners VALUES($1)", [partner]);
  await sql.query("INSERT INTO rails_customers(id,partner_id) VALUES($1,$3),($2,$3)", [from, to, partner]);
  await sql.query("INSERT INTO rails_level_rules VALUES(0,$1)", [JSON.stringify(DEFAULT_LEVELS[0])]);
}, 60000);
afterAll(async () => { await sql?.close(); });
beforeEach(async () => { if (sql) await sql.exec("DELETE FROM rails_wallet_events; DELETE FROM rails_collection_receipts; DELETE FROM rails_collections; DELETE FROM rails_transactions; DELETE FROM rails_transfer_holds;"); });
const balance = async (id = from) => Number((await sql.query<any>("SELECT rails_wallet_balance($1) AS n", [id])).rows[0].n);
const reserve = async (key: string, amount = 1000, fee = 0, route = "ledger") => (await sql.query<any>("SELECT rails_reserve_wallet_transfer($1,$2,$3,$4,$5,$6,$7,$4,'PayTag',100000) AS v", [partner, from, to, key, amount, fee, route])).rows[0].v;
const close = async (id: string, status = "successful") => (await sql.query<any>("SELECT rails_close_wallet_transfer($1,$2,$3,NULL,true) AS v", [partner, id, status])).rows[0].v;
const load = async (amount = 50000, id = from) => {
  const v = (await sql.query<any>("INSERT INTO rails_collections(partner_id,customer_id,amount,fee,wallet,validity_minutes,external_reference,idempotency_key,request_hash,settlement_account) VALUES($1,$2,$3,100,true,30,gen_random_uuid()::text,gen_random_uuid()::text,'load','1234567890') RETURNING id", [partner, id, amount])).rows[0].id;
  await sql.query("SELECT confirm_rails_collection($1,$2,$3,now())", [v, `paid:${v}`, amount]);
  return v;
};
describe("wallet money (real PostgreSQL)", () => {
  it("a ₦50,000 verified deposit credits ₦49,900 once and charges ₦100", async () => {
    const id = await load();
    await sql.query("SELECT confirm_rails_collection($1,$2,50000,now())", [id, `paid:${id}`]);
    expect(await balance()).toBe(49900);
    expect((await sql.query<any>("SELECT fee,platform_share FROM rails_transactions")).rows).toEqual([{ fee: "100.00", platform_share: "100.00" }]);
  });
  it("concurrent deposit reservations cannot exceed ₦100,000", async () => {
    await load(70000);
    const insert = () => sql.query("INSERT INTO rails_collections(partner_id,customer_id,amount,fee,wallet,validity_minutes,external_reference,idempotency_key,request_hash,settlement_account) VALUES($1,$2,25000,100,true,30,gen_random_uuid()::text,gen_random_uuid()::text,'load','1234567890')", [partner, from]);
    const outcomes = await Promise.allSettled([insert(), insert()]);
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((r) => r.status === "rejected")).toHaveLength(1);
  });
  it("concurrent spending cannot spend more than the wallet owns", async () => {
    await load(1100);
    const outcomes = await Promise.all([reserve("spend-0001", 800), reserve("spend-0002", 800)]);
    expect(outcomes.map((r) => r.result).sort()).toEqual(["insufficient", "reserved"]);
    expect(await balance()).toBe(200);
  });
  it("a transfer credits only after settlement and the business keeps its whole fee", async () => {
    await load();
    const r = await reserve("paytag-0001", 1000, 50);
    expect(await balance(to)).toBe(0);
    await close(r.transaction.id);
    await close(r.transaction.id);
    expect(await balance(from)).toBe(48850);
    expect(await balance(to)).toBe(1000);
    expect((await sql.query<any>("SELECT partner_share,platform_share FROM rails_transactions WHERE kind='wallet_transfer'")).rows[0]).toEqual({ partner_share: "50", platform_share: "0" });
    expect((await sql.query("SELECT * FROM rails_wallet_events")).rows).toHaveLength(2);
  });
  it("the same request reserves once; a changed amount cannot reuse the key", async () => {
    await load();
    const r = await reserve("repeat-0001");
    expect((await reserve("repeat-0001")).result).toBe("replayed");
    const changed = await sql.query<any>("SELECT rails_reserve_wallet_transfer($1,$2,$3,'repeat-0001',2000,0,'ledger','different','PayTag',100000) AS v", [partner, from, to]);
    expect(changed.rows[0].v.result).toBe("conflict");
    expect(await balance()).toBe(48900);
    await close(r.transaction.id, "failed");
    expect(await balance()).toBe(49900);
    expect(await balance(to)).toBe(0);
  });
  it("receiver reservations prevent a second transfer over the limit", async () => {
    await load(100000, to);
    await load();
    expect((await reserve("too-large", 200)).result).toBe("recipient_limit");
    expect(await balance(from)).toBe(49900);
  });
  it("a failed late callback cannot undo a completed transfer", async () => {
    await load();
    const r = await reserve("late-result");
    await close(r.transaction.id);
    expect((await close(r.transaction.id, "failed")).result).toBe("replayed");
    expect(await balance(to)).toBe(1000);
  });
  it("completed in-app transfers still count against the day's sending limit", async () => {
    await load();
    const r = await reserve("daily-transfer", 30000);
    await close(r.transaction.id);
    const result = await sql.query<any>("SELECT rails_reserve_daily_transfer($1,$2,'next-transfer',20000,40000,date_trunc('day',now())) AS v", [partner, from]);
    expect(result.rows[0].v.ok).toBe(false);
  });
  it("a rejected transfer releases only its unused daily hold, never a reserved payment", async () => {
    await sql.query("INSERT INTO rails_transfer_holds(partner_id,customer_id,idempotency_key,amount) VALUES($1,$2,'not-sent',1000)", [partner, from]);
    await sql.query("SELECT rails_release_unused_transfer_hold($1,$2,'not-sent')", [partner, from]);
    expect((await sql.query<any>("SELECT released_at FROM rails_transfer_holds")).rows[0].released_at).not.toBeNull();
    await load();
    await reserve("reserved-payment");
    await sql.query("INSERT INTO rails_transfer_holds(partner_id,customer_id,idempotency_key,amount) VALUES($1,$2,'reserved-payment',1000)", [partner, from]);
    await sql.query("SELECT rails_release_unused_transfer_hold($1,$2,'reserved-payment')", [partner, from]);
    expect((await sql.query<any>("SELECT released_at FROM rails_transfer_holds WHERE idempotency_key='reserved-payment'")).rows[0].released_at).toBeNull();
  });
  it("released expiry allows another load; a late payment over the cap is held for review", async () => {
    const expired = (await sql.query<any>("INSERT INTO rails_collections(partner_id,customer_id,amount,fee,wallet,validity_minutes,external_reference,idempotency_key,request_hash,settlement_account,capacity_released_at) VALUES($1,$2,100000,100,true,30,'expired','expired','load','1234567890',now()) RETURNING id", [partner, from])).rows[0].id;
    await load(100000);
    const receipt = (await sql.query<any>("SELECT * FROM confirm_rails_collection($1,'late-payment',100000,now())", [expired])).rows[0];
    expect(receipt.status).toBe("review");
    expect(receipt.reason).toBe("wallet_limit_exceeded");
    expect(await balance()).toBe(99900);
  });
  it("a bank outcome is queued once and concurrent fee claims have only one owner", async () => {
    const id = (await sql.query<any>("INSERT INTO rails_transactions(partner_id,customer_id,kind,amount,fee,idempotency_key,details) VALUES($1,$2,'bank_transfer',1000,15,'bank-key','{\"bank_reservation\":true,\"fee_collection\":\"unconfirmed\"}') RETURNING id", [partner, from])).rows[0].id;
    await sql.query("UPDATE rails_transactions SET status='successful' WHERE id=$1 AND status='pending'", [id]);
    const claims = await Promise.all([sql.query<any>("SELECT rails_claim_bank_fee($1,$2) AS v", [partner, id]), sql.query<any>("SELECT rails_claim_bank_fee($1,$2) AS v", [partner, id])]);
    expect(claims.filter((x) => x.rows[0].v)).toHaveLength(1);
    expect((await sql.query<any>("SELECT payload FROM rails_wallet_events WHERE transaction_id=$1", [id])).rows).toHaveLength(1);
    expect((await sql.query<any>("SELECT details FROM rails_transactions WHERE id=$1", [id])).rows[0].details.fee_collection).toBe("pending");
    expect((await sql.query<any>("SELECT rails_claim_bank_fee(gen_random_uuid(),$1) AS v", [id])).rows[0].v).toBeNull();
  });
  it("the same bank payment key cannot reserve two movements", async () => {
    const insert = "INSERT INTO rails_transactions(partner_id,customer_id,kind,amount,idempotency_key,details) VALUES($1,$2,'bank_transfer',1000,'same-bank-key','{\"bank_reservation\":true}')";
    await sql.query(insert, [partner, from]);
    await expect(sql.query(insert, [partner, from])).rejects.toThrow(/duplicate key/);
    expect((await sql.query<any>("SELECT count(*)::integer AS n FROM rails_transactions WHERE idempotency_key='same-bank-key'")).rows[0].n).toBe(1);
  });
});