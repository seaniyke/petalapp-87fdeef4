import { describe, expect, it } from "vitest";
import { conversionSplit, customerRate, fromUnits, partnerExchangeBps, priceConversion, ruleFor, toUnits } from "@/server/rails/economics";
import { DEFAULT_LEVELS, levelGate, publicLadder } from "@/server/rails/levels";
import { customerCapabilities, emailHint, paymentKey, pinLock, pinProblem, siteHost, siteHostRoute, siteSlug } from "@/server/rails/bank";
import { customerInsights, explainRefusal, partnerInsights } from "@/server/rails/insights";

const ladder = publicLadder(DEFAULT_LEVELS);
const L = (n: number) => ladder.find((r) => r.level === n)!;

describe("crypto swaps: no platform fee, the partner keeps its own exchange fee (16 Dec 2026)", () => {
  it("charges no flat fee by default", () => {
    expect(ruleFor("conversion", {}).usdt_fee).toBe("0");
    expect(ruleFor("conversion", {}).spread_bps).toBe(200);
  });
  it("takes the platform margin first, then the partner's fee, and gives all of that fee to the partner", () => {
    // Selling 100 USDT for 150,000 naira at the provider: 2% margin = 3,000; 1% partner fee on the rest = 1,470.
    const p = priceConversion("150000", "usdt", { spread_bps: 200, usdt_fee: "0" }, 0n, 100);
    expect(fromUnits(p.spread, 2)).toBe("3000.00");
    expect(fromUnits(p.partnerFee, 2)).toBe("1470.00");
    expect(fromUnits(p.net, 2)).toBe("145530.00");
    const s = conversionSplit(p.spread, p.flatFee, 80, 2, p.partnerFee);
    expect(s).toEqual({ fee: "4470.00", partner_share: "1470.00", platform_share: "3000.00" });
  });
  it("gives the partner nothing when it adds no fee", () => {
    const p = priceConversion("150000", "usdt", { spread_bps: 200, usdt_fee: "0" }, 0n, 0);
    expect(conversionSplit(p.spread, p.flatFee, 80, 2, p.partnerFee).partner_share).toBe("0.00");
    expect(fromUnits(p.net, 2)).toBe("147000.00");
  });
  it("never lets a partner's fee pass the platform's cap", () => {
    expect(partnerExchangeBps(100, {})).toBe(100);
    expect(partnerExchangeBps(900, {})).toBe(500);
    expect(partnerExchangeBps(900, { conversion: { spread_bps: 200, partner_max_bps: 300 } })).toBe(300);
    expect(partnerExchangeBps(-5, {})).toBe(0);
    expect(partnerExchangeBps("x", {})).toBe(0);
  });
  it("shows a sell price that matches what a swap pays", () => {
    // 1,500 per USDT, 2% margin, 1% partner fee: 1,500 × 0.98 × 0.99 = 1,455.30
    expect(fromUnits(customerRate("1500", "sell", 200, 100), 2)).toBe("1455.30");
    expect(customerRate("1500", "buy", 200, 100) > toUnits("1530")).toBe(true);
    expect(fromUnits(customerRate("1500", "buy", 200, 0), 2)).toBe("1530.00");
  });
});

describe("level amounts follow what other Nigerian apps publish (16 Dec 2026)", () => {
  it("level 1: ₦50,000 a time, ₦300,000 a day, ₦300,000 balance", () => {
    expect(L(1).limits).toMatchObject({ single_transfer: "50000.00", daily_transfer: "300000.00", max_balance: "300000.00" });
  });
  it("level 2: ₦100,000 a time, ₦1,000,000 a day, ₦500,000 balance", () => {
    expect(L(2).limits).toMatchObject({ single_transfer: "100000.00", daily_transfer: "1000000.00", max_balance: "500000.00" });
  });
  it("level 3: ₦5,000,000 a time, ₦25,000,000 a day, no balance limit", () => {
    expect(L(3).limits).toMatchObject({ single_transfer: "5000000.00", daily_transfer: "25000000.00", max_balance: null });
  });
  it("a level 1 customer sending ₦75,000 is pointed at level 2", () => {
    expect(levelGate(1, DEFAULT_LEVELS, "bank_transfer", toUnits("75000"))).toMatchObject({ code: "transfer_limit_exceeded", required_level: 2 });
    expect(levelGate(1, DEFAULT_LEVELS, "bank_transfer", toUnits("50000"), toUnits("200000"))).toBeNull();
    expect(levelGate(1, DEFAULT_LEVELS, "bank_transfer", toUnits("50000"), toUnits("260000"))).toMatchObject({ code: "daily_limit_exceeded", required_level: 2 });
  });
});

