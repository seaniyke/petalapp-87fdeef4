import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { toUnits } from "../rails/economics";
import { DEFAULT_LEVELS, DEFAULT_WALLET_TIER, evidenceOf, levelGate, publicLevel, publicWalletTier, rulesFor, walletTierOf } from "../rails/levels";
import { walletGate, walletTerms } from "../rails/wallet";
import { resetLevelCache, walletRefusal } from "../rails/levels.server";

const passed = { document: "passed", liveness: "passed", face_match: "passed", sanctions: "passed" };
const idCheck = { status: "verified", reason: null, result: { checks: passed } };
const ng = { account_type: "individual", country: "NG", safehaven_account_number: null };
const banked = { ...ng, safehaven_account_number: "0123456789" };
const tier = { max_balance_ngn: "500000", daily_wallet_transfer_ngn: "200000", daily_own_bank_ngn: "500000", daily_crypto_send_usd: "500" };

describe("owner's rules, 1 Jan 2027: the starter level and the verified wallet", () => {
  it("a starter (name, email and phone) adds money and pays bills only", () => {
    expect(DEFAULT_LEVELS[0].products).toEqual(["bill_payments"]);
    for (const p of ["usd_card", "own_bank_withdrawal", "wallet_transfer", "bank_transfer", "ngn_card", "crypto", "bank_account", "usd_account"] as const) {
      expect(walletGate(0, DEFAULT_LEVELS, p)).not.toBeNull();
    }
  });

  it("an ID check without a bank account is a verified wallet; with a bank account it is level 2", () => {
    expect(walletTierOf(ng, evidenceOf([idCheck]))).toBe("verified_wallet");
    expect(walletTierOf(ng, evidenceOf([]))).toBeNull();
    expect(walletTierOf(ng, evidenceOf([{ ...idCheck, result: { checks: { ...passed, sanctions: "failed" } } }]))).toBeNull();
    expect(walletTierOf(ng, evidenceOf([{ ...idCheck, status: "in_review" }]))).toBeNull();
    expect(walletTierOf(banked, evidenceOf([idCheck]))).toBeNull();
    expect(walletTierOf({ ...ng, account_type: "business" }, evidenceOf([idCheck]))).toBeNull();
  });

  it("a verified wallet pays bills, sends to other customers, withdraws to its own bank and holds a dollar card", () => {
    const rules = rulesFor(DEFAULT_LEVELS, tier);
    for (const p of ["bill_payments", "wallet_transfer", "own_bank_withdrawal", "usd_card"] as const) expect(walletGate(0, rules, p)).toBeNull();
  });

  it("a verified wallet never gets an account number, a transfer to another person's bank or a card that spends from an account", () => {
    const rules = rulesFor(DEFAULT_LEVELS, tier);
    for (const p of ["bank_account", "bank_transfer", "ngn_card", "usd_account"] as const) expect(walletGate(0, rules, p)).not.toBeNull();
    // The other levels are untouched by a verified wallet's rule.
    expect(rules[1]).toEqual(DEFAULT_LEVELS[1]);
    expect(rules[2]).toEqual(DEFAULT_LEVELS[2]);
  });

  it("holds and sends what the owner's limits say: ₦500,000 held, ₦200,000 a day to other customers", () => {
    const rules = rulesFor(DEFAULT_LEVELS, tier);
    expect(walletTerms(0, rules).cap).toBe(toUnits("500000"));
    expect(levelGate(0, rules, "wallet_transfer", toUnits("200000"))).toBeNull();
    expect(levelGate(0, rules, "wallet_transfer", toUnits("50000"), toUnits("150000.01"))).toMatchObject({ code: "daily_limit_exceeded" });
    // The owner leaves a box empty: no limit.
    expect(levelGate(0, rulesFor(DEFAULT_LEVELS, { ...tier, daily_wallet_transfer_ngn: null }), "wallet_transfer", toUnits("9000000"))).toBeNull();
  });

  it("is shown to a business by its own name, with the bank account as the step still open", () => {
    const shown = publicLevel(ng, evidenceOf([idCheck]), DEFAULT_LEVELS, tier)!;
    expect(shown).toMatchObject({ level: 0, tier: "verified_wallet", name: "Verified wallet", next: { level: 2, requires: ["bvn_or_nin"], via: "bank_identity" } });
    expect(shown.limits).toMatchObject({ max_balance: "500000.00", daily_transfer: "200000.00", daily_own_bank_withdrawal: "500000.00" });
    expect(publicLevel(ng, evidenceOf([]), DEFAULT_LEVELS, tier)).toMatchObject({ level: 0, name: "Guest", unlocks: ["bill_payments"] });
    expect(publicLevel(ng, evidenceOf([]), DEFAULT_LEVELS, tier)).not.toHaveProperty("tier");
    expect(publicWalletTier(DEFAULT_WALLET_TIER)).toMatchObject({ tier: "verified_wallet", requires: ["id_document_and_selfie"], limits: { max_balance: "500000.00" } });
  });
});

