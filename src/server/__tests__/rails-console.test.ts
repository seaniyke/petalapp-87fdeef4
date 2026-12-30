import { describe, expect, it, vi } from "vitest";
import { AddBusinessInput, ConsoleSettingsInput, SignUpInput, claimableEmail, consoleBlockedOn, inviteEmail, isQuarterHost, publicConsolePartner, consoleRouteAllowed, customerSearchTerm, hostedOnlyHosts, mayCall, payoutNameMatches, personNameMatches, pickPartner, publicKey, safeWebhookUrl, settingsPatch, testRouteAllowed, verifiedOwnerName } from "../rails/console";
import { MAX_LOGO_BYTES, logoKind } from "../rails/hosted";

const seg = (p: string) => p.split("/").filter(Boolean);

describe("who may open which business", () => {
  const access = { admin: false, partners: [{ id: "a", name: "Monex", status: "active", role: "owner" as const }] };
  it("opens the person's own business by default", () => expect(pickPartner(access, null)).toBe("a"));
  it("never opens a business the person was not given", () => expect(pickPartner(access, "b")).toBeNull());
  it("opens nothing for someone with no business", () => expect(pickPartner({ admin: false, partners: [] }, null)).toBeNull());
});

describe("what the dashboard may do for a signed-in owner", () => {
  it("reads earnings, customers and cash-outs and may cash out and open a hosted page", () => {
    for (const [m, p] of [["GET", "/wallet"], ["GET", "/payouts"], ["POST", "/payouts"], ["GET", "/customers"], ["GET", "/customers/x"], ["POST", "/sessions"], ["GET", "/statement"], ["GET", "/cards/float"], ["POST", "/cards/float/topups"], ["GET", "/cards/float/topups/x"]] as const) expect(consoleRouteAllowed(m, seg(p))).toBe(true);
  });
  it("cannot send a customer's money, issue cards or reach owner-key routes", () => {
    for (const [m, p] of [["POST", "/transfers"], ["POST", "/customers"], ["POST", "/customers/x/cards"], ["POST", "/vas/airtime"], ["GET", "/admin/partners"], ["PUT", "/admin/fees/bank_transfer"], ["POST", "/collections"]] as const) expect(consoleRouteAllowed(m, seg(p))).toBe(false);
  });
});

describe("test mode until the owner approves", () => {
  it("lets active and test-mode businesses call, and nobody else", () => {
    expect(mayCall("active")).toBe(true); expect(mayCall("testing")).toBe(true);
    expect(mayCall("suspended")).toBe(false); expect(mayCall(undefined)).toBe(false);
  });
  it("answers only look-around routes in test mode", () => {
    for (const p of ["/wallet", "/fees", "/levels", "/customers", "/customers/x", "/transactions"]) expect(testRouteAllowed("GET", seg(p))).toBe(true);
  });
  it("refuses everything that reaches a bank, a card or money in test mode", () => {
    for (const [m, p] of [["POST", "/customers"], ["POST", "/payouts"], ["POST", "/sessions"], ["POST", "/transfers"], ["GET", "/customers/x/balance"], ["POST", "/customers/x/cards"], ["POST", "/collections"], ["POST", "/vas/airtime"], ["POST", "/identity/verify"], ["GET", "/customers/x/statement"]] as const) expect(testRouteAllowed(m, seg(p))).toBe(false);
  });
  it("takes a plain business name at sign-up", () => {
    expect(SignUpInput.safeParse({ name: "PayNaija Ltd." }).success).toBe(true);
    expect(SignUpInput.safeParse({ name: "x" }).success).toBe(false);
    expect(SignUpInput.safeParse({ name: "<script>" }).success).toBe(false);
  });
});

