import { beforeEach, describe, expect, it, vi } from "vitest";

const provider = vi.hoisted(() => ({ didit: vi.fn(), safeHaven: vi.fn(), configured: true }));
vi.mock("../rails/providers.server", async () => {
  const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
  return {
    didit: provider.didit, diditConfigured: () => provider.configured, safeHaven: provider.safeHaven,
    sha256Hex: async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
    hmacHex: async (secret: string, msg: string) => {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg)));
    },
    safeEqual: (a: string, b: string) => a === b,
    randomToken: (prefix: string) => prefix + "A".repeat(40),
  };
});

import { handleDiditWebhook, handleVerificationAdmin, hostedSession, readVerification, startSession, type VerificationDeps } from "../rails/verification.server";
import { SessionInput } from "../rails/verification";
import { framePolicyFor, hostedPage, startHostedUpgrade } from "../rails/hosted.server";

type Row = Record<string, any>;
const tables: Record<string, Row[]> = {};
let seq = 0;
/** A tiny in-memory stand-in for the database client: equality filters, newest first, one row or many. */
function fakeDb() {
  return {
    from(table: string) {
      const rows = (tables[table] ??= []);
      const filters: [string, string, unknown][] = [];
      let undelivered: string | null = null; // .or("notified_status.is.null,notified_status.neq.X")
      let patch: Row | null = null, inserted: Row | null = null, head = false, limit = Infinity;
      const match = () => rows.filter((r) => filters.every(([op, k, v]) => (op === "eq" ? r[k] === v : r[k] >= (v as string))) && (undelivered === null || r["notified_status"] == null || r["notified_status"] !== undelivered));
      const run = () => {
        if (inserted) {
          if (table === "rails_verifications" && rows.some((r) => r["customer_id"] === inserted!["customer_id"] && r["status"] === "pending")) return { data: null, error: { code: "23505" } };
          const row = { id: `${table}-${++seq}`, created_at: new Date(Date.now() + seq).toISOString(), status: "pending", provider: "didit", charge_status: "none", decided_at: null, notified_status: null, reason: null, ...inserted };
          rows.push(row);
          return { data: [row], error: null };
        }
        const hit = match();
        if (patch) for (const r of hit) Object.assign(r, patch);
        return { data: [...hit].sort((a, b) => String(b["created_at"]).localeCompare(String(a["created_at"]))).slice(0, limit), error: null, count: hit.length };
      };
      const q: any = {
        select: (_c?: string, o?: { head?: boolean }) => { head = Boolean(o?.head); return q; },
        eq: (k: string, v: unknown) => { filters.push(["eq", k, v]); return q; },
        gte: (k: string, v: unknown) => { filters.push(["gte", k, v]); return q; },
        or: (expr: string) => { undelivered = expr.split("neq.")[1] ?? ""; return q; },
        order: () => q, limit: (n: number) => { limit = n; return q; },
        update: (v: Row) => { patch = v; return q; }, insert: (v: Row) => { inserted = v; return q; },
        maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
        single: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (yes: (v: unknown) => unknown, no?: (e: unknown) => unknown) => Promise.resolve(run()).then((r) => (head ? { count: r.count, error: null } : r)).then(yes, no),
      };
      return q;
    },
  };
}

