import { describe, expect, it } from "vitest";
import { AIRTIME_RETURN_PCT, COMMISSION_SHARE_PCT, STREAMS, TRANSFER_SHARES, VOLUMES, earned, money, type StreamId } from "@/lib/quarter-earn-example";
import { DEFAULT_SCHEDULE, MARKUP_LIMITS, tierSplit, vasDiscount, type MarkupOp } from "@/server/rails/economics";

const stream = (id: StreamId) => { const s = STREAMS.find(x => x.id === id); if (!s) throw new Error(id); return s; };
const start = (id: StreamId) => { const s = stream(id); return s.knob.values[s.knob.start] ?? 0; };

describe("the front page earnings example", () => {
  it("pays the owner's own figures: 200,000 airtime top ups of ₦1,000 make ₦3,000,000, a million make ₦15,000,000", () => {
    expect(earned(stream("airtime"), 200_000, 1_000)).toBe(3_000_000);
    expect(earned(stream("airtime"), 1_000_000, 1_000)).toBe(15_000_000);
    expect(earned(stream("airtime"), 1_000, 1_000)).toBe(15_000);
  });
  it("shares airtime and data commission exactly as the price rules do", () => {
    expect(DEFAULT_SCHEDULE.vas_airtime?.commission_partner_pct).toBe(COMMISSION_SHARE_PCT);
    expect(DEFAULT_SCHEDULE.vas_data?.commission_partner_pct).toBe(COMMISSION_SHARE_PCT);
    // The recorded purchase the rule was written from: ₦100 of airtime, ₦97 taken by the provider.
    expect(Number(vasDiscount("100", "97")) / 1e8).toBe(AIRTIME_RETURN_PCT);
  });
  it("pays a business the same part of a bank transfer as the transfer bands", () => {
    for (const t of TRANSFER_SHARES) expect(Number(tierSplit(String(t.amount), DEFAULT_SCHEDULE.bank_transfer ?? {})?.partner_share)).toBe(t.share);
    expect(earned(stream("transfers"), 100_000, 50_000)).toBe(2_000_000);
  });
  it("never offers a fee above what a business is allowed to add", () => {
    const limits: [StreamId, MarkupOp][] = [["bills", "vas_utility"], ["bills", "vas_cable_tv"], ["inapp", "wallet_transfer"], ["cards", "card_issuance"], ["usd_accounts", "usd_deposit"], ["usd_cards", "usd_card_issuance"]];
    for (const [id, op] of limits) expect(Math.max(...stream(id).knob.values)).toBeLessThanOrEqual(Number(MARKUP_LIMITS[op].max_flat));
    expect(Math.max(...stream("crypto").knob.values)).toBeLessThanOrEqual(Number(DEFAULT_SCHEDULE.conversion?.partner_max_usdt));
  });
  it("gives a business all of the fee it adds", () => {
    for (const id of ["bills", "inapp", "cards", "crypto", "usd_accounts", "usd_cards"] as const) expect(earned(stream(id), 1_000, start(id))).toBe(1_000 * start(id));
  });
  it("marks only dollar cards as coming soon and shows every amount from 100 to a million", () => {
    expect(STREAMS.filter(s => s.soon).map(s => s.id)).toEqual(["usd_cards"]);
    expect(VOLUMES[0]).toBe(100);
    expect(VOLUMES[VOLUMES.length - 1]).toBe(1_000_000);
  });
  it("writes money plainly and uses no dashes", () => {
    expect(money(15, "ngn")).toBe("₦15");
    expect(money(7.5, "ngn")).toBe("₦7.50");
    expect(money(1, "usdt")).toBe("1 USDT");
    for (const s of STREAMS) expect(`${s.name} ${s.unit} ${s.knob.label}`).not.toMatch(/[-–—]/);
  });
});
