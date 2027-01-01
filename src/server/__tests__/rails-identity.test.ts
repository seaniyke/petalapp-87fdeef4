import { beforeEach, describe, expect, it, vi } from "vitest";
import { CustomerInput, customerIdentity, identityRefusal, identityResult, providerIdentityType, VerifyIdentity } from "../rails/identity";

const state = vi.hoisted(() => ({
  partner: "partner-a", sessions: new Map<string, Record<string, unknown>>(), customers: [] as Record<string, unknown>[],
  provider: vi.fn(), crypto: vi.fn(),
  vault: [] as Record<string, unknown>[],
}));
/** Quarter's own identity records: a small store that inserts, finds and patches rows the way the real table does. */
function vaultQuery() {
  const eq: Record<string, unknown> = {}, nulls: string[] = [], not: Record<string, unknown> = {};
  let inserted: Record<string, unknown> | null = null, patch: Record<string, unknown> | null = null;
  const hit = (r: Record<string, unknown>) => Object.entries(eq).every(([k, v]) => r[k] === v) && nulls.every((k) => r[k] == null) && Object.entries(not).every(([k, v]) => r[k] !== v);
  const run = () => {
    if (inserted) { const row = { id: `rec-${state.vault.length + 1}`, ...inserted }; state.vault.push(row); return { data: row, error: null }; }
    const rows = state.vault.filter(hit);
    if (patch) for (const r of rows) Object.assign(r, patch);
    return { data: rows[0] ?? null, error: null };
  };
  const q = {
    select: (_?: string) => q, eq: (k: string, v: unknown) => { eq[k] = v; return q; }, is: (k: string, _: null) => { nulls.push(k); return q; }, neq: (k: string, v: unknown) => { not[k] = v; return q; },
    insert: (v: Record<string, unknown>) => { inserted = v; return q; }, update: (v: Record<string, unknown>) => { patch = v; return q; },
    maybeSingle: async () => run(), then: (yes: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then(yes, no),
  };
  return q;
}
vi.mock("@/server/service-api.server", () => ({ json: (data: unknown, status = 200) => Response.json(data, { status }), verifyServiceKey: () => null }));
vi.mock("../rails/providers.server", () => ({
  safeHaven: state.provider, quidax: state.crypto,
  sha256Hex: async (s: string) => {
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  },
  safeHavenConfigured: () => true, quidaxConfigured: () => true, randomToken: () => "unused",
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    if (table === "rails_identity_vault") return vaultQuery();
    const filters: Record<string, unknown> = {};
    let inserted: Record<string, unknown> | null = null;
    const resolve = () => {
      if (table === "rails_partner_keys") return { data: { id: "key", partner_id: state.partner, revoked_at: null, scope: "full", allowed_ips: [], rate_per_minute: null, daily_limit_ngn: null }, error: null };
      if (table === "rails_partners") return { data: { id: state.partner, status: "active", revenue_share_pct: 80, fee_schedule: {} }, error: null };
      if (table === "rails_identity_sessions") {
        if (inserted) {
          state.sessions.set(String(inserted["identity_id"]), inserted);
          return { data: inserted, error: null };
        }
        const row = state.sessions.get(String(filters["identity_id"]));
        return { data: row && (!filters["partner_id"] || row["partner_id"] === filters["partner_id"]) ? row : null, error: null };
      }
      if (table === "rails_customers" && inserted) { state.customers.push(inserted); return { data: { id: "customer", ...inserted }, error: null }; }
      return { data: null, error: null };
    };
    const query = {
      select: (_?: string) => query, eq: (k: string, v: unknown) => { filters[k] = v; return query; },
      update: (_: unknown) => query, insert: (v: Record<string, unknown>) => { inserted = v; return query; },
      maybeSingle: async () => resolve(), single: async () => resolve(),
      then: (yes: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(resolve()).then(yes, no),
    };
    return query;
  },
} }));
import { handleRails } from "../rails/router.server";