const sent: any[] = [];
let accept = true;
const sb = fakeDb();
const d: VerificationDeps = {
  json: (data, status = 200) => Response.json(data, { status }),
  err: (status, error, message) => Response.json({ error, ...(message ? { message } : {}) }, { status }),
  body: async (req, schema) => { const r = schema.safeParse(await req.json()); return r.success ? r.data : Response.json({ error: "invalid_request" }, { status: 422 }); },
  db: async () => sb,
  forward: async (_p, e) => { sent.push(e); return accept; },
  origin: () => "https://embed.usequarter.com",
};
const P = { id: "p1", name: "Monex", fee_schedule: {} };
const C = "7a1c37cb-640b-4aeb-8678-37c6a3e2a2ad";
const open = (b: Record<string, unknown> = {}) => startSession(new Request("https://x/sessions", { method: "POST", body: JSON.stringify({ customer_id: C, ...b }) }), P, d);
const decision = (status: string, vendor: string, name = "Ada Okafor") => ({ ok: true, status: 200, data: { status, vendor_data: vendor, id_verifications: [{ status, full_name: name, document_number: "A1", issuing_state: "NGA" }], liveness_checks: [{ status }], face_matches: [{ status }], aml_screenings: [{ status }] } });
const PASSED = { document: "passed", liveness: "passed", face_match: "passed", sanctions: "passed", address: "not_run" };
const SECRET = "whsec_0123456789abcdef";
async function alert(body: Record<string, unknown>, opts: { sig?: string; ts?: number; header?: number } = {}) {
  const raw = JSON.stringify({ timestamp: opts.ts ?? Math.floor(Date.now() / 1000), ...body });
  const { hmacHex } = await import("../rails/providers.server");
  const req = new Request("https://x/webhooks/didit", { method: "POST", headers: { "x-signature": opts.sig ?? await hmacHex(SECRET, raw), "x-timestamp": String(opts.header ?? opts.ts ?? Math.floor(Date.now() / 1000)) }, body: raw });
  return handleDiditWebhook(req, raw, d);
}

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  tables["rails_partners"] = [{ id: "p1", name: "Monex", revenue_share_pct: 80, fee_schedule: {} }, { id: "p2", name: "Other", revenue_share_pct: 80, fee_schedule: {} }];
  tables["rails_customers"] = [{ id: C, partner_id: "p1", first_name: "Ada", last_name: "Okafor", account_type: "individual", pooled: false, kyc_status: "unverified", kyc_verified_at: null }];
  tables["rails_fee_defaults"] = [{ operation: "kyc_verification", rule: { flat: "0.75" } }];
  sent.length = 0; accept = true; provider.configured = true; provider.didit.mockReset(); provider.safeHaven.mockReset();
  process.env["DIDIT_WORKFLOW_ID"] = "wf"; process.env["DIDIT_WEBHOOK_SECRET"] = SECRET; delete process.env["DIDIT_ADDRESS_WORKFLOW_ID"]; delete process.env["DIDIT_IDENTITY_WORKFLOW_ID"];
  provider.didit.mockImplementation(async (m: string) => (m === "POST" ? { ok: true, status: 201, data: { session_id: "ds1", url: "https://verify.didit.me/session/ds1" } } : { ok: false, status: 500, data: null }));
});

