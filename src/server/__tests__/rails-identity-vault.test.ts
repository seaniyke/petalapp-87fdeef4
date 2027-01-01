import { beforeEach, describe, expect, it } from "vitest";
import { LEVEL_FIELDS, WALLET_FIELDS, limitText, limitValue, limitsFrom } from "@/lib/quarter-limits";
import { bankDetails, documentFacts, publicRecord, searchNumber } from "../rails/identity-vault";
import { keepDocument, keepIdentity, listRecords, numberMac, openRecord, sealText, unsealText } from "../rails/identity-vault.server";
import { DEFAULT_LEVELS, LevelLimitsZ, WalletTierZ, walletTierFromRow } from "../rails/levels";
import { saveLevelLimits, saveWalletLimits } from "../rails/owner-actions.server";
import { resetLevelCache } from "../rails/levels.server";

type Row = Record<string, any>;
/** A small stand-in for the database: tables of rows, with the filters these functions use. */
function db(seed: Record<string, Row[]> = {}, broken: string[] = []) {
  const tables: Record<string, Row[]> = { rails_identity_vault: [], rails_identity_access_log: [], quarter_owner_actions: [], rails_partners: [], rails_customers: [], rails_level_rules: [], rails_tier_rules: [], ...seed };
  const from = (table: string) => {
    const eq: Row = {}, not: Row = {}, within: Row = {};
    let inserted: Row | null = null, patch: Row | null = null, upserted: { row: Row; key: string } | null = null, counted = false;
    const hit = (r: Row) => Object.entries(eq).every(([k, v]) => r[k] === v) && Object.entries(not).every(([k, v]) => r[k] !== v) && Object.entries(within).every(([k, v]) => (v as unknown[]).includes(r[k]));
    const run = (one: boolean) => {
      const rows = (tables[table] ??= []);
      if (broken.includes(table)) return { data: null, error: { message: "down" }, count: null };
      if (inserted) { const row = { id: `${table}-${rows.length + 1}`, created_at: "2027-01-01T20:00:00Z", ...inserted }; rows.push(row); return { data: row, error: null }; }
      if (upserted) { const at = rows.findIndex((r) => r[upserted!.key] === upserted!.row[upserted!.key]); if (at >= 0) rows[at] = { ...rows[at], ...upserted.row }; else rows.push(upserted.row); return { data: null, error: null }; }
      const found = rows.filter(hit);
      if (patch) for (const r of found) Object.assign(r, patch);
      return one ? { data: found[0] ?? null, error: null } : { data: found, error: null, count: counted ? found.length : null };
    };
    const q: any = {
      select: (_c?: string, o?: { count?: string }) => { if (o?.count) counted = true; return q; },
      eq: (k: string, v: unknown) => { eq[k] = v; return q; }, neq: (k: string, v: unknown) => { not[k] = v; return q; }, is: (k: string) => { eq[k] = undefined; return q; },
      in: (k: string, v: unknown[]) => { within[k] = v; return q; }, order: () => q, range: () => q,
      insert: (v: Row) => { inserted = v; return q; }, update: (v: Row) => { patch = v; return q; }, upsert: (row: Row, o: { onConflict: string }) => { upserted = { row, key: o.onConflict }; return q; },
      maybeSingle: async () => run(true), then: (yes: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run(false)).then(yes, no),
    };
    return q;
  };
  return { from, tables };
}
const OWNER = "3f2c1a10-1111-4222-8333-444455556666", P = "partner-a";

beforeEach(() => { process.env["QUARTER_IDENTITY_VAULT_SECRET"] = "s".repeat(64); resetLevelCache(); });

describe("sealing a number", () => {
  it("reads back only with Quarter's key, and differs every time it is sealed", async () => {
    const a = await sealText("22200011122"), b = await sealText("22200011122");
    expect(a).not.toBe(b); expect(a).not.toContain("22200011122");
    expect(await unsealText(a)).toBe("22200011122");
    process.env["QUARTER_IDENTITY_VAULT_SECRET"] = "t".repeat(64);
    expect(await unsealText(a)).toBeNull();
  });
  it("is never done with a stand-in key", async () => {
    delete process.env["QUARTER_IDENTITY_VAULT_SECRET"];
    expect(await sealText("22200011122")).toBeNull();
    expect(await keepIdentity(db(), { partner_id: P, kind: "BVN", number: "22200011122" })).toBeNull();
  });
  it("gives one BVN the same fingerprint however it was checked, and a NIN of the same digits another", async () => {
    expect(await numberMac("BVN", "22200011122")).toBe(await numberMac("BVN_USSD", "222 000 111 22"));
    expect(await numberMac("BVN", "22200011122")).not.toBe(await numberMac("NIN", "22200011122"));
  });
});

