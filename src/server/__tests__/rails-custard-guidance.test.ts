import { describe, expect, it } from "vitest";
import { COFOUNDER_TOOLS, GUIDANCE, RECEPTION, VOICE_ALLOWANCE, actionsBody, guidanceBody, knowledgeMatches, receptionBody } from "../rails/custard-guidance";
import { rewardsFigures } from "@/lib/quarter-report";
import { FIGURES, LANDING_TARGETS, PARTNER_TABS, PARTNER_TAB_MEANS, landsOn, tabsOpenFor } from "@/lib/guide-bridge";
import { parseRequest, BRIDGE } from "@/lib/guide-bridge";

describe("what Quarter sends each business's co-founder", () => {
  it("keeps the business's own entries and rewrites only Quarter's own, for the co-founder only", () => {
    const body = guidanceBody({ ok: true, items: [
      { key: "customer-not-offered", title: "Not available", content: "x", category: "service", internal: false, synced_at: "t" },
      { key: "get-paid", title: "old", content: "old", internal: true },
    ] });
    expect(body?.items.map((i) => i["key"])).toEqual(["customer-not-offered", ...GUIDANCE.map((g) => g.key)]);
    expect(body?.items[0]).toEqual({ key: "customer-not-offered", title: "Not available", content: "x", category: "service", internal: false });
    expect(body?.items.slice(1).every((i) => i["internal"] === true)).toBe(true);
    expect(body?.items.find((i) => i["key"] === "get-paid")?.["content"]).not.toBe("old");
  });
  it("sends nothing when the business's entries could not be read", () => {
    expect(guidanceBody(null)).toBeNull();
    expect(guidanceBody({ ok: false, items: [] })).toBeNull();
    expect(guidanceBody({ ok: true, items: [{ key: "a" }] })).toBeNull();
  });
  it("requires all saved and preserved entries to read back in full, co-founder only", () => {
    const body = guidanceBody({ ok: true, items: [{ key: "business", title: "Own facts", content: "Keep these", internal: false }] })!;
    expect(knowledgeMatches({ ok: true, items: [...body.items].reverse() }, body)).toBe(true);
    expect(knowledgeMatches({ ok: true, items: body.items.slice(0, -1) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: true, items: body.items.map((i) => ({ ...i, content: String(i["content"]).slice(0, 20) })) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: true, items: body.items.map((i) => ({ ...i, internal: false })) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: true, items: body.items.map((i) => ({ ...i, key: "duplicate" })) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: false, items: body.items }, body)).toBe(false);
  });
  it("offers only tabs the dashboard accepts, Get paid among them", () => {
    const tabs = COFOUNDER_TOOLS.find((t) => t.name === "quarter_partner_action")?.parameters.properties["tab"]?.enum ?? [];
    expect(tabs).toContain("get_paid");
    for (const tab of tabs) {
      const r = parseRequest({ type: BRIDGE.action, tool: "quarter_partner_action", request_id: "xa_m3x9k2ab", parameters: { tab } }, "partner_dashboard");
      expect(r.ok).toBe(true);
    }
  });
  it("never replaces a list holding an action Quarter does not know", () => {
    expect(actionsBody({ ok: true, actions: [{ name: "quarter_partner_action" }, { name: "something_else" }] })).toBeNull();
    expect(actionsBody({ ok: true, actions: [] })?.tools).toHaveLength(6);
    expect(JSON.stringify(actionsBody({ ok: true, actions: [] }))).not.toContain("integer");
  });
});

const all = (list: readonly { content: string }[]) => list.map((g) => g.content).join("\n");

