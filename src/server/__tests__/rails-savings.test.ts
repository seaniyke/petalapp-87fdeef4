import { describe, expect, it, vi } from "vitest";
import { earlyFee, savingsRefusal } from "../rails/savings.server";
import { DEFAULT_SCHEDULE, MARKUP_LIMITS, cleanMarkups, effectiveSchedule, fromUnits, toUnits } from "../rails/economics";
import { publicBalance } from "../rails/banking";
import { hostedAccount } from "../rails/hosted";

/** A database that answers the spend check the way migration 0127 does, and records what it was asked. */
function db(locked: number, holds = 0, fail = false) {
  const rpc = vi.fn(async (_name: string, a: { p_amount: string; p_balance: string }) => {
    if (fail) return { data: null, error: { message: "down" } };
    const free = Math.max(0, Number(a.p_balance) - locked - holds);
    return { data: free >= Number(a.p_amount) ? { ok: true } : { ok: false, locked: locked.toFixed(2), free: free.toFixed(2) }, error: null };
  });
  return { rpc, from: vi.fn() };
}
const saver = (locked: number) => ({ id: "c1", safehaven_account_id: "acc1", savings_locked: locked });

describe("a payment out of a saver's account must fit beside what is set aside", () => {
  it("asks nothing for a customer with nothing set aside", async () => {
    const sb = db(0);
    expect(await savingsRefusal(sb, saver(0), toUnits("5000"), "key-1", 10_000)).toBeNull();
    expect(sb.rpc).not.toHaveBeenCalled();
  });
  it("lets a payment through that leaves the savings whole", async () => {
    const sb = db(4_000);
    expect(await savingsRefusal(sb, saver(4_000), toUnits("6000"), "key-1", 10_000)).toBeNull();
    expect(sb.rpc).toHaveBeenCalledWith("rails_savings_spend", { p_customer: "c1", p_key: "key-1", p_amount: "6000.00", p_balance: "10000.00" });
  });
  it("refuses a payment that would dip into them, and says what is free", async () => {
    const no = await savingsRefusal(db(4_000), saver(4_000), toUnits("6000.01"), "key-1", 10_000);
    expect(no).toMatchObject({ status: 402, code: "savings_locked" });
    expect(no?.message).toContain("₦4000.00");
    expect(no?.message).toContain("₦6000.00 is free");
    expect(no?.message).toContain("Nothing was sent");
  });
  it("counts a payment already on its way out", async () => {
    expect(await savingsRefusal(db(4_000, 5_000), saver(4_000), toUnits("2000"), "key-2", 10_000)).toMatchObject({ code: "savings_locked" });
  });
  it("refuses rather than lets through when the balance or the check cannot be read", async () => {
    expect(await savingsRefusal(db(4_000), { id: "c1", safehaven_account_id: null, savings_locked: 4_000 }, toUnits("100"), "key-1")).toMatchObject({ status: 503, code: "savings_check_unavailable" });
    expect(await savingsRefusal(db(4_000, 0, true), saver(4_000), toUnits("100"), "key-1", 10_000)).toMatchObject({ status: 503, code: "savings_check_unavailable" });
  });
});

describe("what a saver is shown as their balance", () => {
  it("is what can be spent, with what is set aside beside it", () => {
    const b = publicBalance({ accountBalance: 10_000, lienBalance: 0 }, "4000.00");
    expect(b.available_balance).toBe("6000.00");
    expect(b.savings_locked).toBe("4000.00");
    expect(hostedAccount(b)).toMatchObject({ balance: "6000.00", saved: "4000.00" });
    expect(publicBalance({ accountBalance: 3_000 }, 4_000).available_balance).toBe("0.00");
  });
  it("is unchanged for a customer with nothing set aside", () => {
    const b = publicBalance({ accountBalance: 10_000, lienBalance: 500 }, 0);
    expect(b.available_balance).toBe("9500.00");
    expect("savings_locked" in b).toBe(false);
    expect(hostedAccount(b)).not.toHaveProperty("saved");
  });
});

describe("opening a goal early costs the business's own fee", () => {
  const priced = (markups: unknown) => effectiveSchedule(DEFAULT_SCHEDULE, null, markups);
  it("is not offered until the business sets a price", () => {
    expect(earlyFee("10000.00", priced({})).fee).toBe(0n);
  });
  it("charges the price the business set, all of it the business's, never more than is saved", () => {
    const five = earlyFee("10000.00", priced({ savings_break: { percent: 5 } }));
    expect(fromUnits(five.fee, 2)).toBe("500.00");
    expect(five.markup).toBe(five.fee);
    expect(fromUnits(earlyFee("3000.00", priced({ savings_break: { flat: "5000" } })).fee, 2)).toBe("3000.00");
  });
  it("holds a business's price to the limit", () => {
    expect(cleanMarkups({ savings_break: { percent: 40 } }).savings_break).toEqual({ percent: MARKUP_LIMITS.savings_break.max_percent });
  });
});

describe("the day an Akawo business keeps", () => {
  it("is one day's amount, all of it the business's, and never more than what is in the card", async () => {
    const { akawoFee } = await import("../rails/savings.server");
    const { DEFAULT_SCHEDULE } = await import("../rails/economics");
    const full = akawoFee("30000.00", "1000.00", DEFAULT_SCHEDULE);
    expect(fromUnits(full.fee, 2)).toBe("1000.00");
    expect(fromUnits(full.markup, 2)).toBe("1000.00");
    expect(fromUnits(akawoFee("500.00", "1000.00", DEFAULT_SCHEDULE).fee, 2)).toBe("500.00");
  });
});