describe("page settings", () => {
  const base = { brand_color: "#006B68", support_agent_id: null, embed_origins: ["https://app.getmonex.app/"], webhook_url: "https://api.getmonex.app/hooks" };
  it("accepts banking only: no support agent", () => {
    const r = ConsoleSettingsInput.safeParse(base);
    expect(r.success).toBe(true);
    if (r.success) expect(settingsPatch(r.data)).toEqual({ brand_color: "#006b68", support_agent_id: null, embed_origins: ["https://app.getmonex.app"], webhook_url: "https://api.getmonex.app/hooks" });
  });
  it("refuses a website with a path, a non-https website and a bad colour", () => {
    expect(ConsoleSettingsInput.safeParse({ ...base, embed_origins: ["https://x.com/page"] }).success).toBe(false);
    expect(ConsoleSettingsInput.safeParse({ ...base, embed_origins: ["http://x.com"] }).success).toBe(false);
    expect(ConsoleSettingsInput.safeParse({ ...base, brand_color: "teal" }).success).toBe(false);
  });
  it("sends alerts only to a public https address", () => {
    expect(safeWebhookUrl("https://api.example.com/hook")).toBe("https://api.example.com/hook");
    for (const bad of ["http://api.example.com", "https://127.0.0.1/x", "https://localhost/x", "https://10.0.0.5/x", "https://user:pw@example.com", "https://db.internal/x", "https://[::1]/x", "https://intranet/x", "ftp://example.com"]) expect(safeWebhookUrl(bad)).toBeNull();
  });
});

describe("payout account name", () => {
  it("matches when the bank name carries the business name", () => {
    expect(payoutNameMatches("Monex", "MONEX TECHNOLOGIES LIMITED")).toBe(true);
    expect(payoutNameMatches("Custard AI Ltd", "CUSTARD AI LIMITED")).toBe(true);
  });
  it("does not match another holder, a partial word or an empty name", () => {
    expect(payoutNameMatches("Custard AI", "HASHIT APP LIMITED")).toBe(false);
    expect(payoutNameMatches("Monex", "MONEXA VENTURES")).toBe(false);
    expect(payoutNameMatches("Ltd", "ANYONE LTD")).toBe(false);
    expect(payoutNameMatches("Monex", null)).toBe(false);
  });
  it("also matches the owner's own name from their BVN check, whatever the order or middle name", () => {
    expect(personNameMatches("Ada Okafor", "OKAFOR ADA CHIDINMA")).toBe(true);
    expect(personNameMatches("Ada Okafor", "ADA OKAFOR")).toBe(true);
  });
  it("does not match on one name, another person or no confirmed name", () => {
    expect(personNameMatches("Ada Okafor", "ADA OKONKWO")).toBe(false);
    expect(personNameMatches("Ada", "ADA OKAFOR")).toBe(false);
    expect(personNameMatches(null, "ADA OKAFOR")).toBe(false);
    expect(personNameMatches("Ada Okafor", "ADAEZE OKAFORS LTD")).toBe(false);
  });
  it("keeps first and last name only from the BVN check, and nothing without both", () => {
    expect(verifiedOwnerName("ADA", "OKAFOR")).toBe("ADA OKAFOR");
    expect(verifiedOwnerName("ADA", null)).toBeNull();
    expect(verifiedOwnerName("", "OKAFOR")).toBeNull();
    expect(publicConsolePartner({ id: "a", name: "Monex", owner_verified_name: "ADA OKAFOR" }).owner_name).toBe("ADA OKAFOR");
    expect(publicConsolePartner({ id: "a", name: "Monex" }).owner_name).toBeNull();
  });
});

describe("small projections", () => {
  it("never lists the key itself", () => expect(Object.keys(publicKey({ id: "1", key_prefix: "rk_test_abcd", key_hash: "secret", mode: "test", created_at: "t" }))).not.toContain("key_hash"));
  it("drops characters that could change a customer search", () => expect(customerSearchTerm("ada%,email.eq.x)(")).toBe("adaemail.eq.x"));
});

describe("the dashboard stays on Quarter's own address", () => {
  const hosts = hostedOnlyHosts("https://embed.usequarter.com", "https://usequarter.com");
  it("is refused on the hosted-pages address", () => {
    expect(consoleBlockedOn("embed.usequarter.com", "/dashboard", hosts)).toBe(true);
    expect(consoleBlockedOn("embed.usequarter.com", "/admin/users", hosts)).toBe(true);
  });
  it("leaves hosted pages and Quarter's own address alone", () => {
    expect(consoleBlockedOn("embed.usequarter.com", "/embed/qs_abc", hosts)).toBe(false);
    expect(consoleBlockedOn("usequarter.com", "/dashboard", hosts)).toBe(false);
  });
  it("blocks nothing when both are the same address", () => expect(hostedOnlyHosts("https://usequarter.com", "https://usequarter.com")).toEqual([]));
});

