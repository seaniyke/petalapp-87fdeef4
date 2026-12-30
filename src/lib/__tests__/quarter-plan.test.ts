import { describe, expect, it } from "vitest";
import { PATH_WORDS, cleanParts, maySwitchPath, ownWords, planFromBrief, plansItself, shows, startPathOf } from "@/lib/quarter-plan";
import { customerCapabilities, slugFromName } from "@/server/rails/bank";

describe("what a business's customers see", () => {
  it("switches on only what the owner's words name", () => {
    expect(planFromBrief("A crypto app for traders in Lagos").parts).toEqual(["crypto"]);
    expect(planFromBrief("Remittance for Nigerians abroad").parts).toEqual(["dollars"]);
    expect(planFromBrief("A savings group for market women").parts).toEqual([]);
  });
  it("gives a whole bank every part", () => {
    expect(planFromBrief("I want to launch a neobank for students").parts).toEqual(["cards", "crypto", "dollars"]);
  });
  it("knows someone adding money to a product they already have", () => {
    expect(planFromBrief("I run a clinic and want to add payments to my app").kind).toBe("existing");
    expect(planFromBrief("A new fintech for freelancers").kind).toBe("new");
  });
  it("never plans over a working bank or an earlier choice", () => {
    expect(plansItself({ status: "testing", brief: null, parts: null })).toBe(true);
    expect(plansItself({ status: "active", brief: null, parts: null })).toBe(false);
    expect(plansItself({ status: "testing", brief: "A crypto app", parts: null })).toBe(false);
    expect(plansItself({ status: "testing", brief: null, parts: ["cards"] })).toBe(false);
  });
  it("treats no saved choice as everything", () => {
    expect(cleanParts(null)).toBeNull();
    expect(cleanParts(["cards", "crypto", "dollars"])).toBeNull();
    expect(cleanParts(["crypto", "nonsense"])).toEqual(["crypto"]);
    expect(shows(null, "crypto")).toBe(true);
    expect(shows(["cards"], "crypto")).toBe(false);
  });
  it("keeps a switched off part out of a customer's bank", () => {
    expect(customerCapabilities({ parts: ["cards"] })).toEqual(["identity", "account", "cards", "payments"]);
    expect(customerCapabilities({ parts: [] })).toEqual(["identity", "account", "payments"]);
    expect(customerCapabilities({ parts: null })).toEqual(["identity", "account", "cards", "payments", "crypto", "usd"]);
  });
  it("makes a short name for a bank from the business name", () => {
    expect(slugFromName("Monex Pay & Co.")).toBe("monex-pay-co");
    expect(slugFromName("!!")).toBeNull();
    expect(slugFromName("Bank")).toBeNull();
  });
});

describe("the path a business is on", () => {
  const none = { saved: null, brief: null, parts: null, connected: false };
  it("keeps the path the business chose, whatever else it has", () => {
    expect(startPathOf({ saved: "launch", brief: "Add wallets to my app", parts: ["cards"], connected: true })).toBe("launch");
    expect(startPathOf({ ...none, saved: "embed" })).toBe("embed");
  });
  it("works it out for a business that never chose", () => {
    expect(startPathOf(none)).toBe("launch");
    expect(startPathOf({ ...none, brief: PATH_WORDS.launch.idea })).toBe("launch");
    expect(startPathOf({ ...none, brief: "A savings club for market traders" })).toBe("build");
    expect(startPathOf({ ...none, brief: "Add payments to my app" })).toBe("embed");
    expect(startPathOf({ ...none, parts: ["cards"] })).toBe("embed");
    expect(startPathOf({ ...none, connected: true })).toBe("embed");
    expect(startPathOf({ ...none, saved: "anything" })).toBe("launch");
  });
  it("never takes a path's stock sentence for the business's own idea", () => {
    expect(ownWords(PATH_WORDS.build.idea)).toBeNull();
    expect(ownWords(` ${PATH_WORDS.launch.idea} `)).toBeNull();
    expect(ownWords(null)).toBeNull();
    expect(ownWords(" A savings club for market traders ")).toBe("A savings club for market traders");
    // The stock sentence still places a business that never saved a path.
    expect(startPathOf({ ...none, brief: PATH_WORDS.build.idea })).toBe("build");
    expect(startPathOf({ ...none, brief: PATH_WORDS.embed.idea })).toBe("embed");
  });
  it("may be switched only while the business is testing", () => {
    expect(maySwitchPath("testing")).toBe(true);
    expect(maySwitchPath("active")).toBe(false);
    expect(maySwitchPath("suspended")).toBe(false);
  });
});

describe("connection progress for a business adding Quarter to its product", () => {
  const key = (over: Partial<{ revoked: boolean; last_used_at: string | null }> = {}) => ({ revoked: false, last_used_at: null, ...over });
  it("ticks nothing before a working key exists", async () => {
    const { connectionOf } = await import("@/lib/quarter-plan");
    expect(connectionOf({ keys: [], webhook_url: null, embed_origins: [] })).toBe("none");
    expect(connectionOf({ keys: [key({ revoked: true })], webhook_url: null, embed_origins: [] })).toBe("none");
  });
  it("says a key was made, and connected only once it was used or a server or website is set", async () => {
    const { connectionOf } = await import("@/lib/quarter-plan");
    expect(connectionOf({ keys: [key()], webhook_url: null, embed_origins: [] })).toBe("key");
    expect(connectionOf({ keys: [key({ last_used_at: "2026-12-29T10:00:00Z" })], webhook_url: null, embed_origins: [] })).toBe("connected");
    expect(connectionOf({ keys: [], webhook_url: "https://api.example.com/q", embed_origins: [] })).toBe("connected");
    expect(connectionOf({ keys: [], webhook_url: null, embed_origins: ["https://app.example.com"] })).toBe("connected");
  });
  it("names the services in one line", async () => {
    const { servicesLine } = await import("@/lib/quarter-plan");
    expect(servicesLine(null)).toBe("Everything is on");
    expect(servicesLine([])).toBe("Accounts, transfers and bills");
    expect(servicesLine(["cards"])).toBe("Accounts, transfers, bills, cards");
  });
});

describe("dashboard menu visibility by business stage", () => {
  it("hides operational menus for a Build business until its web app is ready or live", async () => {
    const { dashboardMenusFor } = await import("@/lib/quarter-plan");
    expect(dashboardMenusFor({ status: "testing", path: "build", productReady: false })).toBe("home_only");
    expect(dashboardMenusFor({ status: "testing", path: "build", productReady: true })).toBe("full");
    expect(dashboardMenusFor({ status: "active", path: "build", productReady: false })).toBe("full");
  });
  it("keeps Launch focused on Home while testing, and gives Embed Home plus Connect", async () => {
    const { dashboardMenusFor } = await import("@/lib/quarter-plan");
    expect(dashboardMenusFor({ status: "testing", path: "launch", productReady: false })).toBe("home_only");
    expect(dashboardMenusFor({ status: "active", path: "launch", productReady: false })).toBe("full");
    expect(dashboardMenusFor({ status: "testing", path: "embed", productReady: false })).toBe("embed_setup");
    expect(dashboardMenusFor({ status: "active", path: "embed", productReady: false })).toBe("full");
  });
});