describe("opening a hosted session", () => {
  it("starts the identity check and returns a link, storing only a scrambled copy of its secret", async () => {
    const res = await open({ return_url: "monex://kyc" });
    expect(res.status).toBe(201);
    const out = await res.json();
    expect(out.session.url).toBe(`https://embed.usequarter.com/embed/qs_${"A".repeat(40)}`);
    expect(out.customer.identity.status).toBe("pending");
    expect(out.verification).toMatchObject({ status: "pending", result: null });
    expect(JSON.stringify(tables["rails_sessions"])).not.toContain("qs_");
    const [, , payload] = provider.didit.mock.calls[0]!;
    expect(payload).toMatchObject({ workflow_id: "wf", vendor_data: tables["rails_verifications"]![0]!["id"], callback: out.session.url });
  });
  it("uses a business's own Level 2 workflow instead of the shared default", async () => {
    Object.assign(tables["rails_partners"]![0]!, { identity_workflow_id: "wf-keshpay", identity_address_workflow_id: "wf-keshpay-address" });
    const res = await open();
    expect(res.status).toBe(201);
    expect(provider.didit.mock.calls[0]![2]).toMatchObject({ workflow_id: "wf-keshpay" });
  });
  it("refuses another partner's customer, the company customer and businesses", async () => {
    expect((await startSession(new Request("https://x", { method: "POST", body: JSON.stringify({ customer_id: C }) }), { ...P, id: "p2" }, d)).status).toBe(404);
    tables["rails_customers"]![0]!["pooled"] = true;
    expect((await open()).status).toBe(403);
    tables["rails_customers"]![0]!["pooled"] = false; tables["rails_customers"]![0]!["account_type"] = "business";
    expect((await open()).status).toBe(422);
    expect(provider.didit).not.toHaveBeenCalled();
  });
  it("writes nothing when identity checks are not switched on, or when the provider refuses", async () => {
    provider.configured = false;
    expect((await open()).status).toBe(503);
    expect(tables["rails_verifications"] ?? []).toHaveLength(0);
    provider.configured = true;
    provider.didit.mockResolvedValueOnce({ ok: false, status: 400, data: {} });
    expect((await open()).status).toBe(502);
    expect(tables["rails_verifications"]![0]).toMatchObject({ status: "expired", reason: "provider_failed" });
    expect(tables["rails_sessions"] ?? []).toHaveLength(0);
  });
  it("does not start a new check for a verified customer", async () => {
    Object.assign(tables["rails_customers"]![0]!, { kyc_status: "verified" });
    tables["rails_verifications"] = [{ id: "v0", customer_id: C, partner_id: "p1", status: "verified", created_at: "2026-12-01T00:00:00Z", result: { checks: PASSED } }];
    const out = await (await open({ level: 2 })).json();
    expect(out.customer.identity.status).toBe("verified");
    expect(provider.didit).not.toHaveBeenCalled();
  });
  it("stops a customer starting more than five checks in a day", async () => {
    for (let i = 0; i < 5; i++) expect((await open()).status).toBe(201);
    expect((await open()).status).toBe(429);
  });
  it("rejects a script return address", () => {
    expect(SessionInput.safeParse({ customer_id: C, return_url: "javascript:alert(1)" }).success).toBe(false);
  });
});

describe("provider alerts", () => {
  it("are refused unsigned, wrongly signed or stale", async () => {
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" }, { sig: "00" })).status).toBe(401);
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" }, { ts: Math.floor(Date.now() / 1000) - 301 })).status).toBe(401);
    // A replayed old alert with only its header time refreshed is still stale: the signed body carries the time.
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" }, { ts: Math.floor(Date.now() / 1000) - 3600, header: Math.floor(Date.now() / 1000) })).status).toBe(401);
    delete process.env["DIDIT_WEBHOOK_SECRET"];
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" })).status).toBe(401);
  });
  it("verify the customer from the provider's own answer, charge once and tell the partner once", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"]));
    // The alert claims "Declined"; only the provider's answer counts.
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1", status: "Declined" })).status).toBe(200);
    expect(v).toMatchObject({ status: "verified", name_match: true, charge: "0.75", charge_status: "collected", notified_status: "verified" });
    // The check is taken from the business's credit, once.
    expect(tables["rails_partner_credits"]).toEqual([expect.objectContaining({ amount_usd: "-0.75", kind: "kyc_verification", ref: `check-${v["id"]}` })]);
    expect(v["document_hash"]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(v)).not.toContain("A1\"");
    expect(tables["rails_customers"]![0]).toMatchObject({ kyc_status: "verified" });
    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe("identity.verified");
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    expect(sent).toHaveLength(1);
    expect(v["charge"]).toBe("0.75");
    expect(tables["rails_partner_credits"]).toHaveLength(1);
  });
  it("ignore an answer that belongs to a different check", async () => {
    await open();
    provider.didit.mockImplementation(async () => decision("Approved", "someone-else"));
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" })).status).toBe(503);
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("pending");
  });
  it("hold an approval in another name for the owner, who can then settle it for good", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"], "Bola Adeyemi"));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    expect(v).toMatchObject({ status: "in_review", reason: "name_mismatch" });
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("in_review");
    const res = await handleVerificationAdmin(new Request("https://x", { method: "PATCH", body: JSON.stringify({ status: "declined" }) }), "PATCH", ["admin", "verifications", v["id"]], d);
    expect(res?.status).toBe(200);
    expect(v).toMatchObject({ status: "declined", reason: "owner_declined" });
    provider.didit.mockImplementation(async () => decision("Approved", v["id"]));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    expect(v["status"]).toBe("declined");
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("declined");
  });
  it("ask the provider to re-send when the partner did not accept the alert, then tell it", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Declined", v["id"]));
    accept = false;
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" })).status).toBe(502);
    expect(v["notified_status"]).toBeNull();
    accept = true;
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" })).status).toBe(200);
    expect(v["notified_status"]).toBe("declined");
    expect(sent).toHaveLength(2);
  });
  it("keep a verified customer verified when a different later check fails", async () => {
    await open();
    const first = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", first["id"]));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    tables["rails_verifications"]!.push({ id: "v2", partner_id: "p1", customer_id: C, provider: "didit", provider_session_id: "ds2", status: "pending", charge_status: "none", created_at: "2099-01-01T00:00:00Z" });
    provider.didit.mockImplementation(async () => decision("Declined", "v2"));
    await alert({ webhook_type: "status.updated", session_id: "ds2" });
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("verified");
  });
});