describe("what a list shows", () => {
  it("is the last four digits, never the number or what the check returned", async () => {
    const sb = db();
    await keepIdentity(sb, { partner_id: P, kind: "BVN", number: "22200011122" });
    const shown = publicRecord(sb.tables["rails_identity_vault"]![0]);
    expect(shown).toMatchObject({ kind: "BVN", last4: "1122", confirmed: false });
    expect(JSON.stringify(shown)).not.toMatch(/sealed|mac|iv1:/);
  });
  it("finds every record of one number across businesses, and writes the search down without the number", async () => {
    const sb = db({ rails_partners: [{ id: P, name: "Acme" }, { id: "partner-b", name: "Bolt" }] });
    await keepIdentity(sb, { partner_id: P, kind: "BVN", number: "22200011122" });
    await keepIdentity(sb, { partner_id: "partner-b", kind: "BVN_USSD", number: "22200011122" });
    await keepIdentity(sb, { partner_id: P, kind: "BVN", number: "99900011122" });
    const found = await listRecords(sb, OWNER, { number: "222 000 111 22" });
    expect(found.ok).toBe(true); expect(found.total).toBe(2);
    expect(found.rows.map((r: any) => r.business).sort()).toEqual(["Acme", "Bolt"]);
    expect(sb.tables["quarter_owner_actions"]).toHaveLength(1);
    expect(JSON.stringify(sb.tables["quarter_owner_actions"])).not.toContain("22200011122");
    expect(searchNumber("12")).toBeNull();
    expect((await listRecords(sb, OWNER, { number: "12" })).ok).toBe(false);
  });
});

describe("opening a number", () => {
  it("writes down who and why first, then shows the number and what the bank said", async () => {
    const sb = db();
    const id = await keepIdentity(sb, { partner_id: P, kind: "NIN", number: "11122233344", customer_id: "cust" });
    const r = await openRecord(sb, OWNER, id!, "  police request 4471 ");
    expect(r).toMatchObject({ ok: true, number: "11122233344" });
    expect(sb.tables["rails_identity_access_log"]).toEqual([expect.objectContaining({ record_id: id, actor_user_id: OWNER, customer_id: "cust", reason: "police request 4471" })]);
    expect(sb.tables["quarter_owner_actions"]![0]).toMatchObject({ action: "identity_opened", customer_id: "cust" });
    expect(JSON.stringify(sb.tables["quarter_owner_actions"])).not.toContain("11122233344");
  });
  it("shows nothing when the look cannot be written down", async () => {
    const sb = db();
    const id = await keepIdentity(sb, { partner_id: P, kind: "NIN", number: "11122233344" });
    const closed = db({ rails_identity_vault: sb.tables["rails_identity_vault"]! }, ["rails_identity_access_log"]);
    const r = await openRecord(closed, OWNER, id!, "fraud review");
    expect(r).toMatchObject({ ok: false, code: "not_logged" });
    expect(JSON.stringify(r)).not.toContain("11122233344");
  });
});

describe("what is kept about the person", () => {
  it("is the bank's name, phone, birth date and gender, never a picture", () => {
    expect(bankDetails({ first_name: "Ada", last_name: "Okafor", date_of_birth: "1990-01-01", photo_url: "https://x/y.jpg", gender: null })).toEqual({ first_name: "Ada", last_name: "Okafor", date_of_birth: "1990-01-01" });
    expect(bankDetails(null)).toBeNull();
  });
  it("keeps an ID check's document once, and confirms it when the check passes", async () => {
    const sb = db(), check = { id: "check-1", partner_id: P, customer_id: "cust" }, result = { full_name: "Ada Okafor", date_of_birth: "1990-01-01", document: { type: "Passport", issuing_country: "NGA" } };
    await keepDocument(sb, check, { number: "A01234567", personal_number: "11122233344" }, result, "in_review");
    await keepDocument(sb, check, { number: "A01234567", personal_number: "11122233344" }, result, "verified");
    const rows = sb.tables["rails_identity_vault"]!;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "ID_DOCUMENT", last4: "4567", status: "verified", verification_id: "check-1", customer_id: "cust" });
    expect(JSON.stringify(rows)).not.toContain("A01234567");
    expect(await openRecord(sb, OWNER, rows[0]!["id"], "audit")).toMatchObject({ ok: true, number: "A01234567", details: { full_name: "Ada Okafor", document_type: "Passport", personal_number: "11122233344" } });
    expect(documentFacts(result, null, "declined")).toMatchObject({ outcome: "declined", issuing_country: "NGA" });
  });
});