describe("inviting a business owner by email", () => {
  it("stores the email trimmed and in lower case", () => expect(inviteEmail("  Ada@GetMonex.app ")).toBe("ada@getmonex.app"));
  it("refuses anything that is not one plain address", () => {
    for (const v of ["", "ada", "ada@", "a@b", "a b@c.com", "a@b.com,c@d.com", "<a@b.com>", null, 5]) expect(inviteEmail(v)).toBeNull();
  });
  it("links a business only for an email the sign-in service confirmed", () => {
    expect(claimableEmail({ email: "Ada@getmonex.app", email_confirmed_at: "2026-12-17T00:00:00Z" })).toBe("ada@getmonex.app");
    expect(claimableEmail({ email: "ada@getmonex.app", email_confirmed_at: null })).toBeNull();
    expect(claimableEmail({ email: "ada@getmonex.app" })).toBeNull();
    expect(claimableEmail(null)).toBeNull();
  });
  it("shows the waiting email only while nobody owns the business", () => {
    expect(publicConsolePartner({ id: "a", name: "Monex", owner_email: "ada@getmonex.app" }).invited_email).toBe("ada@getmonex.app");
    expect(publicConsolePartner({ id: "a", name: "Monex", owner_email: "ada@getmonex.app", owner_user_id: "u1" }).invited_email).toBeNull();
  });
});

describe("the platform owner adding a business", () => {
  it("accepts a name alone: no owner, no share, no short name", () => {
    expect(AddBusinessInput.parse({ name: "PayNaija" })).toEqual({ name: "PayNaija", owner_email: null, revenue_share_pct: null, site_slug: null });
  });
  it("refuses a bad email, a share over 100 and a short name that is not allowed", () => {
    expect(AddBusinessInput.safeParse({ name: "PayNaija", owner_email: "nope" }).success).toBe(false);
    expect(AddBusinessInput.safeParse({ name: "PayNaija", revenue_share_pct: 101 }).success).toBe(false);
    expect(AddBusinessInput.safeParse({ name: "PayNaija", site_slug: "a" }).success).toBe(false);
  });
});

describe("Quarter's own address", () => {
  it("is usequarter.com and names under it, and nothing else", () => {
    for (const h of ["usequarter.com", "www.usequarter.com", "dashboard.usequarter.com", "USEQUARTER.com:443"]) expect(isQuarterHost(h)).toBe(true);
    for (const h of ["notusequarter.com", "usequarter.com.evil.io", "api.custardai.dev", "banking.getmonex.app", "localhost"]) expect(isQuarterHost(h)).toBe(false);
  });
});