describe("review fixes", () => {
  it("never lets two given names stand in for a different surname", async () => {
    Object.assign(tables["rails_customers"]![0]!, { first_name: "Mary Jane", last_name: "Smith" });
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"], "Mary Jane Jones"));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    expect(v).toMatchObject({ status: "in_review", reason: "name_mismatch" });
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("in_review");
  });
  it("keeps the owner's decision when a provider answer read earlier arrives late", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"], "Bola Adeyemi"));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    // The provider answer is in flight when the owner declines.
    provider.didit.mockImplementation(async () => {
      await handleVerificationAdmin(new Request("https://x", { method: "PATCH", body: JSON.stringify({ status: "declined" }) }), "PATCH", ["admin", "verifications", v["id"]], d);
      return decision("Approved", v["id"]);
    });
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    expect(v).toMatchObject({ status: "declined", reason: "owner_declined" });
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("declined");
  });
  it("re-sends an owner decision the partner missed, without reopening it", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"], "Bola Adeyemi"));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    accept = false;
    const patch = () => handleVerificationAdmin(new Request("https://x", { method: "PATCH", body: JSON.stringify({ status: "verified" }) }), "PATCH", ["admin", "verifications", v["id"]], d);
    expect(await (await patch())!.json()).toMatchObject({ partner_notified: false });
    expect(v["notified_status"]).toBeNull();
    const charge = v["charge"];
    accept = true;
    expect(await (await patch())!.json()).toMatchObject({ partner_notified: true, verification: { status: "verified", reason: "owner_approved" } });
    expect(v).toMatchObject({ notified_status: "verified", charge });
    expect(sent.filter((e) => e.type === "identity.verified")).toHaveLength(2); // one refused, one accepted
    await patch();
    expect(sent.filter((e) => e.type === "identity.verified")).toHaveLength(2);
  });
  it("sends one alert when the page and the provider handle the same outcome together", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Declined", v["id"]));
    await Promise.all([alert({ webhook_type: "status.updated", session_id: "ds1" }), hostedSession(`qs_${"A".repeat(40)}`, sb, d.forward), readVerification(tables["rails_customers"]![0], d)]);
    expect(sent).toHaveLength(1);
    expect(sent[0].event_id).toBe(`${v["id"]}:declined`);
  });
  it("does not read identity checks for a business customer", async () => {
    expect((await readVerification({ id: C, account_type: "business" }, d)).status).toBe(422);
  });
});