describe("the owner's limits", () => {
  it("reads what was typed: empty is no limit, commas and the sign are ignored, words are refused", () => {
    expect(limitValue("")).toEqual({ ok: true, value: null });
    expect(limitValue("₦ 1,500,000")).toEqual({ ok: true, value: "1500000" });
    expect(limitValue("0")).toEqual({ ok: true, value: "0" });
    expect(limitValue("250.50")).toEqual({ ok: true, value: "250.50" });
    expect(limitValue("lots").ok).toBe(false);
    expect(limitsFrom(LEVEL_FIELDS, { single_transfer_ngn: "50,000", daily_transfer_ngn: "", max_balance_ngn: "x" }).ok).toBe(false);
  });
  it("shows a limit plainly", () => {
    expect(limitText("25000000")).toBe("₦25,000,000"); expect(limitText(null)).toBe("No limit"); expect(limitText("0")).toBe("None"); expect(limitText("500", "$")).toBe("$500");
  });
  it("changes a level's three limits and leaves its name and what it opens alone", async () => {
    const sb = db({ rails_level_rules: [0, 1, 2, 3].map((level) => ({ level, rule: DEFAULT_LEVELS[level as 0 | 1 | 2 | 3], updated_at: "" })) });
    const r = await saveLevelLimits(sb, OWNER, 1, { single_transfer_ngn: "75000", daily_transfer_ngn: "400000", max_balance_ngn: null });
    expect(r.ok).toBe(true);
    const saved = sb.tables["rails_level_rules"]!.find((x) => x["level"] === 1)!["rule"];
    expect(saved).toEqual({ ...DEFAULT_LEVELS[1], single_transfer_ngn: "75000", daily_transfer_ngn: "400000", max_balance_ngn: null });
    expect(sb.tables["quarter_owner_actions"]![0]).toMatchObject({ actor_user_id: OWNER, action: "level_limits", detail: { level: 1 } });
  });
  it("refuses anything that is not one of the three limits, and a level that does not exist", async () => {
    const sb = db({ rails_level_rules: [0, 1, 2, 3].map((level) => ({ level, rule: DEFAULT_LEVELS[level as 0 | 1 | 2 | 3] })) });
    expect((await saveLevelLimits(sb, OWNER, 1, { single_transfer_ngn: "1", daily_transfer_ngn: "1", max_balance_ngn: "1", products: ["crypto"] })).ok).toBe(false);
    expect((await saveLevelLimits(sb, OWNER, 7, { single_transfer_ngn: "1", daily_transfer_ngn: "1", max_balance_ngn: "1" })).ok).toBe(false);
    expect(LevelLimitsZ.safeParse({ single_transfer_ngn: "-5", daily_transfer_ngn: null, max_balance_ngn: null }).success).toBe(false);
    expect(sb.tables["rails_level_rules"]!.find((x) => x["level"] === 1)!["rule"]).toEqual(DEFAULT_LEVELS[1]);
  });
  it("changes nothing when the limits in force cannot be read", async () => {
    const sb = db({}, ["rails_level_rules"]);
    expect(await saveLevelLimits(sb, OWNER, 1, { single_transfer_ngn: "1", daily_transfer_ngn: "1", max_balance_ngn: "1" })).toMatchObject({ ok: false, code: "not_read" });
  });
  it("saves the verified wallet's four limits", async () => {
    const sb = db({ rails_tier_rules: [{ tier: "verified_wallet", rule: { max_balance_ngn: "500000", daily_wallet_transfer_ngn: "200000", daily_own_bank_ngn: "500000", daily_crypto_send_usd: "500" } }] });
    const next = { max_balance_ngn: "1000000", daily_wallet_transfer_ngn: "300000", daily_own_bank_ngn: null, daily_crypto_send_usd: "250.50" };
    expect((await saveWalletLimits(sb, OWNER, next)).ok).toBe(true);
    expect(walletTierFromRow(sb.tables["rails_tier_rules"]![0])).toEqual(next);
    expect(WalletTierZ.safeParse({ ...next, extra: "1" }).success).toBe(false);
    expect(WALLET_FIELDS.map((f) => f.key).sort()).toEqual(Object.keys(next).sort());
  });
});