describe("a wallet's own rule decides, whatever the business's level switch says", () => {
  const rows = (tables: Record<string, any[]>) => ({ from(table: string) {
    const q: any = { select: () => q, eq: () => q, update: () => q, maybeSingle: async () => ({ data: (tables[table] ?? [])[0] ?? null, error: null }), then: (yes: any) => Promise.resolve({ data: tables[table] ?? [], error: null }).then(yes) };
    return q;
  } });
  const d = { json: (data: unknown, status = 200) => Response.json(data, { status }), err: (status: number, code: string) => Response.json({ error: code }, { status }) };
  const levels = [0, 1, 2, 3].map((level) => ({ level, rule: DEFAULT_LEVELS[level as 0] }));
  const person = { id: "c1", ...ng, kyc_level: 0 };
  it("a starter is refused a dollar card; a verified wallet is not; a bank customer is not asked here", async () => {
    resetLevelCache();
    const starter = await walletRefusal(rows({ rails_level_rules: levels, rails_verifications: [] }), { ...person }, "usd_card", d);
    expect(starter?.status).toBe(403);
    expect((await starter!.json()).error).toBe("level_required");
    resetLevelCache();
    const verified = rows({ rails_level_rules: levels, rails_verifications: [idCheck], rails_tier_rules: [{ rule: tier }] });
    expect(await walletRefusal(verified, { ...person }, "usd_card", d)).toBeNull();
    expect((await walletRefusal(verified, { ...person }, "ngn_card", d))?.status).toBe(403);
    expect(await walletRefusal(verified, { ...person, ...banked }, "usd_card", d)).toBeNull();
  });
  it("refuses instead of guessing when the verified wallet's figures cannot be read", async () => {
    resetLevelCache();
    const res = await walletRefusal(rows({ rails_level_rules: levels, rails_verifications: [idCheck] }), { ...person }, "usd_card", d);
    expect(res?.status).toBe(503);
  });
});

