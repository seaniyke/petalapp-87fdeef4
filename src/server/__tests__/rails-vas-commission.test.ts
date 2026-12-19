import { describe, expect, it, vi } from "vitest";
import { toUnits } from "../rails/economics";
import { commissionStep, nextLookMs } from "../rails/vas-commission";
import { reconcileVasCommissions } from "../rails/vas-commission.server";

vi.mock("../rails/pricing.server", () => ({ platformSchedule: async () => ({ vas_airtime: { flat: "0", commission_partner_pct: 50 }, vas_cable_tv: { flat: "50", commission_partner_pct: 0 } }) }));

/** A stand-in for the transactions table: one bill, with the conditional write the real one does. */
function store(row: any, account: string | null = "0123456789") {
  const writes: any[] = [];
  const sb = {
    from(table: string) {
      if (table === "rails_customers") return { select: () => ({ in: async () => ({ data: [{ id: row.customer_id, safehaven_account_number: account }] }) }) };
      const chain: any = {
        select: () => chain, in: () => chain, eq: () => chain, gte: () => chain, is: () => chain, or: () => chain, order: () => chain,
        limit: async () => ({ data: row.details.commission == null && row.details.commission_check == null ? [structuredClone(row)] : [], error: null }),
        update(patch: any) {
          let want: string | null | undefined;
          const u: any = {
            eq(col: string, v: string) { if (col === "details->>commission_check") want = v; return u; },
            is(col: string) { if (col === "details->>commission_check") want = null; return u; },
            async select() {
              if ((row.details.commission_check ?? null) !== want) return { data: [], error: null };
              row.details = patch.details; writes.push(structuredClone(patch.details));
              return { data: [{ id: row.id }], error: null };
            },
          };
          return u;
        },
      };
      return chain;
    },
  };
  return { sb, writes };
}
const bill = (details: any = {}) => ({ id: "t1", partner_id: "p1", customer_id: "c1", kind: "vas_airtime", amount: "100", idempotency_key: "key-1", details: { fee_collection: "none", commission: null, ...details } });
const records = (debitedAmount: unknown) => async () => [{ externalReference: "key-1", debitedAmount }];

describe("bill commission found after the bill was paid", () => {
  it("decides from what the bank really debited", () => {
    expect(commissionStep({ amount: "100" }, null)).toEqual({ step: "wait" });
    expect(commissionStep({ amount: "100" }, 100)).toEqual({ step: "none" });
    expect(commissionStep({ amount: "100" }, 97)).toEqual({ step: "collect", discount: toUnits("3") });
    expect(commissionStep({ amount: "100", details: { funding: "wallet" } }, 97)).toEqual({ step: "record", discount: toUnits("3") });
  });
  it("takes nothing more from a bill whose own fee is still owed", async () => {
    expect(commissionStep({ amount: "100", details: { fee_collection: "owed" } }, 97)).toEqual({ step: "owed", discount: toUnits("3") });
    const row = bill({ fee_collection: "owed" }), { sb } = store(row), collect = vi.fn(async () => "collected");
    expect(await reconcileVasCommissions(sb, { records: records(97), collect })).toEqual({ checked: 1, recorded: 0, owed: 1 });
    expect(collect).not.toHaveBeenCalled();
    expect(row.details).toMatchObject({ commission: null, fee_collection: "owed", commission_check: "owed", commission_owed: "3.00" });
  });
  it("keeps looking for the whole week, further apart each time, and never gives up on a count", async () => {
    expect(nextLookMs(1)).toBe(60_000);
    expect(nextLookMs(3)).toBe(240_000);
    expect(nextLookMs(40)).toBe(6 * 3_600_000);
    const row = bill({ commission_tries: 50 }), { sb } = store(row);
    await reconcileVasCommissions(sb, { records: async () => [], collect: async () => "collected" });
    expect(row.details.commission_check).toBeUndefined();
    expect(row.details.commission_tries).toBe(51);
  });
  it("counts no look when the bank did not answer", async () => {
    const row = bill(), { sb, writes } = store(row);
    expect(await reconcileVasCommissions(sb, { records: async () => null, collect: async () => "collected" })).toBeNull();
    expect(writes).toHaveLength(0);
  });
  it("collects the ₦3 on a ₦100 airtime bill and shares it 50/50", async () => {
    const row = bill(), { sb } = store(row), collect = vi.fn(async () => "collected");
    const out = await reconcileVasCommissions(sb, { records: records(97), collect });
    expect(out).toEqual({ checked: 1, recorded: 1, owed: 0 });
    expect(collect).toHaveBeenCalledWith("0123456789", toUnits("3"), "key-1-disc");
    expect(row.details.commission).toMatchObject({ fee: "3.00", partner_share: "1.50", platform_share: "1.50", source: "discount_collected" });
    expect(row.details.fee_collection).toBe("collected");
  });
  it("records a wallet bill's commission without touching any bank account", async () => {
    const row = bill({ funding: "wallet", fee_collection: "collected" }), { sb } = store(row), collect = vi.fn(async () => "collected");
    await reconcileVasCommissions(sb, { records: records(97), collect });
    expect(collect).not.toHaveBeenCalled();
    expect(row.details.commission.partner_share).toBe("1.50");
  });
  it("asks the bank once only: an unclear answer is left as owed and never tried again", async () => {
    const row = bill(), { sb } = store(row), collect = vi.fn(async () => "owed");
    expect(await reconcileVasCommissions(sb, { records: records(97), collect })).toEqual({ checked: 1, recorded: 0, owed: 1 });
    expect(row.details).toMatchObject({ commission: null, commission_check: "owed", commission_owed: "3.00", fee_collection: "none" });
    expect(await reconcileVasCommissions(sb, { records: records(97), collect })).toEqual({ checked: 0, recorded: 0, owed: 0 });
    expect(collect).toHaveBeenCalledTimes(1);
  });
  it("earns nothing when the bank took the full price, and keeps looking while the bank has not said", async () => {
    const full = bill(), a = store(full), collect = vi.fn(async () => "collected");
    await reconcileVasCommissions(a.sb, { records: records(100), collect });
    expect(full.details).toMatchObject({ commission: null, commission_check: "none" });
    const waiting = bill(), b = store(waiting);
    await reconcileVasCommissions(b.sb, { records: async () => [], collect });
    expect(waiting.details).toMatchObject({ commission: null, commission_tries: 1 });
    expect(waiting.details.commission_check).toBeUndefined();
    expect(collect).not.toHaveBeenCalled();
  });
});
