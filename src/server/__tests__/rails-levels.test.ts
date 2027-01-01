import { describe, expect, it } from "vitest";
import {
  DEFAULT_LEVELS, LevelRuleZ, customerLevel, enforcedFor, evidenceOf, lagosDayStart, levelGate, levelRulesFromRows, nextStep,
  publicLadder, publicLevel, targetMet,
} from "../rails/levels";
import { levelRefusal, resetLevelCache, signupRefusal } from "../rails/levels.server";
import { toUnits } from "../rails/economics";

const passed = { document: "passed", liveness: "passed", face_match: "passed", sanctions: "passed", address: "not_run" };
const idCheck = { status: "verified", result: { checks: passed } };
const addressCheck = { status: "verified", result: { checks: { document: "not_run", liveness: "not_run", face_match: "not_run", sanctions: "not_run", address: "passed" } } };
const ng = { account_type: "individual", pooled: false, country: "NG" };
const banked = { ...ng, safehaven_account_number: "5018968664" };
const R = DEFAULT_LEVELS;
const n = (v: string) => toUnits(v);

describe("which level a customer is on", () => {
  it("starts at 0 and reaches 1 once the bank has confirmed their BVN or NIN", () => {
    expect(customerLevel(ng, evidenceOf([]))).toBe(0);
    expect(customerLevel(banked, evidenceOf([]))).toBe(1);
  });
  it("reaches 2 only when ID, selfie, face match and sanctions screening all passed", () => {
    expect(customerLevel(banked, evidenceOf([idCheck]))).toBe(2);
    for (const part of ["document", "liveness", "face_match", "sanctions"]) {
      expect(customerLevel(banked, evidenceOf([{ status: "verified", result: { checks: { ...passed, [part]: "not_run" } } }]))).toBe(1);
      expect(customerLevel(banked, evidenceOf([{ status: "verified", result: { checks: { ...passed, [part]: "failed" } } }]))).toBe(1);
    }
    // A check that is not verified proves nothing, whatever its parts say.
    for (const status of ["pending", "in_review", "declined", "expired"]) expect(customerLevel(banked, evidenceOf([{ status, result: { checks: passed } }]))).toBe(1);
  });
  it("reaches 3 with proof of address on top of level 2, and nothing more", () => {
    expect(customerLevel(banked, evidenceOf([idCheck, addressCheck]))).toBe(3);
    expect(customerLevel(banked, evidenceOf([idCheck]))).toBe(2); // no proof of address
    expect(customerLevel(banked, evidenceOf([addressCheck]))).toBe(1); // an address never stands in for the ID
  });
  it("never skips the bank's confirmation in Nigeria, and uses the ID as the first proof elsewhere", () => {
    expect(customerLevel(ng, evidenceOf([idCheck, addressCheck]))).toBe(0);
    expect(customerLevel({ ...ng, country: "KE" }, evidenceOf([]))).toBe(0);
    expect(customerLevel({ ...ng, country: "KE" }, evidenceOf([idCheck]))).toBe(2);
  });
  it("counts a part left for review only on a check the owner approved, and never a failed part", () => {
    const review = { ...passed, sanctions: "review" };
    expect(evidenceOf([{ status: "verified", result: { checks: review } }]).identity).toBe(false);
    expect(evidenceOf([{ status: "verified", reason: "owner_approved", result: { checks: review } }]).identity).toBe(true);
    expect(evidenceOf([{ status: "verified", reason: "owner_approved", result: { checks: { ...passed, liveness: "failed" } } }]).identity).toBe(false);
  });
  it("gives companies and the pooled company customer no level", () => {
    expect(customerLevel({ ...banked, account_type: "business" }, evidenceOf([idCheck]))).toBeNull();
    expect(customerLevel({ ...banked, pooled: true }, evidenceOf([idCheck]))).toBeNull();
  });
  it("says what is still missing for the next level", () => {
    // A starter has two ways up: the bank's own check, or the ID check alone for a verified wallet.
    expect(nextStep(ng, evidenceOf([]))).toEqual({ level: 1, requires: ["bvn_or_nin"], via: "bank_identity", or: { tier: "verified_wallet", requires: ["id_document_and_selfie"], via: "hosted_session" } });
    expect(nextStep(ng, evidenceOf([idCheck]))).toEqual({ level: 2, requires: ["bvn_or_nin"], via: "bank_identity" });
    expect(nextStep(banked, evidenceOf([]))).toEqual({ level: 2, requires: ["id_document_and_selfie"], via: "hosted_session" });
    expect(nextStep(banked, evidenceOf([idCheck]))).toEqual({ level: 3, requires: ["proof_of_address"], via: "hosted_session" });
    expect(nextStep(banked, evidenceOf([idCheck, addressCheck]))).toBeNull();
    expect(targetMet(2, evidenceOf([idCheck]))).toBe(true);
    expect(targetMet(3, evidenceOf([idCheck]))).toBe(false);
    expect(targetMet(3, evidenceOf([addressCheck]))).toBe(false);
    expect(targetMet(3, evidenceOf([idCheck, addressCheck]))).toBe(true);
  });
});

