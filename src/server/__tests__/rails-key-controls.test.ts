import { beforeEach, describe, expect, it, vi } from "vitest";
import { KeyLimitsInput, cleanIp, cleanIps, defaultScope, refusedOnTheSpot, developerAccess, ipAllowed, keyPatch, keyScope, keySpend, readAllowed } from "@/lib/quarter-keys";
import { freshStamp } from "../rails/webhook-stamp";

const state = vi.hoisted(() => ({ key: {} as Record<string, unknown>, rpc: vi.fn(), deleted: [] as Record<string, unknown>[] }));
vi.mock("@/server/service-api.server", () => ({ json: (data: unknown, status = 200) => Response.json(data, { status }), verifyServiceKey: () => null }));
vi.mock("../rails/providers.server", () => ({
  safeHaven: vi.fn(), quidax: vi.fn(), sha256Hex: async (s: string) => s, hmacHex: async (_k: string, v: string) => `sig${v.length}`, safeEqual: (a: string, b: string) => a === b,
  safeHavenConfigured: () => true, quidaxConfigured: () => true, randomToken: () => "unused",
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  rpc: state.rpc,
  from(table: string) {
    const filters: Record<string, unknown> = {}; let mode = "select";
    const resolve = () => {
      if (mode === "delete") { state.deleted.push({ table, ...filters }); return { data: null, error: null }; }
      if (table === "rails_partner_keys") return { data: state.key, error: null };
      if (table === "rails_partners") return { data: { id: "partner-a", status: "active", revenue_share_pct: 80, fee_schedule: {} }, error: null };
      return { data: null, error: null };
    };
    const q: any = {
      select: () => q, eq: (k: string, v: unknown) => { filters[k] = v; return q; }, in: () => q, is: () => q, order: () => q, limit: () => q,
      update: () => q, insert: () => q, delete: () => { mode = "delete"; return q; },
      maybeSingle: async () => resolve(), single: async () => resolve(),
      then: (yes: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(resolve()).then(yes, no),
    };
    return q;
  },
} }));
import { handleRails, handleRailsWebhook } from "../rails/router.server";