const customer = { external_ref: "monex-user", first_name: "Ada", last_name: "Okafor", email: "ada@example.com", phone: "+2348000000000" };
const verified = { statusCode: 200, data: { _id: "identity", status: "SUCCESS", providerResponse: { firstName: "Ada", lastName: "Okafor", gender: "Female", dateOfBirth: "1990-01-01", phoneNumber1: "+2348000000000", imageBase64: "sensitive", bvn: "22200000000" } } };
async function post(path: string, payload: unknown) {
  return handleRails(new Request(`https://api.custardai.dev/api/public/rails/v1/${path}`, { method: "POST", headers: { Authorization: `Bearer ${"A".repeat(48)}`, "Content-Type": "application/json" }, body: JSON.stringify(payload) }), path);
}
beforeEach(() => {
  state.partner = "partner-a"; state.sessions.clear(); state.customers = []; state.provider.mockReset(); state.crypto.mockReset();
  process.env["SAFEHAVEN_DEBIT_ACCOUNT"] = "0000000000";
  state.vault.length = 0; process.env["QUARTER_IDENTITY_VAULT_SECRET"] = "k".repeat(64);
});

describe("Monex identity contracts", () => {
  it.each(["BVN", "NIN", "BVN_USSD"] as const)("requires 11 digits for %s", type => {
    expect(VerifyIdentity.safeParse({ type, number: "12345678901", otp: "123456" }).success).toBe(true);
    expect(VerifyIdentity.safeParse({ type, number: "1234567890", otp: "123456" }).success).toBe(false);
  });
  it("accepts only 16-character VNIN with a verifier identifier", () => {
    expect(VerifyIdentity.safeParse({ type: "VNIN", number: "AB123456789012CD", verifier_id: "provider-verifier" }).success).toBe(true);
    expect(VerifyIdentity.safeParse({ type: "VNIN", number: "AB123456789012CD" }).success).toBe(false);
    expect(VerifyIdentity.safeParse({ type: "VNIN", number: "AB123456789012C", verifier_id: "v" }).success).toBe(false);
  });
  it("requires the USSD code before initiating BVN_USSD", () => expect(VerifyIdentity.safeParse({ type: "BVN_USSD", number: "12345678901" }).success).toBe(false));
  it("maps partner aliases to Safe Haven's exact identifiers", () => {
    expect(providerIdentityType("VNIN")).toBe("vNIN"); expect(providerIdentityType("BVN_USSD")).toBe("BVNUSSD");
  });
  it.each(["BVN", "NIN"] as const)("accepts generic %s customer identity", type => expect(customerIdentity(CustomerInput.parse({ ...customer, identity_type: type, identity_number: "12345678901", identity_id: "id", otp: "123456" }))).toEqual({ type, number: "12345678901" }));
  it.each(["bvn", "nin"])("accepts legacy %s input", key => expect(CustomerInput.safeParse({ ...customer, [key]: "12345678901", identity_id: "id", otp: "123456" }).success).toBe(true));
  it("rejects conflicting identifiers", () => expect(CustomerInput.safeParse({ ...customer, bvn: "12345678901", nin: "12345678901", identity_id: "id", otp: "123456" }).success).toBe(false));
  it("keeps crypto opt-in", () => expect(CustomerInput.parse(customer).enable_crypto).toBe(false));
  it("returns no personal record when provider status is not SUCCESS", () => expect(identityResult({ ...verified, data: { ...verified.data, status: "FAILED" } }, "NIN").data).toBeNull());
  it("normalizes stringified provider records without leaking identifiers or images", () => {
    const r = identityResult({ ...verified, data: { ...verified.data, providerResponse: JSON.stringify(verified.data.providerResponse) } }, "NIN");
    expect(r.data?.first_name).toBe("Ada"); expect(r.data?.gender).toBe("female"); expect(r.data?.photo_url).toBeNull();
    expect(JSON.stringify(r)).not.toContain("22200000000"); expect(JSON.stringify(r)).not.toContain("sensitive");
  });
});