describe("the hosted page and the partner's view", () => {
  it("shows the start link only for a live session, and nothing for a wrong or expired one", async () => {
    await open({ return_url: "https://app.example.com/done" });
    const token = `qs_${"A".repeat(40)}`;
    expect(await hostedSession(token, sb, d.forward)).toEqual({ state: "verify", partner: "Monex", brand: { color: null, on_color: null, logo: null }, first_name: "Ada", verify_url: "https://verify.didit.me/session/ds1", return_url: "https://app.example.com/done", level: 2, asks: "id" });
    expect((await hostedSession(`qs_${"B".repeat(40)}`, sb, d.forward)).state).toBe("expired");
    expect((await hostedSession("../../etc", sb, d.forward)).state).toBe("expired");
    tables["rails_sessions"]![0]!["expires_at"] = new Date(Date.now() - 1000).toISOString();
    expect(await hostedSession(token, sb, d.forward)).toEqual({ state: "expired", partner: null, brand: null, first_name: null, verify_url: null, return_url: null, level: 2, asks: "id" });
  });
  it("gives the check page the business's own logo and colour", async () => {
    const logo = "https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/petal-images/quarter/0c619308-f625-4ceb-9fa3-b3173d524aff/logo-0123456789abcdef.png";
    Object.assign(tables["rails_partners"]![0]!, { brand_color: "#FDA92D", logo_url: logo });
    await open();
    expect(await hostedSession(`qs_${"A".repeat(40)}`, sb, d.forward)).toMatchObject({ partner: "Monex", brand: { color: "#fda92d", on_color: "#111111", logo } });
  });
  it("picks up the result when the person returns before the alert arrives", async () => {
    await open();
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"]));
    expect((await hostedSession(`qs_${"A".repeat(40)}`, sb, d.forward)).state).toBe("verified");
    const read = await (await readVerification(tables["rails_customers"]![0], d)).json();
    expect(read).toMatchObject({ identity: { status: "verified" }, verification: { status: "verified", name_match: true } });
    expect(JSON.stringify(read)).not.toMatch(/provider_url|document_hash|ds1|charge/);
  });
});