describe("what the co-founder knows about rewards, keys and prices (owner, 30 Dec 2026)", () => {
  const words = all(GUIDANCE);
  it("covers cashback, referrals, the pool and its 1% deposit fee", () => {
    for (const w of ["Cashback", "Referrals", "Promo codes", "streak", "Rewards Pool", "Quarter keeps 1%", "never for signing up", "crypto buys/sales"]) expect(words).toContain(w);
  });
  it("covers key controls and the prices a founder is asked about", () => {
    for (const w of ["Launch and Build need none", "read-only first", "daily sending limit", "first $20 of credit", "from $199.99", "airtime (from ₦100)"]) expect(words).toContain(w);
  });
  it("says company accounts for customers are not offered yet", () => { expect(words).toContain("company accounts for customers are not offered yet"); });
  it("never leaves a founder without the next step", () => {
    for (const w of ["tap Build my product on Home", "building and testing are free", "never stop at a top-up", "say what is saved and the next tap"]) expect(words).toContain(w);
    expect(words).not.toContain("Build my website");
  });
  it("fits what can be said aloud, and names no provider", () => {
    for (const list of [GUIDANCE, RECEPTION]) {
      expect(list.reduce((n, g) => n + g.content.length, 0)).toBeLessThanOrEqual(VOICE_ALLOWANCE);
      expect(all(list)).not.toMatch(/safe ?haven|quidax|sudo|maplerad|didit|hashit/i);
    }
  });
  it("never answers commission, a fee or a price with Rewards (owner, 30 Dec 2026)", () => {
    const open = COFOUNDER_TOOLS.find((t) => t.name === "quarter_partner_action")!;
    expect(open.parameters.properties["tab"]?.enum).toEqual(expect.arrayContaining(["prices", "earnings", "credit", "team"]));
    expect(open.description).toContain("prices: what the business charges and keeps on each service: its commission, fee, markup or price");
    expect(open.description).toContain("rewards: only what the business gives its customers");
    expect(open.description).toContain("A plan, an idea or a statement about the business is never a request");
    expect(open.description).toContain("never open a different screen instead");
    for (const tab of PARTNER_TABS) expect(open.description).toContain(`${tab}: ${PARTNER_TAB_MEANS[tab]}`);
    // Only the screen for prices may be described with these words.
    for (const tab of PARTNER_TABS) if (tab !== "prices") expect(PARTNER_TAB_MEANS[tab]).not.toMatch(/commission|fee|markup|charges/i);
    expect(all(GUIDANCE)).toContain("Commission, fee, markup or price = what the business charges: Set up, Prices, never Rewards");
    expect(all(GUIDANCE)).toContain("While shaping, open no tab: fees and commission go in the brief");
    expect(all(RECEPTION)).toContain("Commission, fee or price is Set up, Prices, never Rewards");
  });
  it("opens only the screens an owner's own menu shows at its stage", () => {
    expect(tabsOpenFor("home_only", "build")).toEqual(["overview"]);
    expect(tabsOpenFor("home_only", "launch")).toEqual(["overview", "services", "go_live"]);
    expect(tabsOpenFor("embed_setup", "embed")).toEqual(["overview", "customers", "services", "integration", "go_live"]);
    expect(tabsOpenFor("full", "build")).toEqual(PARTNER_TABS);
    for (const [menus, path] of [["home_only", "build"], ["home_only", "launch"], ["embed_setup", "embed"]] as const) expect(tabsOpenFor(menus, path)).not.toContain("rewards");
  });
  it("holds every kind of request to the same stage rule, not only tabs", () => {
    expect(landsOn("partner_report", { report: "rewards" })).toBe("rewards");
    expect(landsOn("partner_report", { report: "earnings" })).toBe("earnings");
    expect(landsOn("partner_report", { report: "payments", query: "Ada" })).toBe("customers");
    expect(landsOn("partner_change", { change: "update_fee" })).toBe("prices");
    expect(landsOn("partner_change", { change: "request_payout" })).toBe("payouts");
    expect(landsOn("partner_step", { step: "copy_key" })).toBe("integration");
    expect(landsOn("studio_build", {})).toBe("overview");
    const shaping = tabsOpenFor("home_only", "build");
    for (const [tool, p] of [["partner_report", { report: "rewards" }], ["partner_report", { report: "earnings" }], ["partner_change", { change: "update_fee" }], ["partner_step", { step: "copy_key" }]] as const) expect(shaping).not.toContain(landsOn(tool, p));
    expect(COFOUNDER_TOOLS.find((t) => t.name === "partner_report")?.description).toContain("its commission included, is earnings; rewards is only what it gave customers");
  });
  it("can open Rewards and Services and read the rewards report", () => {
    const tabs = COFOUNDER_TOOLS.find((t) => t.name === "quarter_partner_action")?.parameters.properties["tab"]?.enum ?? [];
    expect(tabs).toEqual(expect.arrayContaining(["rewards", "services"]));
    expect(COFOUNDER_TOOLS.find((t) => t.name === "partner_report")?.parameters.properties["report"]?.enum).toContain("rewards");
    expect(parseRequest({ type: BRIDGE.action, tool: "partner_report", request_id: "xa_m3x9k2ab", parameters: { report: "rewards" } }, "partner_dashboard").ok).toBe(true);
  });
  it("tells the rewards figures in naira, with each switch, using only fields that may leave the page", () => {
    const f = rewardsFigures({
      program: { enabled: true, cashback: { on: true, rules: {} }, referral: { on: false, referrer: "500", friend: "500", min_level: 1, min_payment: "1000", hold_hours: 24, monthly_limit: 20 }, min_redeem: "100", low_alert: "2000", auto_fund_pct: 0 },
      pool: { balance: "99000.00", funded: "100000.00", given: "1000.00" }, low: false, promos: [],
      stats: { cashback: "600.00", referral: "400.00", promo: "0.00", moved: "0.00", fee_paid: "1000.00", from_earnings: "0.00", customers: 3, invited: 2, joined: 1 },
    });
    expect(f).toMatchObject({ pool: "99000.00", given: "1000.00", cashback: "on", referrals: "off", cashback_given: "600.00", referral_given: "400.00", invited: 2, joined: 1 });
    for (const k of Object.keys(f)) expect(FIGURES as readonly string[]).toContain(k);
  });
});