describe("what a wallet may hold, decided by the database (real PostgreSQL)", () => {
  let sql: PGlite;
  const P = "00000000-0000-0000-0000-000000000001";
  const id = (n: number) => `00000000-0000-0000-0000-0000000001${String(n).padStart(2, "0")}`;
  const cap = async (n: number) => { const v = (await sql.query<any>("SELECT rails_wallet_cap($1) AS n", [id(n)])).rows[0].n; return v === null ? null : Number(v); };
  const check = (n: number, status: string, checks: Record<string, string>, reason: string | null = null) =>
    sql.query("INSERT INTO rails_verifications(customer_id,status,reason,result) VALUES($1,$2,$3,$4)", [id(n), status, reason, JSON.stringify({ checks })]);
  beforeAll(async () => {
    sql = new PGlite();
    await sql.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE rails_customers(id uuid PRIMARY KEY,partner_id uuid,pooled boolean DEFAULT false,safehaven_account_number text,kyc_level integer DEFAULT 0);
      CREATE TABLE rails_level_rules(level integer PRIMARY KEY,rule jsonb,updated_at timestamptz);
      CREATE TABLE rails_tier_rules(tier text PRIMARY KEY,rule jsonb);
      CREATE TABLE rails_verifications(customer_id uuid,status text,reason text,result jsonb);`);
    // The starter row says 300,000 on purpose: nothing without a proof may hold more than 100,000 whatever a row says.
    await sql.query("INSERT INTO rails_level_rules(level,rule) VALUES(0,$1),(1,$2)", [JSON.stringify({ ...DEFAULT_LEVELS[0], products: ["bill_payments", "usd_card"], max_balance_ngn: "300000" }), JSON.stringify(DEFAULT_LEVELS[1])]);
    await sql.exec(readFileSync("drizzle/migrations/0151_rails_verified_wallet_and_starter_rules.sql", "utf8"));
    for (let n = 1; n <= 6; n += 1) await sql.query("INSERT INTO rails_customers(id,partner_id) VALUES($1,$2)", [id(n), P]);
    await sql.query("UPDATE rails_customers SET safehaven_account_number='0123456789', kyc_level=1 WHERE id=$1", [id(6)]);
    await check(2, "verified", passed);
    await check(3, "verified", { ...passed, face_match: "failed" });
    await check(4, "in_review", passed);
    await check(5, "verified", { ...passed, sanctions: "review" }, "owner_approved");
    await sql.query("INSERT INTO rails_customers(id,partner_id) VALUES($1,$2)", [id(7), P]);
    await check(7, "verified", { ...passed, sanctions: "review" }); // left for review, nobody approved it
    await sql.exec(readFileSync("drizzle/migrations/0152_rails_wallet_cap_everywhere.sql", "utf8").split("-- A paid deposit")[0]!);
  }, 60000);
  afterAll(async () => { await sql?.close(); });

  it("the migration leaves the starter level with bills only", async () => {
    expect((await sql.query<any>("SELECT rule->'products' AS p FROM rails_level_rules WHERE level=0")).rows[0].p).toEqual(["bill_payments"]);
  });
  it("a starter never holds more than ₦100,000, whatever its row says", async () => {
    expect(await cap(1)).toBe(100000);
  });
  it("a failed part, or a check still in review, is not a proof", async () => {
    expect(await cap(3)).toBe(100000);
    expect(await cap(4)).toBe(100000);
  });
  it("a part left for review that nobody approved is not a proof, even with the verified wallet's figures set", async () => {
    await sql.query("INSERT INTO rails_tier_rules VALUES('verified_wallet',$1) ON CONFLICT(tier) DO UPDATE SET rule=EXCLUDED.rule", [JSON.stringify(tier)]);
    expect(await cap(7)).toBe(100000);
  });
  it("a passed ID check, or one the owner approved, holds the verified wallet's figure", async () => {
    await sql.query("INSERT INTO rails_tier_rules VALUES('verified_wallet',$1) ON CONFLICT(tier) DO UPDATE SET rule=EXCLUDED.rule", [JSON.stringify(tier)]);
    expect(await cap(2)).toBe(500000);
    expect(await cap(5)).toBe(500000);
    await sql.query("UPDATE rails_tier_rules SET rule=$1", [JSON.stringify({ ...tier, max_balance_ngn: null })]);
    expect(await cap(2)).toBeNull(); // the owner left the box empty: no limit
    expect(await cap(1)).toBe(100000);
  });
  it("figures that cannot be read are never read as no limit", async () => {
    await sql.exec("DELETE FROM rails_tier_rules");
    expect(await cap(2)).toBe(100000);
  });
  it("a customer with a bank account follows their level", async () => {
    expect(await cap(6)).toBe(Number(DEFAULT_LEVELS[1].max_balance_ngn));
  });
});