describe("partner-scoped Rails identity flows", () => {
  it("initiates and validates NIN without creating bank or crypto accounts", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: verified });
    expect((await post("identity/verify", { type: "NIN", number: "12345678901" })).status).toBe(200);
    const response = await post("identity/validate", { identity_id: "identity", otp: "123456" });
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ success: true, status: "verified", identity_type: "NIN", data: { first_name: "Ada" } });
    expect(state.provider).toHaveBeenLastCalledWith("POST", "/identity/v2/validate", { identityId: "identity", type: "NIN", otp: "123456" });
    expect(state.customers).toHaveLength(0); expect(state.crypto).not.toHaveBeenCalled();
    expect(JSON.stringify([...state.sessions.values()])).not.toContain("12345678901");
    expect(JSON.stringify([...state.sessions.values()])).not.toContain('"otp"');
  });
  it("denies another partner's identity reference before calling the provider", async () => {
    state.sessions.set("other", { partner_id: "partner-b", identity_type: "NIN" });
    expect((await post("identity/validate", { identity_id: "other", otp: "123456" })).status).toBe(404);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("does not label an invalid OTP as verified", async () => {
    state.sessions.set("identity", { partner_id: state.partner, identity_type: "BVN" });
    state.provider.mockResolvedValue({ ok: false, status: 400, data: { message: "raw private provider data" } });
    const r = await post("identity/validate", { identity_id: "identity", otp: "123456" });
    expect(r.status).toBe(422); expect(await r.json()).toMatchObject({ success: false, error: "identity_validation_failed" });
  });
  it("sends vNIN and its verifierId without SMS validation", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: verified });
    const r = await post("identity/verify", { type: "VNIN", number: "AB123456789012CD", verifier_id: "v" });
    expect((await r.json()).requires_validation).toBe(false);
    expect(state.provider).toHaveBeenCalledWith("POST", "/identity/v2", expect.objectContaining({ type: "vNIN", verifierId: "v" }));
  });
  it("passes the USSD consent code at initiation", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: verified });
    await post("identity/verify", { type: "BVN_USSD", number: "12345678901", otp: "123456" });
    expect(state.provider).toHaveBeenCalledWith("POST", "/identity/v2", expect.objectContaining({ type: "BVNUSSD", otp: "123456" }));
  });
  it("opens a NIN bank subaccount using the bound identity without activating crypto", async () => {
    state.provider.mockResolvedValueOnce({ ok: true, status: 200, data: verified }).mockResolvedValueOnce({ ok: true, status: 200, data: { data: { _id: "bank", accountNumber: "0000000001" } } });
    await post("identity/verify", { type: "NIN", number: "12345678901" });
    const r = await post("customers", { ...customer, identity_type: "NIN", identity_number: "12345678901", identity_id: "identity", otp: "123456" });
    expect(r.status).toBe(201); expect(state.provider).toHaveBeenLastCalledWith("POST", "/accounts/v2/subaccount", expect.objectContaining({ identityType: "NIN", identityNumber: "12345678901", identityId: "identity", otp: "123456" }));
    expect(state.crypto).not.toHaveBeenCalled();
  });
  it("rejects a swapped NIN number before opening an account", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: verified });
    await post("identity/verify", { type: "NIN", number: "12345678901" }); state.provider.mockClear();
    expect((await post("customers", { ...customer, nin: "12345678902", identity_id: "identity", otp: "123456" })).status).toBe(422);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("retains historical BVN account input while requiring Rails initiation for NIN", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { data: { _id: "bank", accountNumber: "0000000001" } } });
    expect((await post("customers", { ...customer, bvn: "12345678901", identity_id: "legacy", otp: "123456" })).status).toBe(201);
    expect((await post("customers", { ...customer, nin: "12345678901", identity_id: "unknown", otp: "123456" })).status).toBe(404);
  });
});
describe("Quarter's own record of every number", () => {
  it("keeps the number sealed before the bank is asked and confirms it when the code is right", async () => {
    state.provider.mockImplementation(async () => { expect(state.vault).toHaveLength(1); return { ok: true, status: 200, data: verified }; });
    const started = await post("identity/verify", { type: "NIN", number: "12345678901" });
    expect(state.vault[0]).toMatchObject({ partner_id: "partner-a", kind: "NIN", last4: "8901", status: "unverified", identity_id: "identity", customer_id: null });
    const done = await post("identity/validate", { identity_id: "identity", otp: "123456" });
    expect(state.vault).toHaveLength(1);
    expect(state.vault[0]).toMatchObject({ status: "verified" });
    expect(typeof state.vault[0]!["details_sealed"]).toBe("string");
    // The number is kept, but never readable in the row, and never handed back to the business.
    expect(JSON.stringify(state.vault)).not.toContain("12345678901");
    expect(JSON.stringify(state.vault)).not.toContain("Okafor");
    expect(JSON.stringify([await started.json(), await done.json()])).not.toContain("12345678901");
  });
  it("keeps a number whose code never arrives, as not confirmed", async () => {
    state.provider.mockResolvedValueOnce({ ok: true, status: 200, data: verified }).mockResolvedValueOnce({ ok: false, status: 400, data: { message: "wrong code" } });
    await post("identity/verify", { type: "BVN", number: "22233344455" });
    expect((await post("identity/validate", { identity_id: "identity", otp: "000000" })).status).toBe(422);
    expect(state.vault).toHaveLength(1);
    expect(state.vault[0]).toMatchObject({ kind: "BVN", last4: "4455", status: "unverified" });
  });
  it("asks no bank about a number it could not keep", async () => {
    delete process.env["QUARTER_IDENTITY_VAULT_SECRET"];
    const r = await post("identity/verify", { type: "BVN", number: "12345678901" });
    expect(r.status).toBe(503); expect(await r.json()).toMatchObject({ error: "identity_store_unavailable" });
    expect(state.provider).not.toHaveBeenCalled(); expect(state.vault).toHaveLength(0);
  });
  it("ties the record to the customer once the bank opens their account", async () => {
    state.provider.mockResolvedValueOnce({ ok: true, status: 200, data: verified }).mockResolvedValueOnce({ ok: true, status: 200, data: { data: { _id: "bank", accountNumber: "0000000001" } } });
    await post("identity/verify", { type: "NIN", number: "12345678901" });
    expect((await post("customers", { ...customer, identity_type: "NIN", identity_number: "12345678901", identity_id: "identity", otp: "123456" })).status).toBe(201);
    expect(state.vault).toHaveLength(1);
    expect(state.vault[0]).toMatchObject({ customer_id: "customer", status: "verified" });
  });
  it("leaves a number not confirmed when the bank refuses the account", async () => {
    state.provider.mockResolvedValueOnce({ ok: true, status: 200, data: verified }).mockResolvedValueOnce({ ok: true, status: 201, data: { statusCode: 400, message: "no" } });
    await post("identity/verify", { type: "NIN", number: "12345678901" });
    await post("customers", { ...customer, identity_type: "NIN", identity_number: "12345678901", identity_id: "identity", otp: "123456" });
    expect(state.vault[0]).toMatchObject({ customer_id: "customer", status: "unverified" });
  });
  it("keeps a number from a check made before records were kept", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { data: { _id: "bank", accountNumber: "0000000001" } } });
    expect((await post("customers", { ...customer, bvn: "12345678901", identity_id: "legacy", otp: "123456" })).status).toBe(201);
    expect(state.vault).toHaveLength(1);
    expect(state.vault[0]).toMatchObject({ kind: "BVN", identity_id: "legacy", customer_id: "customer", status: "verified", last4: "8901" });
  });
});