const call = (method: string, path: string, body?: unknown, ip?: string) => handleRails(new Request(`https://usequarter.com/api/public/rails/v1/${path}`, {
  method, headers: { Authorization: `Bearer ${"A".repeat(48)}`, "Content-Type": "application/json", ...(ip ? { "cf-connecting-ip": ip } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
}), path);
const code = async (r: Response) => (await r.json()).error;
const transfer = { customer_id: "00000000-0000-4000-8000-000000000001", to_customer_id: "00000000-0000-4000-8000-000000000002", amount: "4000.00", idempotency_key: "request-0001" };

beforeEach(() => {
  state.key = { id: "key-1", partner_id: "partner-a", revoked_at: null, scope: "full", allowed_ips: [], rate_per_minute: null, daily_limit_ngn: null };
  state.deleted = [];
  state.rpc.mockReset().mockResolvedValue({ data: null, error: null });
});

describe("what a key may do", () => {
  it("treats anything that is not plainly full access as read only", () => {
    expect(keyScope("full")).toBe("full");
    for (const v of ["read", undefined, null, "FULL", "admin"]) expect(keyScope(v)).toBe("read");
  });
  it("lets a read-only key look things up, and never see a card's details", () => {
    expect(readAllowed("GET", ["customers"])).toBe(true);
    expect(readAllowed("GET", ["transactions", "abc"])).toBe(true);
    expect(readAllowed("GET", ["cards", "abc", "secure"])).toBe(false);
    expect(readAllowed("GET", ["cards", "abc", "token"])).toBe(false);
    for (const m of ["POST", "PUT", "PATCH", "DELETE"]) expect(readAllowed(m, ["customers"])).toBe(false);
  });
  it("starts Launch and Build keys as read only, and Embed keys with full access", () => {
    expect(defaultScope("launch")).toBe("read");
    expect(defaultScope("build")).toBe("read");
    expect(defaultScope("embed")).toBe("full");
  });
  it("keeps developer access off for Launch and Build until the owner turns it on", () => {
    expect(developerAccess(null, "launch")).toBe(false);
    expect(developerAccess(undefined, "build")).toBe(false);
    expect(developerAccess(null, "embed")).toBe(true);
    expect(developerAccess(true, "launch")).toBe(true);
    expect(developerAccess(false, "embed")).toBe(false);
  });
});

describe("where a key may be used from", () => {
  it("accepts addresses and narrow ranges, and refuses anything else", () => {
    expect(cleanIp(" 203.0.113.7 ")).toBe("203.0.113.7");
    expect(cleanIp("203.0.113.0/24")).toBe("203.0.113.0/24");
    expect(cleanIp("2001:DB8::1")).toBe("2001:db8::1");
    for (const bad of ["", "203.0.113", "999.1.1.1", "0.0.0.0/0", "203.0.113.0/33", "example.com", "203.0.113.7/24/1", 7]) expect(cleanIp(bad)).toBeNull();
  });
  it("refuses a whole list when one entry is a typo", () => {
    expect(cleanIps(["203.0.113.7", "203.0.113.7", "198.51.100.0/24"])).toEqual(["203.0.113.7", "198.51.100.0/24"]);
    expect(cleanIps(["203.0.113.7", "nope"])).toBeNull();
    expect(keyPatch(KeyLimitsInput.parse({ allowed_ips: ["nope"] }))).toBeNull();
  });
  it("allows any address with an empty list, and only listed ones otherwise", () => {
    expect(ipAllowed([], null)).toBe(true);
    expect(ipAllowed(["203.0.113.7"], "203.0.113.7")).toBe(true);
    expect(ipAllowed(["203.0.113.7"], "203.0.113.8")).toBe(false);
    expect(ipAllowed(["203.0.113.0/24"], "203.0.113.250")).toBe(true);
    expect(ipAllowed(["203.0.113.0/24"], "203.0.114.1")).toBe(false);
    expect(ipAllowed(["2001:db8::1"], "2001:DB8::1")).toBe(true);
    // A listed key with no readable caller address is refused, never waved through.
    expect(ipAllowed(["203.0.113.7"], null)).toBe(false);
  });
});

describe("a key's daily limit", () => {
  it("counts bank transfers, in-app transfers and bills in naira", () => {
    expect(keySpend("POST", ["transfers", "bank"], { amount: "5000", idempotency_key: "request-0001" })).toEqual({ kind: "naira", amount: "5000", ref: "request-0001" });
    expect(keySpend("POST", ["transfers", "wallet"], transfer)).toEqual({ kind: "naira", amount: "4000.00", ref: "request-0001" });
    expect(keySpend("POST", ["vas", "airtime"], { amount: "100", idempotency_key: "request-0002" }).kind).toBe("naira");
  });
  it("refuses a counted request it cannot read rather than letting it past", () => {
    expect(keySpend("POST", ["transfers", "bank"], { amount: 5000, idempotency_key: "request-0001" }).kind).toBe("invalid");
    expect(keySpend("POST", ["transfers", "bank"], { amount: "0", idempotency_key: "request-0001" }).kind).toBe("invalid");
    expect(keySpend("POST", ["transfers", "bank"], { amount: "5000" }).kind).toBe("invalid");
    expect(keySpend("POST", ["transfers", "bank"], null).kind).toBe("invalid");
  });
  it("marks every other way money leaves as something a limited key may not do", () => {
    for (const seg of [["transfers", "crypto"], ["conversions", "q1", "execute"], ["customers", "c1", "crypto", "sell"], ["customers", "c1", "crypto", "buy"], ["customers", "c1", "usd-account", "convert"], ["cards", "k1", "topup"], ["cards", "k1", "withdraw"], ["connect", "payouts"], ["connect", "payouts", "batch"], ["connect", "payments", "p1", "refunds"], ["customers", "c1", "rewards", "redeem"]]) {
      expect(keySpend("POST", seg, {}).kind).toBe("uncounted");
    }
  });
  it("leaves reading and non-money requests alone", () => {
    expect(keySpend("GET", ["transfers", "bank"], null).kind).toBe("none");
    expect(keySpend("POST", ["customers"], {}).kind).toBe("none");
    expect(keySpend("POST", ["transfers", "resolve"], {}).kind).toBe("none");
  });
  it("gives an amount back only for a refusal given on the spot", () => {
    for (const s of [400, 401, 403, 404, 422]) expect(refusedOnTheSpot(s)).toBe(true);
    for (const s of [200, 201, 202, 408, 409, 429, 500, 502, 503]) expect(refusedOnTheSpot(s)).toBe(false);
  });
  it("drops a daily limit when a key is made read only", () => {
    expect(KeyLimitsInput.safeParse({ daily_limit_ngn: "-5" }).success).toBe(false);
    expect(KeyLimitsInput.safeParse({ rate_per_minute: 0 }).success).toBe(false);
    expect(KeyLimitsInput.safeParse({ scope: "owner" }).success).toBe(false);
    expect(KeyLimitsInput.safeParse({ partner_id: "x" }).success).toBe(false);
  });
});

describe("the request door enforces a key's own limits", () => {
  it("refuses a read-only key that tries to change something", async () => {
    state.key["scope"] = "read";
    const r = await call("POST", "transfers/wallet", transfer);
    expect(r.status).toBe(403);
    expect(await code(r)).toBe("key_read_only");
  });
  it("refuses a read-only key asking for a card's details", async () => {
    state.key["scope"] = "read";
    const r = await call("GET", "cards/00000000-0000-4000-8000-000000000009/secure");
    expect(await code(r)).toBe("key_read_only");
  });
  it("lets a read-only key read", async () => {
    state.key["scope"] = "read";
    const r = await call("GET", `customers/${transfer.customer_id}`);
    expect(await code(r)).not.toBe("key_read_only");
  });
  it("treats a key with no stated access as read only", async () => {
    delete state.key["scope"];
    expect(await code(await call("POST", "transfers/wallet", transfer))).toBe("key_read_only");
  });
  it("refuses a key used from an address that is not on its list", async () => {
    state.key["allowed_ips"] = ["203.0.113.7"];
    const wrong = await call("GET", `customers/${transfer.customer_id}`, undefined, "198.51.100.9");
    expect(wrong.status).toBe(403);
    expect(await code(wrong)).toBe("ip_not_allowed");
    expect(await code(await call("GET", "banks"))).toBe("ip_not_allowed");
    expect(await code(await call("GET", `customers/${transfer.customer_id}`, undefined, "203.0.113.7"))).not.toBe("ip_not_allowed");
  });
  it("stops a key that has made too many requests this minute", async () => {
    state.key["rate_per_minute"] = 2;
    state.rpc.mockImplementation(async (name: string) => name === "rails_key_hit" ? { data: false, error: null } : { data: null, error: null });
    const r = await call("GET", "banks");
    expect(r.status).toBe(429);
    expect(r.headers.get("Retry-After")).toBe("60");
  });
  it("does not treat a limit it cannot count as no limit", async () => {
    state.key["rate_per_minute"] = 2;
    state.rpc.mockImplementation(async () => ({ data: null, error: { message: "offline" } }));
    expect((await call("GET", "banks")).status).toBe(503);
  });
  it("refuses a transfer that would pass the key's daily limit, before anything is sent", async () => {
    state.key["daily_limit_ngn"] = "5000.00";
    state.rpc.mockImplementation(async (name: string) => name === "rails_key_reserve_spend" ? { data: { result: "over", used: 3000 }, error: null } : { data: null, error: null });
    const r = await call("POST", "transfers/wallet", transfer);
    expect(r.status).toBe(403);
    expect(await code(r)).toBe("key_daily_limit");
    expect(state.rpc.mock.calls.map((c) => c[0])).toEqual(["rails_key_reserve_spend"]);
  });
  it("sets the amount aside first and gives it back when the request is refused on the spot", async () => {
    state.key["daily_limit_ngn"] = "5000.00";
    state.rpc.mockImplementation(async (name: string) => name === "rails_key_reserve_spend" ? { data: { result: "reserved", used: 4000 }, error: null } : { data: null, error: null });
    const r = await call("POST", "transfers/wallet", transfer);
    expect(refusedOnTheSpot(r.status)).toBe(true);
    expect(state.rpc).toHaveBeenCalledWith("rails_key_reserve_spend", expect.objectContaining({ p_key: "key-1", p_ref: "request-0001", p_amount: "4000.00", p_cap: "5000.00" }));
    expect(state.deleted).toEqual([{ table: "rails_key_spends", key_id: "key-1", ref: "request-0001" }]);
  });
  it("refuses a reused reference with a different amount instead of letting it past uncounted", async () => {
    state.key["daily_limit_ngn"] = "5000.00";
    state.rpc.mockImplementation(async (name: string) => name === "rails_key_reserve_spend" ? { data: { result: "mismatch" }, error: null } : { data: null, error: null });
    const r = await call("POST", "transfers/wallet", { ...transfer, amount: "900000.00" });
    expect(r.status).toBe(409);
    expect(await code(r)).toBe("idempotency_conflict");
    expect(state.deleted).toEqual([]);
  });
  it("refuses a limited key a request the limit cannot count", async () => {
    state.key["daily_limit_ngn"] = "5000.00";
    const r = await call("POST", "transfers/crypto", { customer_id: transfer.customer_id, currency: "usdt", amount: "10", address: "x", idempotency_key: "request-0003" });
    expect(await code(r)).toBe("key_limit_not_supported");
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("fails closed when the daily limit cannot be checked", async () => {
    state.key["daily_limit_ngn"] = "5000.00";
    state.rpc.mockImplementation(async () => ({ data: null, error: { message: "offline" } }));
    expect((await call("POST", "transfers/wallet", transfer)).status).toBe(503);
  });
});

describe("signed crypto alerts must be recent", () => {
  const now = Date.parse("2026-12-30T03:00:00Z");
  it("accepts a recent time in seconds or milliseconds", () => {
    expect(freshStamp(String(now / 1000 - 30), now)).toBe(true);
    expect(freshStamp(String(now - 30_000), now)).toBe(true);
  });
  it("refuses an old, future or unreadable time", () => {
    expect(freshStamp(String(now / 1000 - 601), now)).toBe(false);
    expect(freshStamp(String(now / 1000 + 601), now)).toBe(false);
    for (const bad of ["", "abc", "12", undefined, 123]) expect(freshStamp(bad, now)).toBe(false);
  });
  it("refuses a rightly signed alert that is an hour old", async () => {
    process.env["QUIDAX_WEBHOOK_SECRET"] = "secret";
    const send = (t: string) => { const raw = JSON.stringify({ event: "ping", data: { id: "e1" } }); return handleRailsWebhook(new Request("https://usequarter.com/api/public/rails/webhooks/quidax", { method: "POST", headers: { "quidax-signature": `t=${t},s=sig${`${t}.${raw}`.length}` }, body: raw }), "quidax"); };
    const old = await send(String(Math.floor(Date.now() / 1000) - 3600));
    expect(old.status).toBe(401);
    expect(await code(old)).toBe("stale_signature");
    expect((await send(String(Math.floor(Date.now() / 1000)))).status).not.toBe(401);
  });
});