describe("what each level unlocks (starting values, 16 Dec 2026)", () => {
  it("a starter has bills only; dollar and naira cards start at level 1; crypto at level 2; dollar accounts at level 3", () => {
    expect(levelGate(1, R, "bank_transfer")).toBeNull();
    expect(levelGate(1, R, "bill_payments")).toBeNull();
    expect(levelGate(0, R, "ngn_card")).toMatchObject({ code: "level_required", level: 0, required_level: 1 });
    expect(levelGate(1, R, "ngn_card")).toBeNull();
    expect(levelGate(1, R, "crypto")).toMatchObject({ code: "level_required", required_level: 2 });
    expect(levelGate(2, R, "ngn_card")).toBeNull();
    expect(levelGate(2, R, "crypto")).toBeNull();
    expect(levelGate(2, R, "usd_account")).toMatchObject({ code: "level_required", required_level: 3 });
    expect(levelGate(0, R, "bill_payments")).toBeNull();
    expect(levelGate(0, R, "usd_card")).toMatchObject({ code: "level_required", required_level: 1 });
    expect(levelGate(0, R, "own_bank_withdrawal")).toMatchObject({ code: "level_required", required_level: 1 });
    expect(levelGate(3, R, "usd_account")).toBeNull();
    expect(levelGate(3, R, "usd_card")).toBeNull();
    expect(levelGate(0, R, "bank_transfer")).toMatchObject({ code: "level_required", required_level: 1 });
  });
  it("level 1 sends up to 50,000 at a time and 300,000 a day", () => {
    expect(levelGate(1, R, "bank_transfer", n("50000"))).toBeNull();
    expect(levelGate(1, R, "bank_transfer", n("50000.01"))).toMatchObject({ code: "transfer_limit_exceeded", required_level: 2 });
    expect(levelGate(1, R, "bank_transfer", n("20000"), n("280000"))).toBeNull();
    expect(levelGate(1, R, "bank_transfer", n("20000"), n("280000.01"))).toMatchObject({ code: "daily_limit_exceeded", required_level: 2 });
  });
  it("level 2 sends up to 100,000 at a time and 1,000,000 a day; level 3 up to 5,000,000", () => {
    expect(levelGate(2, R, "bank_transfer", n("100000"))).toBeNull();
    expect(levelGate(2, R, "bank_transfer", n("100001"))).toMatchObject({ code: "transfer_limit_exceeded", required_level: 3 });
    expect(levelGate(2, R, "bank_transfer", n("100000"), n("900000.01"))).toMatchObject({ code: "daily_limit_exceeded", required_level: 3 });
    expect(levelGate(3, R, "bank_transfer", n("5000000"))).toBeNull();
    expect(levelGate(3, R, "bank_transfer", n("5000000.01"))).toMatchObject({ code: "transfer_limit_exceeded", required_level: null });
  });
  it("reads the limits from the stored rows, so the owner can change them without code", () => {
    const rules = levelRulesFromRows([
      { level: 1, rule: { name: "Starter", products: ["bank_account", "bank_transfer", "ngn_card"], single_transfer_ngn: "100000", daily_transfer_ngn: null, max_balance_ngn: "300000" } },
      { level: 2, rule: { name: "x", products: ["made_up"] } }, // invalid: the fallback stays
      { level: 9, rule: DEFAULT_LEVELS[1] },
    ]);
    expect(levelGate(1, rules, "ngn_card")).toBeNull();
    expect(levelGate(1, rules, "bank_transfer", n("100000"), n("9000000"))).toBeNull(); // no daily limit
    expect(levelGate(1, rules, "bank_transfer", n("100001"))).toMatchObject({ code: "transfer_limit_exceeded" });
    expect(rules[2]).toEqual(DEFAULT_LEVELS[2]);
    expect(LevelRuleZ.safeParse({ ...DEFAULT_LEVELS[1], extra: 1 }).success).toBe(false);
    expect(LevelRuleZ.safeParse({ ...DEFAULT_LEVELS[1], single_transfer_ngn: "-5" }).success).toBe(false);
  });
  it("shows a partner the ladder and one customer's place on it", () => {
    expect(publicLadder(R).map((l) => [l.level, l.name, l.limits.single_transfer, l.limits.max_balance])).toEqual([[0, "Guest", "0.00", "100000.00"], [1, "Starter", "50000.00", "300000.00"], [2, "Verified", "100000.00", "500000.00"], [3, "Full", "5000000.00", null]]);
    expect(publicLevel(banked, evidenceOf([idCheck]), R)).toMatchObject({ level: 2, name: "Verified", unlocks: expect.arrayContaining(["ngn_card", "crypto"]), next: { level: 3, name: "Full" } });
    expect(publicLevel({ ...banked, account_type: "business" }, evidenceOf([]), R)).toBeNull();
  });
});