describe("business (corporate) accounts", () => {
  const biz = { ...customer, external_ref: "acme", account_type: "business", business: { company_name: "Acme Ltd", registration_number: "RC 1234567" }, identity_id: "director" };
  it("requires company details and a director identity", () => {
    expect(CustomerInput.safeParse({ ...customer, account_type: "business" }).success).toBe(false);
    expect(CustomerInput.safeParse({ ...biz, otp: "123456" }).success).toBe(false);
    expect(CustomerInput.safeParse(biz).success).toBe(true);
  });
  it("refuses an unverified director before calling Safe Haven", async () => {
    state.sessions.set("director", { partner_id: state.partner, identity_type: "BVN", verified_at: null });
    const r = await post("customers", biz);
    expect(r.status).toBe(422); expect(state.provider).not.toHaveBeenCalled();
  });
  it("refuses another partner's director", async () => {
    state.sessions.set("director", { partner_id: "partner-b", identity_type: "BVN", verified_at: "2026-12-13T00:00:00Z" });
    expect((await post("customers", biz)).status).toBe(404);
  });
  it("opens a corporate sub-account with vID and bare RC digits", async () => {
    state.sessions.set("director", { partner_id: state.partner, identity_type: "BVN", verified_at: "2026-12-13T00:00:00Z" });
    state.provider.mockResolvedValue({ ok: true, status: 201, data: { data: { _id: "bank", accountNumber: "0000000002" } } });
    const r = await post("customers", biz);
    expect(r.status).toBe(201);
    expect(state.provider).toHaveBeenCalledWith("POST", "/accounts/v2/subaccount", expect.objectContaining({ identityType: "vID", identityId: "director", companyRegistrationNumber: "1234567" }));
    expect(state.customers[0]).toMatchObject({ account_type: "business", company_name: "Acme Ltd", registration_number: "1234567", safehaven_account_number: "0000000002" });
  });
  it("treats a 201 with a 400 body as a failed bank account", async () => {
    state.sessions.set("director", { partner_id: state.partner, identity_type: "BVN", verified_at: "2026-12-13T00:00:00Z" });
    state.provider.mockResolvedValue({ ok: true, status: 201, data: { statusCode: 400, message: "Identity not found" } });
    const body = await (await post("customers", biz)).json();
    expect(body.customer.banking.status).toBe("failed");
  });
});