describe("moving up the levels", () => {
  const TOKEN = `qs_${"A".repeat(40)}`;
  const address = (status: string, vendor: string, name = "ADA N OKAFOR") => ({ ok: true, status: 200, data: { status, vendor_data: vendor, poa_verifications: [{ status, name_on_document: name, poa_formatted_address: "12 Allen Avenue, Ikeja, Lagos" }] } });
  /** A customer with a bank account whose ID check passed: level 2. */
  const levelTwo = () => {
    Object.assign(tables["rails_customers"]![0]!, { kyc_status: "verified", kyc_level: 2, safehaven_account_number: "5018968664", country: "NG" });
    tables["rails_verifications"] = [{ id: "v0", customer_id: C, partner_id: "p1", status: "verified", notified_status: "verified", created_at: "2026-12-01T00:00:00Z", result: { checks: PASSED } }];
  };

  it("a bank account alone is level 1, and a passed ID check makes it level 2", async () => {
    Object.assign(tables["rails_customers"]![0]!, { safehaven_account_number: "5018968664", country: "NG" });
    const out = await (await open()).json();
    expect(out.session.level).toBe(2);
    expect(out.customer.level).toMatchObject({ level: 1, name: "Starter", next: { level: 2, requires: ["id_document_and_selfie"], via: "hosted_session" } });
    provider.didit.mockImplementation(async () => decision("Approved", tables["rails_verifications"]![0]!["id"]));
    expect((await alert({ webhook_type: "status.updated", session_id: "ds1" })).status).toBe(200);
    expect(tables["rails_customers"]![0]).toMatchObject({ kyc_status: "verified", kyc_level: 2 });
    expect(sent.at(-1)).toMatchObject({ type: "identity.verified", data: { target_level: 2, level: 2 } });
  });
  it("refuses to ask for proof of address before the ID is verified", async () => {
    Object.assign(tables["rails_customers"]![0]!, { safehaven_account_number: "5018968664" });
    const res = await open({ level: 3 });
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("previous_level_required");
    expect(provider.didit).not.toHaveBeenCalled();
  });
  it("takes a level 2 customer to level 3 with a proof of address, staying verified throughout", async () => {
    levelTwo();
    process.env["DIDIT_ADDRESS_WORKFLOW_ID"] = "wf-address";
    const out = await (await open()).json();
    expect(out.session.level).toBe(3);
    expect(provider.didit.mock.calls[0]![2]).toMatchObject({ workflow_id: "wf-address" });
    expect(tables["rails_customers"]![0]!["kyc_status"]).toBe("verified");
    expect(await hostedSession(TOKEN, sb, d.forward)).toMatchObject({ state: "verify", level: 3, asks: "address" });
    expect(tables["rails_customers"]![0]!["kyc_level"]).toBe(2);
    const check = tables["rails_verifications"]!.find((r) => r["target_level"] === 3)!;
    provider.didit.mockImplementation(async () => address("Approved", check["id"]));
    expect((await hostedSession(TOKEN, sb, d.forward)).state).toBe("verified");
    expect(tables["rails_customers"]![0]).toMatchObject({ kyc_status: "verified", kyc_level: 3 });
    expect(sent.at(-1)).toMatchObject({ type: "identity.verified", data: { target_level: 3, level: 3 } });
  });
  it("keeps the customer verified at level 2 when the proof of address is declined or in another name", async () => {
    levelTwo();
    process.env["DIDIT_ADDRESS_WORKFLOW_ID"] = "wf-address";
    await open();
    const check = tables["rails_verifications"]!.find((r) => r["target_level"] === 3)!;
    provider.didit.mockImplementation(async () => address("Approved", check["id"], "CHIDI OBI"));
    expect((await hostedSession(TOKEN, sb, d.forward)).state).toBe("in_review");
    expect(tables["rails_customers"]![0]).toMatchObject({ kyc_status: "verified", kyc_level: 2 });
    provider.didit.mockImplementation(async () => address("Declined", check["id"]));
    tables["rails_verifications"]!.find((r) => r["target_level"] === 3)!["status"] = "pending";
    expect((await hostedSession(TOKEN, sb, d.forward)).state).toBe("declined");
    expect(tables["rails_customers"]![0]).toMatchObject({ kyc_status: "verified", kyc_level: 2 });
  });
});

