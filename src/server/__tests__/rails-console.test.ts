import { describe, expect, it } from "vitest";
import { ConsoleSettingsInput, SignUpInput, consoleBlockedOn, consoleRouteAllowed, customerSearchTerm, hostedOnlyHosts, mayCall, payoutNameMatches, pickPartner, publicKey, safeWebhookUrl, settingsPatch, testRouteAllowed } from "../rails/console";

const seg = (p: string) => p.split("/").filter(Boolean);

describe("who may open which business", () => {
  const access = { admin: false, partners: [{ id: "a", name: "Monex", status: "active" }] };
  it("opens the person's own business by default", () => expect(pickPartner(access, null)).toBe("a"));
  it("never opens a business the person was not given", () => expect(pickPartner(access, "b")).toBeNull());
  it("opens nothing for someone with no business", () => expect(pickPartner({ admin: false, partners: [] }, null)).toBeNull());
});

describe("what the dashboard may do for a signed-in owner", () => {
  it("reads earnings, customers and cash-outs and may cash out and open a hosted page", () => {
    for (const [m, p] of [["GET", "/wallet"], ["GET", "/payouts"], ["POST", "/payouts"], ["GET", "/customers"], ["GET", "/customers/x"], ["POST", "/sessions"], ["GET", "/statement"]] as const) expect(consoleRouteAllowed(m, seg(p))).toBe(true);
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