describe("a check the bank refuses to start", () => {
  const bvn = { type: "BVN", number: "22308498835" };
  it("answers 422 when the bank says 201 with a 400 in the body, and keeps nothing", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 201, data: { statusCode: 400, message: "BVN 22308498835 not found for ada@example.com" } });
    const r = await post("identity/verify", bvn), text = await r.text();
    expect(r.status).toBe(422);
    expect(JSON.parse(text)).toMatchObject({ error: "identity_verification_failed", provider_status: 400, success: false });
    expect(text).not.toContain("22308498835"); expect(text).not.toContain("ada@example.com"); expect(text).not.toContain("not found for");
    expect(state.sessions.size).toBe(0);
  });
  it("answers 503, not the customer's fault, when the checking account is short", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 201, data: { statusCode: 400, message: "Insufficient funds" } });
    const r = await post("identity/verify", bvn);
    expect(r.status).toBe(503); expect((await r.json()).error).toBe("identity_not_available");
  });
  it("answers 502 when the bank gives no reference", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { statusCode: 200, data: {} } });
    const r = await post("identity/verify", bvn);
    expect(r.status).toBe(502); expect((await r.json()).error).toBe("invalid_identity_response");
    expect(state.sessions.size).toBe(0);
  });
  it("starts the check when the bank answers 201 in the body with a reference", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 201, data: { statusCode: 201, data: { _id: "identity", status: "PENDING" } } });
    const r = await post("identity/verify", bvn);
    expect(r.status).toBe(200); expect(await r.json()).toMatchObject({ identity_id: "identity", requires_validation: true });
    expect(state.sessions.has("identity")).toBe(true);
  });
  it("keeps numbers and emails out of the note written to the log", () => {
    const note = identityRefusal({ statusCode: 400, message: "BVN 22308498835 not found for ada@example.com" })?.note ?? "";
    expect(note).toBe("BVN [number] not found for [email]");
  });
});