describe("Quarter's receptionist on the public pages (owner, 30 Dec 2026)", () => {
  const words = all(RECEPTION);
  it("gives the from prices honestly and no other", () => {
    expect(words).toContain("from $199.99");
    expect(words).toContain("first $20 of credit");
    expect(words).toContain("Give only these prices");
    expect(words.match(/[$₦]\s?[\d,.]+/g)?.map((p) => p.replace(/[.,]$/, "")).sort()).toEqual(["$199.99", "$199.99", "$20", "$20", "₦100"].sort());
  });
  it("knows rewards, the three ways and never names who is behind Quarter", () => {
    for (const w of ["Launch", "Build", "Embed", "Cashback", "Referrals", "Never name or confirm any bank"]) expect(words).toContain(w);
  });
  it("is told only the places the page can really show", () => {
    const page = RECEPTION.find((g) => g.key === "quarter-page")!.content;
    for (const t of LANDING_TARGETS.filter((t) => t !== "dashboard")) {
      expect(page).toContain(t);
      expect(parseRequest({ type: BRIDGE.action, tool: "quarter_navigate", request_id: "rq_m3x9k2ab", parameters: { target: t } }, "landing").ok).toBe(true);
    }
  });
  it("is public, and keeps entries Quarter does not own", () => {
    const body = receptionBody({ ok: true, items: [{ key: "someone-elses", title: "T", content: "C", internal: true }, { key: "get-paid", title: "old", content: "old", internal: false }] });
    expect(body?.items.map((i) => i["key"])).toEqual(["someone-elses", ...RECEPTION.map((g) => g.key)]);
    expect(body?.items.slice(1).every((i) => i["internal"] === false)).toBe(true);
    expect(receptionBody({ ok: false })).toBeNull();
  });
});

describe("everything Quarter can power is a yes (owner, 30 Dec 2026)", () => {
  it("tells the co-founder and Quarter's own staff that thrift and contributions can be built, and how", () => {
    for (const list of [GUIDANCE, RECEPTION]) {
      const uses = list.find((g) => g.key === "quarter-uses")!.content;
      for (const w of ["Thrift", "ajo", "esusu", "cooperatives", "payment link", "streak"]) expect(uses).toContain(w);
      expect(uses).toMatch(/^Say yes to any/);
      // What is not built is said as it is, never as a refusal of the business.
      expect(uses).toMatch(/pooled or locked/);
      const no = list.find((g) => g.key === "not-offered")!.content;
      expect(no).toContain("interest on savings");
      expect(no).not.toMatch(/savings interest|thrift,|, saving,/i);
      expect(no).toContain("Saving and thrift themselves are supported");
    }
  });
  it("tells Quarter's support only requests the dashboard really accepts", () => {
    const desk = RECEPTION.find((g) => g.key === "quarter-dashboard")!.content;
    expect(desk).toContain("not sales");
    // "partner_dashboard" is the name of the place, not a request.
    const named = (desk.match(/\b(?:quarter|partner)_[a-z_]+/g) ?? []).filter((w) => w !== "partner_dashboard");
    expect(named.length).toBeGreaterThanOrEqual(3);
    for (const tool of named) expect(COFOUNDER_TOOLS.map((t) => t.name)).toContain(tool);
  });
});