describe("the hosted wallet page", () => {
  const TOKEN = `qs_${"A".repeat(40)}`;
  const banked = () => Object.assign(tables["rails_customers"]![0]!, { safehaven_account_id: "acc1", safehaven_account_number: "5018968664", country: "NG" });
  const bank = () => provider.safeHaven.mockImplementation(async (_m: string, path: string) => path.includes("/statement")
    ? { ok: true, status: 200, data: { data: [{ _id: "t1", type: "Credit", amount: 5000, narration: "From Ada", transactionDate: "2026-12-16T10:00:00Z", paymentReference: "SECRET-REF", runningBalance: 4975, providerChannel: "NIP" }] } }
    : { ok: true, status: 200, data: { data: { accountNumber: "5018968664", accountName: "Ada Okafor", accountBalance: 4975, lienBalance: 0, bvn: "22222222222" } } });

  it("shows the customer their balance, account, activity, cards and level, and nothing a customer should not see", async () => {
    banked(); bank();
    Object.assign(tables["rails_partners"]![0]!, { brand_color: "#006B68", support_agent_id: "agent_42" });
    tables["rails_cards"] = [{ id: "card1", partner_id: "p1", customer_id: C, brand: "verve", masked_pan: "5061 **** **** 1234", expiry_month: 4, expiry_year: 2029, status: "active", currency: "NGN", sudo_card_id: "sudo-secret", created_at: "2026-12-10T00:00:00Z" }];
    await open({ capabilities: ["identity", "account", "cards", "support"], return_url: "monex://home" });
    const page = await hostedPage(TOKEN, sb, d.forward);
    expect(page.kind).toBe("wallet");
    if (page.kind !== "wallet") return;
    expect(page.wallet).toMatchObject({
      partner: { name: "Monex", color: "#006b68", on_color: "#ffffff" }, first_name: "Ada", return_url: "monex://home",
      account: { account_number: "5018968664", account_name: "Ada Okafor", balance: "4975.00" },
      activity: [{ direction: "credit", amount: "5000.00", narration: "From Ada" }],
      cards: [{ masked_pan: "5061 **** **** 1234", status: "active", expiry: "04/29" }],
      level: { level: 1, name: "Starter", next: { level: 2 } },
      support: { agent: "agent_42" },
    });
    expect(JSON.stringify(page)).not.toMatch(/22222222222|SECRET-REF|sudo-secret|runningBalance|qs_|card1|"t1"/);
  });
  it("shows only what the partner opened the session for", async () => {
    banked(); bank();
    Object.assign(tables["rails_partners"]![0]!, { support_agent_id: "agent_42" });
    tables["rails_cards"] = [{ id: "card1", partner_id: "p1", customer_id: C, masked_pan: "5061 **** **** 1234", status: "active", currency: "NGN" }];
    await open({ capabilities: ["account"] });
    const page = await hostedPage(TOKEN, sb, d.forward);
    if (page.kind !== "wallet") throw new Error("expected the wallet");
    expect(page.wallet.cards).toBeUndefined();
    expect(page.wallet.support).toBeNull();
    expect(page.wallet.upgrade.state).toBe("off");
    expect(provider.didit).not.toHaveBeenCalled(); // no identity check was asked for
    expect((await startHostedUpgrade(TOKEN, "https://embed.usequarter.com", sb, d.forward)).error).toBe("not_allowed");
  });
  it("says so when the bank cannot be reached, instead of showing a zero balance", async () => {
    banked();
    provider.safeHaven.mockResolvedValue({ ok: false, status: 503, data: null });
    await open({ capabilities: ["account"] });
    const page = await hostedPage(TOKEN, sb, d.forward);
    if (page.kind !== "wallet") throw new Error("expected the wallet");
    expect(page.wallet.account).toBeNull();
    expect(page.wallet.activity).toBeNull();
  });
  it("keeps an identity-only session on the identity page, and shows nothing for a dead link", async () => {
    await open();
    expect((await hostedPage(TOKEN, sb, d.forward)).kind).toBe("identity");
    const dead = await hostedPage(`qs_${"B".repeat(40)}`, sb, d.forward);
    expect(dead).toMatchObject({ kind: "identity", view: { state: "expired" } });
    expect(provider.safeHaven).not.toHaveBeenCalled();
  });
  it("lets the customer start their next level from the page, returning to the same page", async () => {
    process.env["DIDIT_ADDRESS_WORKFLOW_ID"] = "wf-address";
    banked(); bank();
    Object.assign(tables["rails_customers"]![0]!, { kyc_status: "verified", kyc_level: 2 });
    tables["rails_verifications"] = [{ id: "v0", customer_id: C, partner_id: "p1", status: "verified", notified_status: "verified", created_at: "2026-12-01T00:00:00Z", result: { checks: PASSED } }];
    // The partner asked for level 2, which is already held, so no check starts with the session.
    await open({ capabilities: ["identity", "account"], level: 2 });
    expect(provider.didit).not.toHaveBeenCalled();
    const before = await hostedPage(TOKEN, sb, d.forward);
    if (before.kind !== "wallet") throw new Error("expected the wallet");
    expect(before.wallet.upgrade).toEqual({ state: "available", verify_url: null });
    const started = await startHostedUpgrade(TOKEN, `https://embed.usequarter.com/embed/${TOKEN}`, sb, d.forward);
    expect(started).toEqual({ url: "https://verify.didit.me/session/ds1", error: null });
    expect(provider.didit.mock.calls[0]![2]).toMatchObject({ callback: `https://embed.usequarter.com/embed/${TOKEN}` });
    expect(tables["rails_verifications"]!.find((r) => r["target_level"] === 3)).toBeTruthy();
    const after = await hostedPage(TOKEN, sb, d.forward);
    if (after.kind !== "wallet") throw new Error("expected the wallet");
    expect(after.wallet.upgrade).toEqual({ state: "in_progress", verify_url: "https://verify.didit.me/session/ds1" });
  });
  it("never shows an identity check on a link that was not opened for one", async () => {
    Object.assign(tables["rails_partners"]![0]!, { support_agent_id: "agent_42" });
    Object.assign(tables["rails_customers"]![0]!, { safehaven_account_number: "5018968664", country: "NG" });
    // Another session left a check unfinished.
    tables["rails_verifications"] = [{ id: "v9", customer_id: C, partner_id: "p1", status: "pending", provider: "didit", provider_session_id: "old", provider_url: "https://verify.didit.me/session/old", created_at: "2026-12-16T00:00:00Z", target_level: 2 }];
    await open({ capabilities: ["support"] });
    const page = await hostedPage(TOKEN, sb, d.forward);
    if (page.kind !== "wallet") throw new Error("expected the wallet");
    expect(page.wallet.support).toEqual({ agent: "agent_42" });
    expect(page.wallet.upgrade).toEqual({ state: "off", verify_url: null });
    expect(JSON.stringify(page)).not.toContain("verify.didit.me");
    expect(page.wallet.account).toBeUndefined();
  });
  it("does not start a check from a dead link or for a customer with nothing left to prove", async () => {
    expect(await startHostedUpgrade(`qs_${"B".repeat(40)}`, "https://x", sb, d.forward)).toEqual({ url: null, error: "expired" });
    // No bank account yet in Nigeria: BVN or NIN comes first, in the partner's own app.
    await open({ capabilities: ["identity", "account"] });
    provider.didit.mockClear();
    expect((await startHostedUpgrade(TOKEN, "https://x", sb, d.forward)).error).toBe("nothing_to_do");
    expect(provider.didit).not.toHaveBeenCalled();
  });
  it("sends the ID number only to a business the owner switched it on for, and names the allowed websites", async () => {
    Object.assign(tables["rails_partners"]![0]!, { embed_origins: ["https://keshonline.com"] });
    const out = await (await open()).json();
    expect(out.session.frame_origins).toEqual(["https://keshonline.com"]);
    const v = tables["rails_verifications"]![0]!;
    provider.didit.mockImplementation(async () => decision("Approved", v["id"]));
    await alert({ webhook_type: "status.updated", session_id: "ds1" });
    expect(sent.at(-1).data.person).toMatchObject({ full_name: "Ada Okafor" });
    expect(JSON.stringify(sent.at(-1))).not.toContain("document_details");
    expect(JSON.stringify(await (await readVerification(tables["rails_customers"]![0], d)).json())).not.toContain("document_details");
    Object.assign(tables["rails_partners"]![0]!, { identity_details: true });
    Object.assign(v, { notified_status: null });
    const read = await (await readVerification(tables["rails_customers"]![0], d)).json();
    expect(read.document_details).toMatchObject({ number: "A1" });
    expect(sent.at(-1).data.document_details).toMatchObject({ number: "A1" });
    expect(JSON.stringify(tables["rails_verifications"])).not.toContain('"A1"');
  });
  it("lets only the partner's listed websites frame the page", async () => {
    await open({ capabilities: ["account"] });
    expect(await framePolicyFor(TOKEN, sb)).toBe("frame-ancestors 'none'");
    Object.assign(tables["rails_partners"]![0]!, { embed_origins: ["https://app.getmonex.app", "http://evil.example", "https://x.example/path"] });
    expect(await framePolicyFor(TOKEN, sb)).toBe("frame-ancestors https://app.getmonex.app");
    expect(await framePolicyFor("nonsense", sb)).toBe("frame-ancestors 'none'");
  });
});