describe("the standalone bank", () => {
  it("refuses PINs anyone would guess first", () => {
    expect(pinProblem("4829")).toBeNull();
    for (const bad of ["0000", "1111", "1234", "4321", "12a4", "123", "12345", 1234]) expect(pinProblem(bad)).not.toBeNull();
  });
  it("keeps a locked PIN locked until its time passes", () => {
    const now = Date.parse("2026-12-16T10:00:00Z");
    expect(pinLock({ locked_until: "2026-12-16T10:20:00Z" }, now)).toEqual({ locked: true, minutes: 20 });
    expect(pinLock({ locked_until: "2026-12-16T09:59:00Z" }, now).locked).toBe(false);
    expect(pinLock(null, now).locked).toBe(false);
  });
  it("hints at an email without giving it away", () => {
    expect(emailHint("ada.obi@gmail.com")).toBe("a•••@gmail.com");
    expect(emailHint("not-an-email")).toBeNull();
  });
  it("accepts only a business's own address and a sensible short name", () => {
    expect(siteHost("Banking.TheirDomain.com")).toBe("banking.theirdomain.com");
    expect(siteHost("https://banking.theirdomain.com/")).toBe("banking.theirdomain.com");
    for (const bad of ["usequarter.com", "x.usequarter.com", "petalapp.lovable.app", "api.custardai.dev", "localhost", "10.0.0.1", "banking", "a b.com", "evil.com/path"]) expect(siteHost(bad)).toBeNull();
    expect(siteSlug("Monex")).toBe("monex");
    for (const bad of ["dashboard", "admin", "a", "-monex", "mo--nex", "mo nex", "bank"]) expect(siteSlug(bad)).toBeNull();
  });
  it("serves only the bank on a business's own address", () => {
    expect(siteHostRoute("/")).toBe("bank");
    for (const ok of ["/bank", "/bank/monex", "/embed/qs_x", "/_serverFn/abc", "/assets/app.js", "/favicon.svg"]) expect(siteHostRoute(ok)).toBe("pass");
    for (const no of ["/dashboard", "/dashboard/settings", "/admin", "/auth", "/builder", "/api/public/rails/v1/wallet", "/api/x.json", "/bankrupt", "/lovable/email/transactional/send"]) expect(siteHostRoute(no)).toBe("blocked");
  });
  it("gives a customer who signed in payments, and support or the assistant only when the business turned them on", () => {
    expect(customerCapabilities({})).toEqual(["identity", "account", "cards", "payments"]);
    expect(customerCapabilities({ support_agent_id: "agent_1", assistant_enabled: true })).toEqual(["identity", "account", "cards", "payments", "support", "assistant"]);
  });
  it("ties a payment's reference to the sign-in it came from", () => {
    expect(paymentKey("11111111-2222-3333-4444-555555555555", "abcdefabcdefabcd")).toBe("hp_111111112222_abcdefabcdefabcd");
  });
});