describe("whether levels block anyone", () => {
  const old = { ...banked, created_at: "2026-12-01T00:00:00Z" }, fresh = { ...banked, created_at: "2026-12-20T00:00:00Z" };
  it("blocks nobody while the partner's switch is off", () => {
    expect(enforcedFor({}, fresh)).toBe(false);
    expect(enforcedFor({ level_enforcement: "off" }, fresh)).toBe(false);
    expect(enforcedFor({ level_enforcement: "anything" }, fresh)).toBe(false);
  });
  it("with 'new customers only', leaves customers from before the switch alone", () => {
    const p = { level_enforcement: "new", level_enforced_from: "2026-12-16T20:00:00Z" };
    expect(enforcedFor(p, old)).toBe(false);
    expect(enforcedFor(p, fresh)).toBe(true);
    expect(enforcedFor({ level_enforcement: "new" }, old)).toBe(true); // no readable switch date: not resolved in the open direction
  });
  it("with 'everyone', applies to every individual but never to a company", () => {
    expect(enforcedFor({ level_enforcement: "all" }, old)).toBe(true);
    expect(enforcedFor({ level_enforcement: "all" }, { ...old, account_type: "business" })).toBe(false);
    expect(enforcedFor({ level_enforcement: "all" }, { ...old, pooled: true })).toBe(false);
  });
});

/** A stand-in database: fixed rows per table, and a record of what was asked. */
function fakeDb(rows: Record<string, any[]>, fail: string[] = [], reserve: (a: any) => unknown = () => ({ ok: true, spent: "0" })) {
  const asked: string[] = [];
  return {
    asked,
    rpc: async (fn: string, args: any) => { asked.push(fn); return fail.includes(fn) ? { data: null, error: { message: "down" } } : { data: reserve(args), error: null }; },
    from(table: string) {
      asked.push(table);
      const q: any = {
        select: () => q, eq: () => q, neq: () => q, gte: () => q, limit: () => q, update: () => q,
        maybeSingle: async () => ({ data: rows[table]?.[0] ?? null, error: null }),
        then: (yes: (v: unknown) => unknown) => Promise.resolve(fail.includes(table) ? { data: null, error: { message: "down" } } : { data: rows[table] ?? [], error: null }).then(yes),
      };
      return q;
    },
  };
}
const d = {
  json: (data: unknown, status = 200) => Response.json(data, { status }),
  err: (status: number, error: string, message?: string) => Response.json({ error, message }, { status }),
};

