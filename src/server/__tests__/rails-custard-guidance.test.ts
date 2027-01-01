import { describe, expect, it } from "vitest";
import { ACTION_LIMITS, COFOUNDER_TOOLS, GUIDANCE, GUIDANCE_VERSION, PLAIN_TABS, RECEPTION, RECEPTION_ALLOWANCE, VOICE_ALLOWANCE, actionsBody, guidanceBody, knowledgeMatches, receptionBody, spokenSize } from "../rails/custard-guidance";
import { ASK_MAX, ASK_MIN, DESK_PARTS, askWords, changeBar, productStanding, undoBar, type DeskFacts } from "@/lib/quarter-product-desk";
import { CHANGE_MAX, CHANGE_MIN } from "../rails/product";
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
    expect(actionsBody({ ok: true, actions: [] })?.tools).toHaveLength(9);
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
  it("fits the co-founder's share on a live call, counted as Custard AI counts it, and names no provider", () => {
    expect(VOICE_ALLOWANCE).toBe(8000);
    expect(spokenSize(GUIDANCE)).toBeLessThanOrEqual(VOICE_ALLOWANCE);
    expect(spokenSize([{ key: "k", title: "Ab", content: "one\n two" }])).toBe("- Ab: one two".length + 1);
    for (const list of [GUIDANCE, RECEPTION]) expect(all(list)).not.toMatch(/safe ?haven|quidax|sudo|maplerad|didit|hashit/i);
  });
  it("keeps Quarter's own staff within their room", () => {
    expect(RECEPTION_ALLOWANCE).toBe(8000);
    expect(spokenSize(RECEPTION)).toBeLessThanOrEqual(RECEPTION_ALLOWANCE);
  });
  it("never answers commission, a fee or a price with Rewards (owner, 30 Dec 2026)", () => {
    const open = COFOUNDER_TOOLS.find((t) => t.name === "quarter_partner_action")!;
    expect(open.parameters.properties["tab"]?.enum).toEqual(expect.arrayContaining(["prices", "earnings", "credit", "team"]));
    // The action says when to open a screen; what each screen means is in the guidance, where none of it is cut.
    expect(open.description).toContain("What the business charges or keeps is prices, never rewards");
    expect(open.description).toContain("A plan, an idea or a statement about the business is never a request");
    expect(open.description).toContain("never open a different screen instead");
    const screens = GUIDANCE.find((g) => g.key === "quarter-screens")!.content;
    expect(screens).toContain("prices: what the business charges and keeps on each service: its commission, fee, markup or price");
    expect(screens).toContain("rewards: only what the business gives its customers");
    for (const tab of PARTNER_TABS) if (!PLAIN_TABS.includes(tab)) expect(screens).toContain(`${tab}: ${PARTNER_TAB_MEANS[tab]}`);
    for (const tab of PLAIN_TABS) expect(PARTNER_TABS as readonly string[]).toContain(tab);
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
    expect(words.match(/[$₦]\s?[\d,.]+/g)?.map((p) => p.replace(/[.,]$/, "")).sort()).toEqual(["$199.99", "$199.99", "$20", "$299.99", "$699.99", "₦100"].sort());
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

describe("the co-founder's controls over a built product (owner, 1 Jan 2027)", () => {
  const ask = (tool: string, parameters: unknown = {}) => parseRequest({ type: BRIDGE.action, tool, request_id: "xa_m3x9k2ab", parameters }, "partner_dashboard");
  const tools = Object.fromEntries(COFOUNDER_TOOLS.map((t) => [t.name, t]));
  const ready: DeskFacts = { product: { state: "ready", url: "https://a.example", trial: { state: "running" } }, change: { latest: null, can_undo: false, left: 10 } };

  it("sends only words Custard AI keeps whole", () => {
    expect(COFOUNDER_TOOLS.length).toBeLessThanOrEqual(ACTION_LIMITS.actions);
    for (const t of COFOUNDER_TOOLS) {
      expect(t.name).toMatch(/^[a-z][a-z0-9_]{1,40}$/);
      expect(t.description.length, t.name).toBeLessThanOrEqual(ACTION_LIMITS.description);
      const fields = Object.entries(t.parameters.properties);
      expect(fields.length).toBeLessThanOrEqual(ACTION_LIMITS.fields);
      for (const [key, field] of fields) {
        expect(field.description.length, `${t.name}.${key}`).toBeLessThanOrEqual(ACTION_LIMITS.field);
        expect(field.enum?.length ?? 0).toBeLessThanOrEqual(ACTION_LIMITS.options);
        for (const o of field.enum ?? []) expect(o.length).toBeLessThanOrEqual(ACTION_LIMITS.option);
        expect(field.maxLength ?? 0).toBeLessThanOrEqual(ACTION_LIMITS.text);
      }
    }
  });
  it("offers a change, an undo and the product's standing, each accepted by the dashboard", () => {
    for (const name of ["product_change", "product_undo", "product_status"]) expect(tools[name]).toBeDefined();
    expect(ask("product_change", { words: "Make the first picture warmer" }).ok).toBe(true);
    expect(ask("product_change", {})).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(ask("product_undo").ok).toBe(true);
    expect(ask("product_status").ok).toBe(true);
    // The owner's words may be as long as the change box takes; Custard AI is told so, or it cuts them at 120.
    expect(tools["product_change"]!.parameters.properties["words"]?.maxLength).toBe(ASK_MAX);
    expect([ASK_MIN, ASK_MAX]).toEqual([CHANGE_MIN, CHANGE_MAX]);
    for (const name of ["product_change", "product_undo", "product_status"]) expect(landsOn(name, {})).toBe("overview");
    expect(tabsOpenFor("home_only", "build")).toContain("overview");
  });
  it("only ever suggests: the owner confirms, and a build is never an edit", () => {
    expect(tools["product_change"]!.description).toContain("for the owner to confirm");
    expect(tools["product_change"]!.description).toContain("Never say it is made before Quarter reports it");
    expect(tools["product_undo"]!.description).toContain("nothing is undone before that");
    expect(tools["product_status"]!.description).toContain("Read only");
    expect(tools["studio_build"]!.description).toContain("to change a finished one use product_change");
  });
  it("may suggest savings, Akawo, cashback and referrals beside the first four, and open the app's look", () => {
    expect(tools["studio_part"]!.parameters.properties["part"]?.enum).toEqual(DESK_PARTS);
    for (const part of ["savings", "akawo", "cashback", "referrals", "cards", "helper"]) expect(ask("studio_part", { part, state: "on" }).ok).toBe(true);
    expect(ask("studio_part", { part: "thrift", state: "on" })).toMatchObject({ ok: false });
    expect(ask("partner_step", { step: "open_app_look" }).ok).toBe(true);
    expect(landsOn("partner_step", { step: "open_app_look" })).toBe("settings");
    expect(tabsOpenFor("home_only", "build")).not.toContain("settings");
  });
  it("is told its boundary in its own words", () => {
    const words = GUIDANCE.find((g) => g.key === "quarter-product-changes")!.content;
    for (const w of ["You shape only the website and the customer app", "Never an admin or back office", "Never sign-in, PIN, identity, money, card or savings screens", "never rebuilt", "you never change a product yourself", "The version online stays until the change passes", "Ten changes a day, free", "never guess"]) expect(words).toContain(w);
    for (const name of ["product_change", "product_undo", "product_status", "open_app_look", "studio_part"]) expect(words).toContain(name);
    expect(GUIDANCE_VERSION).toBeGreaterThanOrEqual(19);
  });
  it("says where a product stands only from its record", () => {
    expect(productStanding({ product: null, change: null }).value).toBe("No product has been built yet.");
    expect(productStanding({ product: { state: "building", url: null }, change: null }).value).toContain("not ready yet");
    expect(productStanding({ product: { state: "delayed", url: null }, change: null }).value).toContain("taking longer");
    expect(productStanding(ready)).toEqual({ value: "Ready and online. No change has been asked for yet.", note: "10 of 10 changes left today." });
    expect(productStanding({ ...ready, change: { latest: { state: "working", note: null }, can_undo: false, left: 9 } }).value).toContain("version online stays until it passes");
    expect(productStanding({ ...ready, change: { latest: { state: "done", note: null }, can_undo: true, left: 9 } }).value).toContain("can be undone");
    const kept = productStanding({ ...ready, change: { latest: { state: "kept", note: "x".repeat(400) }, can_undo: false, left: 9 } });
    expect(kept.value).toContain("was not made");
    // Longer than 120 characters would be dropped whole on its way to the assistant.
    for (const f of [ready, { ...ready, change: { latest: { state: "kept" as const, note: "y ".repeat(300) }, can_undo: false, left: 0 } }]) for (const v of Object.values(productStanding(f))) expect(v.length).toBeLessThanOrEqual(120);
    expect(kept.note?.length).toBeLessThanOrEqual(120);
  });
  it("never suggests a change or an undo that could not be made", () => {
    expect(changeBar(ready)).toBeNull();
    expect(changeBar({ product: null, change: null })).toBe("No product has been built yet.");
    expect(changeBar({ product: { state: "building", url: null }, change: null })).toContain("not ready yet");
    expect(changeBar({ ...ready, product: { state: "ready", url: "https://a.example", trial: { state: "expired" } } })).toContain("paused");
    expect(changeBar({ ...ready, change: null })).toContain("not open");
    expect(changeBar({ ...ready, change: { latest: { state: "working", note: null }, can_undo: false, left: 9 } })).toContain("already being made");
    expect(changeBar({ ...ready, change: { latest: null, can_undo: false, left: 0 } })).toContain("ten changes today");
    expect(undoBar(ready)).toBe("There is nothing to undo.");
    expect(undoBar({ ...ready, change: { latest: { state: "done", note: null }, can_undo: true, left: 9 } })).toBeNull();
    expect(undoBar({ ...ready, change: { latest: { state: "working", note: null }, can_undo: true, left: 9 } })).toContain("being made");
    expect(undoBar({ product: null, change: null })).toContain("no finished product");
    for (const f of [{ product: null, change: null }, { ...ready, change: null }]) for (const bar of [changeBar(f), undoBar(f)]) expect((bar ?? "").length).toBeLessThanOrEqual(120);
  });
  it("passes on the owner's words tidied, and nothing too short to act on", () => {
    expect(askWords("  Make the   headline shorter \n please ")).toBe("Make the headline shorter please");
    expect(askWords("short")).toBeNull();
    expect(askWords(42)).toBeNull();
    expect(askWords("a".repeat(900))?.length).toBe(ASK_MAX);
  });
});