describe("a business's logo", () => {
  const bytes = (...b: number[]) => { const u = new Uint8Array(64); u.set(b); return u; };
  const text = (s: string) => new TextEncoder().encode(s.padEnd(64, " "));
  it("takes PNG, JPEG and WebP pictures, judged by their contents", () => {
    expect(logoKind(bytes(0x89, 0x50, 0x4e, 0x47))).toBe("png");
    expect(logoKind(bytes(0xff, 0xd8, 0xff))).toBe("jpg");
    expect(logoKind(bytes(0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50))).toBe("webp");
  });
  it("refuses anything else, every drawing (it can carry code), and a file over 1 MB", () => {
    expect(logoKind(text("%PDF-1.7 not a picture"))).toBeNull();
    expect(logoKind(text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toBeNull();
    expect(logoKind(text('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h4v4z"/></svg>'))).toBeNull();
    const big = new Uint8Array(MAX_LOGO_BYTES + 1); big.set([0x89, 0x50, 0x4e, 0x47]);
    expect(logoKind(big)).toBeNull();
  });
  it("shows only a logo saved in Quarter's own storage for that upload", () => {
    const ok = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/petal-images/quarter/0c619308-f625-4ceb-9fa3-b3173d524aff/logo-0123456789abcdef.png";
    expect(publicConsolePartner({ id: "a", name: "Monex", logo_url: ok }).logo_url).toBe(ok);
    for (const bad of ["https://evil.example/logo.png", "javascript:alert(1)", ok.replace("petal-images/quarter", "project-builds/x"), `${ok}?x=1`, null]) expect(publicConsolePartner({ id: "a", name: "Monex", logo_url: bad }).logo_url).toBeNull();
  });
});

describe("the short name of a domain record", () => {
  it("is the part before the domain", async () => {
    const { recordName } = await import("@/lib/quarter-address");
    expect(recordName("banking.getmonex.app")).toBe("banking");
    expect(recordName("pay.eu.example.com")).toBe("pay.eu");
    expect(recordName("getmonex.app")).toBeNull();
    expect(recordName(null)).toBeNull();
  });
});

describe("a change to only the bank's name or address", () => {
  it("carries just the part that changed and refuses a bad address", async () => {
    const { BankAddressInput } = await import("../rails/console");
    expect(BankAddressInput.parse({ site_host: "banking.getmonex.app" })).toEqual({ site_host: "banking.getmonex.app" });
    expect(BankAddressInput.parse({ site_slug: "monex" })).toEqual({ site_slug: "monex" });
    expect(BankAddressInput.safeParse({ site_host: "not an address" }).success).toBe(false);
  });
});

// A failed read is never evidence that this owner needs to register again.
describe("business lookup recovery", () => {
  it("does not turn an access-check failure into an empty account", async () => {
    const { consoleAccess } = await import("../rails/console.server");
    const from = vi.fn();
    await expect(consoleAccess({ rpc: async () => ({ error: { message: "unavailable" } }), from }, "owner")).rejects.toThrow("check your business access");
    expect(from).not.toHaveBeenCalled();
  });
  it("does not turn a failed business list into setup", async () => {
    const { consoleAccess } = await import("../rails/console.server");
    const q: any = { select: () => q, order: () => q, limit: () => q, eq: async () => ({ data: null, error: { message: "unavailable" } }) };
    await expect(consoleAccess({ rpc: async () => ({ data: false }), from: () => q }, "owner")).rejects.toThrow("load your businesses");
  });
  it("does not turn a failed existing business read into setup", async () => {
    const { consolePartner } = await import("../rails/console.server");
    const q: any = { select: () => q, order: () => q, limit: () => q, eq: async () => ({ data: [{ id: "owned", name: "Existing", status: "testing" }], error: null }) };
    const detail: any = { select: () => detail, eq: () => detail, maybeSingle: async () => ({ data: null, error: { message: "unavailable" } }) };
    const sb = { rpc: async () => ({ data: false }), from: vi.fn().mockReturnValueOnce(q).mockReturnValueOnce({ select: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) }).mockReturnValueOnce(detail) };
    await expect(consolePartner(sb, "owner", null)).rejects.toThrow("open your business");
  });
});

describe("a business's own domain name", () => {
  it("is one address for a business with no built website", async () => {
    const { domainPlan } = await import("../rails/bank");
    expect(domainPlan("banking.getmonex.app", false)).toEqual({ app: "banking.getmonex.app", web: null });
    expect(domainPlan("not an address", false)).toBeNull();
  });
  it("is a website on the name and the app on app. in front, for a business with a built website", async () => {
    const { domainPlan } = await import("../rails/bank");
    expect(domainPlan("queenssavers.ng", true)).toEqual({ web: "queenssavers.ng", app: "app.queenssavers.ng" });
    expect(domainPlan("https://QueensSavers.com.ng/", true)).toEqual({ web: "queenssavers.com.ng", app: "app.queenssavers.com.ng" });
    // Typing either half names the same pair.
    expect(domainPlan("app.queenssavers.ng", true)).toEqual({ web: "queenssavers.ng", app: "app.queenssavers.ng" });
    expect(domainPlan("www.queenssavers.ng", true)).toEqual({ web: "www.queenssavers.ng", app: "app.queenssavers.ng" });
    // A domain that is itself called "app" keeps its name as the website.
    expect(domainPlan("app.ng", true)).toEqual({ web: "app.ng", app: "app.app.ng" });
    expect(domainPlan("usequarter.com", true)).toBeNull();
  });
  it("takes the address the edge router names only on Quarter's own addresses, and only a plain business address", async () => {
    const { servedHost } = await import("../rails/bank");
    expect(servedHost("petalapp.lovable.app", "app.queenssavers.ng")).toBe("app.queenssavers.ng");
    expect(servedHost("usequarter.com", "App.QueensSavers.ng:443, proxy.internal")).toBe("app.queenssavers.ng");
    expect(servedHost("usequarter.com", null)).toBe("usequarter.com");
    expect(servedHost("usequarter.com", "usequarter.com")).toBe("usequarter.com");
    expect(servedHost("usequarter.com", "dashboard.usequarter.com")).toBe("usequarter.com");
    expect(servedHost("usequarter.com", "10.0.0.1")).toBe("usequarter.com");
    // One business's address never stands in for another's.
    expect(servedHost("app.other.ng", "app.queenssavers.ng")).toBe("app.other.ng");
  });
  it("sends a short link to the app only once the app's own address is live beside a website", async () => {
    const { movedTo } = await import("../rails/bank");
    const pair = { site_host: "app.queenssavers.ng", site_host_status: "active", web_host: "queenssavers.ng" };
    expect(movedTo(pair, "usequarter.com")).toBe("https://app.queenssavers.ng/bank");
    expect(movedTo({ ...pair, site_host_status: "waiting" }, "usequarter.com")).toBeNull();
    expect(movedTo({ ...pair, web_host: null }, "usequarter.com")).toBeNull();
    expect(movedTo(pair, "app.queenssavers.ng")).toBeNull();
    expect(movedTo({ site_host: null }, "usequarter.com")).toBeNull();
  });
  it("asks for the record each address can take", async () => {
    const { domainRecord, recordName } = await import("@/lib/quarter-address");
    expect(domainRecord("app.queenssavers.ng")).toEqual({ host: "app.queenssavers.ng", type: "CNAME", short: "app", root: false });
    expect(domainRecord("queenssavers.ng")).toEqual({ host: "queenssavers.ng", type: "ALIAS", short: "@", root: true });
    expect(domainRecord("queenssavers.com.ng")).toMatchObject({ type: "ALIAS", short: "@" });
    expect(recordName("app.queenssavers.com.ng")).toBe("app");
  });
  it("serves a website only for a working business whose built website is ready, and an app for its app address", async () => {
    const { ownAddress } = await import("../rails/bank.server");
    const sb = (partners: any[], product: any, broken = false) => ({
      from: (table: string) => {
        const where: Record<string, unknown> = {};
        const q: any = { select: () => q, eq: (k: string, v: unknown) => { where[k] = v; return q; }, maybeSingle: async () => {
          if (broken) return { data: null, error: { code: "x" } };
          if (table === "quarter_products") return { data: product, error: null };
          return { data: partners.find((p) => Object.entries(where).every(([k, v]) => p[k] === v)) ?? null, error: null };
        } };
        return q;
      },
    });
    const live = { id: "p1", status: "active", site_host: "app.queenssavers.ng", web_host: "queenssavers.ng" };
    const ready = { state: "ready", url: "https://100e8164.petal-e2c3b2b16180.pages.dev", project_id: "proj" };
    expect(await ownAddress(sb([live], ready), "app.queenssavers.ng")).toEqual({ kind: "app" });
    expect(await ownAddress(sb([live], ready), "QueensSavers.ng:443")).toEqual({ kind: "web", url: ready.url, projectId: "proj" });
    expect(await ownAddress(sb([live], { ...ready, state: "building" }), "queenssavers.ng")).toBeNull();
    expect(await ownAddress(sb([live], { ...ready, url: "https://evil.example.com" }), "queenssavers.ng")).toBeNull();
    expect(await ownAddress(sb([{ ...live, status: "suspended" }], ready), "queenssavers.ng")).toBeNull();
    expect(await ownAddress(sb([live], ready), "someone-else.ng")).toBeNull();
    await expect(ownAddress(sb([live], ready, true), "queenssavers.ng")).rejects.toThrow();
  });
});