describe("explaining a refusal", () => {
  const ctx = { level: L(1), ladder, canUpgrade: true };
  it("says what the limit is and offers the amount that would go through", () => {
    const e = explainRefusal(403, { error: "transfer_limit_exceeded", required_level: 2 }, { ...ctx, amount: "75000" });
    expect(e.title).toBe("Level 1 sends up to ₦50,000 at a time");
    expect(e.nothingMoved).toBe(true);
    expect(e.actions).toEqual([{ kind: "send", amount: "50000.00", label: "Send ₦50,000 instead" }, { kind: "upgrade", label: "Upgrade to level 2" }]);
  });
  it("works out what is left of the day", () => {
    const e = explainRefusal(403, { error: "daily_limit_exceeded", required_level: 2 }, { ...ctx, amount: "50000", sentToday: "280000" });
    expect(e.title).toBe("You have ₦20,000 left to send today");
    expect(e.actions[0]).toEqual({ kind: "send", amount: "20000.00", label: "Send ₦20,000 instead" });
  });
  it("offers no upgrade button when this page can't start one", () => {
    expect(explainRefusal(403, { error: "level_required", required_level: 2 }, { ...ctx, canUpgrade: false }).actions).toEqual([]);
  });
  it("shows the sum when there isn't enough money", () => {
    const e = explainRefusal(402, { error: "insufficient_funds" }, { ...ctx, amount: "20000", fee: "50", balance: "12000" });
    expect(e.body).toContain("₦20,050");
    expect(e.body).toContain("you have ₦12,000");
  });
  it("never says nothing was sent when the bank's answer was unclear", () => {
    const e = explainRefusal(502, { error: "provider_error", provider_status: 504 }, ctx);
    expect(e.nothingMoved).toBe(false);
    expect(e.body).not.toContain("Nothing was sent");
    expect(explainRefusal(502, { error: "provider_error", provider_status: 400, message: "Invalid account" }, ctx).nothingMoved).toBe(true);
  });
});

describe("what the page tells a customer", () => {
  const base = { balance: "10000", level: L(1), next: L(2), canUpgrade: true, sentToday: "0", month: { transfers: { count: 0, total: "0" }, bills: { count: 0, total: "0" } }, cards: [], payments: true, hasPin: true };
  it("asks for a PIN first when there is none", () => {
    expect(customerInsights({ ...base, hasPin: false })[0]).toMatchObject({ id: "pin", action: "set_pin" });
    expect(customerInsights({ ...base, payments: false, hasPin: false }).some((i) => i.id === "pin")).toBe(false);
  });
  it("warns near the daily limit with what is left", () => {
    const i = customerInsights({ ...base, sentToday: "250000" }).find((x) => x.id === "daily");
    expect(i?.title).toBe("₦50,000 left to send today");
    expect(i?.action).toBe("upgrade");
    expect(customerInsights({ ...base, sentToday: "100000" }).some((x) => x.id === "daily")).toBe(false);
  });
  it("says what the next level adds, from the real rules", () => {
    const up = customerInsights(base).find((x) => x.id === "upgrade");
    expect(up?.body).toBe("Verify once to send up to ₦1,000,000 a day and get a naira card and crypto.");
    expect(customerInsights({ ...base, canUpgrade: false }).some((x) => x.action === "upgrade")).toBe(false);
  });
  it("sums up the month only when something happened", () => {
    expect(customerInsights(base).some((x) => x.id === "month")).toBe(false);
    const m = customerInsights({ ...base, month: { transfers: { count: 2, total: "30000" }, bills: { count: 1, total: "2000" } } }).find((x) => x.id === "month");
    expect(m?.body).toBe("₦30,000 sent in 2 transfers and ₦2,000 on airtime and bills.");
  });
});

describe("what the dashboard tells a business", () => {
  const base = { levels: { 0: 0, 1: 0, 2: 0, 3: 0 }, week: [], lastWeek: [], pendingChecks: 0, exchangeFeeBps: 50, exchangeFeeCapBps: 500, hasSite: true, hasPayoutAccount: true, availableNgn: "0" };
  it("is silent when there is nothing to say", () => { expect(partnerInsights(base)).toEqual([]); });
  it("compares this week with the last and names the best product", () => {
    const out = partnerInsights({ ...base, week: [{ kind: "bank_transfer", currency: "ngn", partner_share: "3000", count: 100 }, { kind: "vas_airtime", currency: "ngn", partner_share: "1000", count: 50 }], lastWeek: [{ kind: "bank_transfer", currency: "ngn", partner_share: "2000", count: 60 }] });
    expect(out[0]).toEqual({ id: "earnings", title: "You earned ₦4,000 in the last 7 days", body: "100% more than the week before. Most came from transfers." });
  });
  it("points out an exchange fee left at zero and customers stuck on level 1", () => {
    const out = partnerInsights({ ...base, exchangeFeeBps: 0, levels: { 0: 1, 1: 38, 2: 4, 3: 0 } });
    expect(out.map((i) => i.id)).toEqual(["level1", "exchange-fee"]);
    expect(out[0]!.title).toBe("38 of your 43 customers are still on level 1");
    expect(out[1]!.body).toContain("up to 5%");
  });
});