describe("the gate each product asks", () => {
  const customer = { id: "c1", ...banked, kyc_level: 1, created_at: "2026-12-20T00:00:00Z" };
  it("reads nothing and refuses nothing while the switch is off", async () => {
    resetLevelCache();
    const sb = fakeDb({});
    expect(await levelRefusal(sb, { id: "p1", level_enforcement: "off" }, customer, "usd_card", d)).toBeNull();
    expect(await levelRefusal(sb, { id: "p1" }, customer, "bank_transfer", d, { amount: "9000000" })).toBeNull();
    expect(sb.asked).toEqual([]);
  });
  it("when on, allows a level 1 customer a naira card without a Didit check", async () => {
    resetLevelCache();
    expect(await levelRefusal(fakeDb({}), { id: "p1", level_enforcement: "all" }, { ...customer }, "ngn_card", d)).toBeNull();
  });
  it("when on, keeps crypto at level 2", async () => {
    resetLevelCache();
    const res = await levelRefusal(fakeDb({}), { id: "p1", level_enforcement: "all" }, { ...customer }, "crypto", d);
    expect(res?.status).toBe(403);
    expect(await res!.json()).toMatchObject({ error: "level_required", level: 1, required_level: 2 });
  });
  it("when on, holds the day's allowance in the database before money moves, and refuses what does not fit", async () => {
    resetLevelCache();
    const p = { id: "p1", level_enforcement: "all" };
    let held: any = null;
    const fits = fakeDb({}, [], (a) => { held = a; return { ok: true, spent: "295000" }; });
    expect(await levelRefusal(fits, p, { ...customer }, "bank_transfer", d, { amount: "5000", key: "transfer-0001" })).toBeNull();
    expect(held).toMatchObject({ p_partner: "p1", p_customer: "c1", p_key: "transfer-0001", p_amount: "5000.00", p_cap: "300000.00" });
    const full = fakeDb({}, [], () => ({ ok: false, spent: "295000" }));
    const res = await levelRefusal(full, p, { ...customer }, "bank_transfer", d, { amount: "5000.01", key: "transfer-0002" });
    expect(res?.status).toBe(403);
    expect(await res!.json()).toMatchObject({ error: "daily_limit_exceeded", required_level: 2 });
  });
  it("when on and the day's allowance or the owner's rules cannot be read, sends nothing", async () => {
    resetLevelCache();
    const p = { id: "p1", level_enforcement: "all" };
    expect((await levelRefusal(fakeDb({}, ["rails_reserve_daily_transfer"]), p, { ...customer }, "bank_transfer", d, { amount: "100", key: "transfer-0003" }))?.status).toBe(503);
    expect((await levelRefusal(fakeDb({}), p, { ...customer }, "bank_transfer", d, { amount: "100" }))?.status).toBe(503); // nothing to hold it under
    resetLevelCache();
    // The fallback rules may be looser than what the owner set, so they never decide.
    expect((await levelRefusal(fakeDb({}, ["rails_level_rules"]), p, { ...customer }, "bank_transfer", d, { amount: "100", key: "transfer-0004" }))?.status).toBe(503);
    expect((await signupRefusal(fakeDb({}, ["rails_level_rules"]), p, 1, "bank_account", d))?.status).toBe(503);
  });
  it("uses the evidence, not the stored number, so a stale level cannot unlock anything", async () => {
    resetLevelCache();
    const res = await levelRefusal(fakeDb({}), { id: "p1", level_enforcement: "all" }, { ...customer, kyc_level: 3 }, "usd_account", d);
    expect(await res!.json()).toMatchObject({ error: "level_required", level: 1, required_level: 3 });
  });
  it("does not open crypto at sign-up when levels are on, and does when they are off", async () => {
    resetLevelCache();
    expect(await signupRefusal(fakeDb({}), { id: "p1", level_enforcement: "off" }, 0, "crypto", d)).toBeNull();
    expect((await signupRefusal(fakeDb({}), { id: "p1", level_enforcement: "new" }, 1, "crypto", d))?.status).toBe(403);
    // A new person is judged at the level they will really have: the bank account at 1, nothing at 0.
    expect(await signupRefusal(fakeDb({}), { id: "p1", level_enforcement: "new" }, 1, "bank_account", d)).toBeNull();
    expect((await signupRefusal(fakeDb({}), { id: "p1", level_enforcement: "new" }, 0, "bank_account", d))?.status).toBe(403);
    resetLevelCache();
    const crypto1 = fakeDb({ rails_level_rules: [{ level: 1, rule: { name: "Starter", products: ["bank_account", "crypto"], single_transfer_ngn: "50000", daily_transfer_ngn: "50000", max_balance_ngn: "300000" } }] });
    expect(await signupRefusal(crypto1, { id: "p1", level_enforcement: "new" }, 1, "crypto", d)).toBeNull();
    expect((await signupRefusal(crypto1, { id: "p1", level_enforcement: "new" }, 0, "crypto", d))?.status).toBe(403);
    resetLevelCache();
  });
});

describe("small rules", () => {
  it("counts a day from midnight in Lagos", () => {
    expect(lagosDayStart(Date.parse("2026-12-16T22:59:00Z"))).toBe("2026-12-15T23:00:00.000Z");
    expect(lagosDayStart(Date.parse("2026-12-16T23:00:00Z"))).toBe("2026-12-16T23:00:00.000Z");
  });
});
