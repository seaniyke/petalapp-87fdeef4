import { describe, expect, it } from "vitest";
import type { ZodType } from "zod";
import { MAX_TEST_CUSTOMERS, sandboxCall, testAlert, testCustomer, testSession } from "../rails/sandbox";
import { testRouteAllowed } from "../rails/console";

const seg = (p: string) => p.split("/").filter(Boolean);
const row = { id: "5f0c1c1e-2a55-4a6e-9a39-6a0c2f1f4a11", external_ref: "u-1", first_name: "Ada", last_name: "Obi", email: "ada@example.com", phone: "+2348012345678", country: "NG", created_at: "2027-01-01T10:00:00.000Z" };

describe("what a business in test mode may try with its key", () => {
  it("answers creating, finding and reading customers and opening the hosted page", () => {
    expect(sandboxCall("POST", seg("/customers"))).toBe("create_customer");
    expect(sandboxCall("GET", seg("/customers"))).toBe("list_customers");
    expect(sandboxCall("GET", seg("/customers/x"))).toBe("read_customer");
    expect(sandboxCall("POST", seg("/sessions"))).toBe("open_session");
  });
  it("answers naira cards, crypto payment requests, payments and marking one as paid", () => {
    const id = "5f0c1c1e-2a55-4a6e-9a39-6a0c2f1f4a11";
    for (const [m, p, call] of [["POST", "/customers/x/cardholder", "cardholder"], ["POST", "/customers/x/cards", "create_card"], ["GET", "/customers/x/cards", "list_cards"], ["GET", `/cards/${id}`, "read_card"], ["PATCH", `/cards/${id}`, "set_card"], ["POST", "/customers/x/crypto/activate", "activate_crypto"], ["POST", "/crypto/checkouts", "create_checkout"], ["GET", "/crypto/checkouts/x", "read_checkout"], ["POST", "/connect/payments", "create_payment"], ["GET", `/connect/payments/${id}`, "read_payment"], ["POST", "/test/pay", "test_pay"]] as const) expect(sandboxCall(m, seg(p))).toBe(call);
  });
  it("never answers a call that moves money, opens a bank account, checks identity, shows card details or pays anyone out", () => {
    const id = "5f0c1c1e-2a55-4a6e-9a39-6a0c2f1f4a11";
    for (const [m, p] of [["POST", "/transfers"], ["POST", "/customers/x/bank-account"], ["POST", "/customers/x/virtual-accounts"], ["POST", "/connect/payouts"], ["POST", "/connect/accounts"], ["POST", `/connect/payments/${id}/refunds`], ["POST", "/vas/airtime"], ["POST", "/identity/verify"], ["GET", "/customers/x/balance"], ["DELETE", "/customers/x"], ["GET", `/cards/${id}/secure`], ["GET", `/cards/${id}/token`], ["POST", `/cards/${id}/topup`], ["POST", `/cards/${id}/withdraw`], ["GET", "/cards/float"], ["POST", "/cards/float/topups"], ["GET", "/cards/usd/quote"]] as const) {
      expect(sandboxCall(m, seg(p))).toBeNull();
      expect(testRouteAllowed(m, seg(p))).toBe(false);
    }
  });
});

describe("a test customer", () => {
  const c = testCustomer(row);
  it("is marked as a test and keeps what the business sent", () => {
    expect(c.test).toBe(true);
    expect(c).toMatchObject({ id: row.id, external_ref: "u-1", first_name: "Ada", email: "ada@example.com" });
  });
  it("has no bank account, crypto account, verified identity or level above 0", () => {
    expect(c.bank_account).toBeNull();
    expect(c.banking).toEqual({ status: "unactivated", account_number: null });
    expect(c.crypto_account).toBe(false);
    expect(c.identity.status).toBe("unverified");
    expect(c.level).toBe(0);
  });
  it("is limited to a fixed number per business", () => expect(MAX_TEST_CUSTOMERS).toBe(50));
});

describe("a test session and a test alert", () => {
  it("points at the business's own page, is marked as a test and ends when asked", () => {
    const s = testSession({ id: "s", url: "https://usequarter.com/bank/acme", capabilities: ["identity"], return_url: null, minutes: 60, now: Date.parse("2027-01-01T10:00:00.000Z"), frame_origins: [] });
    expect(s).toMatchObject({ url: "https://usequarter.com/bank/acme", test: true, expires_at: "2027-01-01T11:00:00.000Z" });
  });
  it("is named as a test and carries no customer or payment", () => {
    expect(testAlert(0)).toEqual({ event: "test.ping", test: true, message: expect.any(String), created_at: "1970-01-01T00:00:00.000Z" });
  });
});

/** Just enough of the database for the calls test mode makes: one table of test customers and the business row. */
function fakeDb(partner: Record<string, unknown>) {
  const rows: Record<string, any>[] = [];
  const objects: Record<string, any>[] = [];
  const real: Record<string, any>[] = [];
  const touched: string[] = [];
  const query = (table: string) => {
    const filters: [string, unknown][] = [];
    let inserted: Record<string, any> | null = null, head = false, patch: Record<string, any> | null = null;
    const store = table === "rails_test_objects" ? objects : table === "rails_test_customers" ? rows : real;
    const match = () => (table === "rails_partners" ? [partner] : store).filter((r) => filters.every(([k, v]) => r[k] === v));
    const q: any = {
      select: (_c: string, o?: { head?: boolean }) => { head = Boolean(o?.head); return q; },
      eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
      order: () => q, range: () => q, or: () => q, limit: () => q,
      update: (r: Record<string, any>) => { patch = r; return q; },
      insert: (r: Record<string, any>) => { inserted = { id: `00000000-0000-4000-8000-${String(rows.length + objects.length + 1).padStart(12, "0")}`, created_at: "2027-01-01T10:00:00.000Z", ...r }; store.push(inserted); return q; },
      maybeSingle: async () => ({ data: inserted ?? match()[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => { if (patch) for (const r of match()) Object.assign(r, patch); return ok({ data: head ? null : match(), count: match().length, error: null }); },
    };
    return q;
  };
  return { rows, objects, real, touched, from: (t: string) => { touched.push(t); return query(t); } };
}

describe("test mode answers a customer and the hosted page without a provider", async () => {
  const { handleSandbox } = await import("../rails/sandbox.server");
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
  const person = { external_ref: "u-1", first_name: "Ada", last_name: "Obi", email: "ada@example.com", phone: "+2348012345678" };
  const setup = () => {
    const sb = fakeDb({ id: "p1", site_slug: "acme", site_host: null, embed_origins: ["https://app.acme.com"] });
    const alerts: any[] = [];
    const deps = {
      json, err: (status: number, error: string, message?: string) => json({ error, message }, status), db: async () => sb, origin: () => "https://usequarter.com", forward: async (_p: string, e: unknown) => { alerts.push(e); return true; },
      body: async <T,>(req: Request, schema: ZodType<T>) => { const r = schema.safeParse(await req.json()); return r.success ? r.data : json({ error: "invalid_request" }, 422); },
    };
    const call = async (m: string, path: string, body?: unknown) => {
      const res = await handleSandbox(new Request(`https://x.test${path}`, { method: m, ...(body ? { body: JSON.stringify(body) } : {}) }), m, path.split("?")[0]!.split("/").filter(Boolean), { id: "p1", webhook_url: "https://api.acme.com/q" }, deps as never);
      return res ? { status: res.status, data: await res.json() as any } : null;
    };
    return { sb, call, alerts };
  };

  it("creates a test customer once per external_ref and keeps only name and contact", async () => {
    const { sb, call } = setup();
    const first = await call("POST", "/customers", person);
    expect(first?.status).toBe(201);
    expect(first?.data.customer).toMatchObject({ external_ref: "u-1", test: true, bank_account: null });
    const again = await call("POST", "/customers", person);
    expect(again?.data).toMatchObject({ replayed: true, customer: { id: first?.data.customer.id } });
    expect(sb.rows).toHaveLength(1);
    expect(Object.keys(sb.rows[0] ?? {}).sort()).toEqual(["country", "created_at", "email", "external_ref", "first_name", "id", "last_name", "partner_id", "phone"]);
    expect(sb.touched.every((t) => t === "rails_test_customers")).toBe(true);
  });
  it("never reads or writes a real customer, card or payment table", async () => {
    const { sb, call } = setup();
    const made = await call("POST", "/customers", person);
    await call("POST", `/customers/${made?.data.customer.id}/cards`, { idempotency_key: "card-0001" });
    await call("POST", "/connect/payments", { amount: "5000", idempotency_key: "order-0001" });
    await call("POST", "/sessions", { customer_id: made?.data.customer.id });
    expect([...new Set(sb.touched)].sort()).toEqual(["rails_partners", "rails_test_customers", "rails_test_objects"]);
  });
  it("refuses the customer after the test limit", async () => {
    const { sb, call } = setup();
    for (let i = 0; i < MAX_TEST_CUSTOMERS; i++) sb.rows.push({ id: `x${i}`, partner_id: "p1", external_ref: `old-${i}` });
    const res = await call("POST", "/customers", person);
    expect(res).toMatchObject({ status: 403, data: { error: "test_limit_reached" } });
  });
  it("opens the business's own practice page for a test customer, and nothing for anyone else", async () => {
    const { call } = setup();
    const made = await call("POST", "/customers", person);
    const session = await call("POST", "/sessions", { customer_id: made?.data.customer.id });
    expect(session?.status).toBe(201);
    expect(session?.data).toMatchObject({ test: true, verification: null, session: { url: "https://usequarter.com/bank/acme", test: true, frame_origins: ["https://app.acme.com"] } });
    const stranger = await call("POST", "/sessions", { customer_id: "5f0c1c1e-2a55-4a6e-9a39-6a0c2f1f4a11" });
    expect(stranger).toMatchObject({ status: 404, data: { error: "customer_not_found" } });
  });
  it("marks a test crypto payment request paid once and sends one deposit alert marked as a test", async () => {
    const { call, alerts } = setup();
    const made = await call("POST", "/customers", person);
    const asked = await call("POST", "/crypto/checkouts", { customer_id: made?.data.customer.id, coin: "usdt", network: "trc20", amount: "10", idempotency_key: "checkout-0001", reference: "order-9" });
    expect(asked).toMatchObject({ status: 201, data: { test: true, checkout: { address: null, address_status: "test_mode", status: "pending" } } });
    const paid = await call("POST", "/test/pay", { checkout_id: asked?.data.checkout.id });
    expect(paid?.data).toMatchObject({ alert: "delivered", checkout: { status: "paid" } });
    expect(alerts).toEqual([expect.objectContaining({ type: "deposit.successful", test: true, data: expect.objectContaining({ kind: "crypto_deposit", checkout: expect.objectContaining({ id: asked?.data.checkout.id, reference: "order-9", status: "paid" }) }) })]);
    expect((await call("POST", "/test/pay", { checkout_id: asked?.data.checkout.id }))?.data).toMatchObject({ replayed: true, alert: "not_repeated" });
    expect(alerts).toHaveLength(1);
  });
  it("leaves the customer list and a customer it does not know to the ordinary read, so a trial product keeps its own customers", async () => {
    const { sb, call } = setup();
    expect((await call("GET", "/customers"))?.data).toMatchObject({ data: [], test: true });
    expect(await call("GET", "/customers/5f0c1c1e-2a55-4a6e-9a39-6a0c2f1f4a11")).toBeNull();
    sb.real.push({ id: "r1", partner_id: "p1" });
    expect(await call("GET", "/customers")).toBeNull();
  });
  it("leaves every other call to the ordinary test-mode rule", async () => {
    const { call } = setup();
    expect(await call("POST", "/transfers", {})).toBeNull();
    expect(await call("POST", "/connect/payouts", {})).toBeNull();
  });
  it("makes a test card once per key, with no number to show, and freezes it", async () => {
    const { call } = setup();
    const made = await call("POST", "/customers", person);
    const id = made?.data.customer.id;
    expect((await call("POST", `/customers/${id}/cards`, { idempotency_key: "card-0001" }))?.data.card).toMatchObject({ masked_pan: "000000******0000", status: "active", balance: "0.00", funding: "account" });
    const again = await call("POST", `/customers/${id}/cards`, { idempotency_key: "card-0001" });
    expect(again).toMatchObject({ status: 200, data: { replayed: true, test: true } });
    const frozen = await call("PATCH", `/cards/${again?.data.card.id}`, { status: "inactive" });
    expect(frozen?.data.card.status).toBe("inactive");
    expect((await call("GET", `/customers/${id}/cards`))?.data.data).toHaveLength(1);
    expect(await call("POST", `/customers/${id}/cards`, { idempotency_key: "card-0002", currency: "USD" })).toMatchObject({ status: 403, data: { error: "approval_required" } });
  });
  it("makes a test payment with nowhere to pay, marks it paid once and sends one alert marked as a test", async () => {
    const { call, alerts } = setup();
    const made = await call("POST", "/connect/payments", { amount: "5000", idempotency_key: "order-0001", reference: "order-1" });
    expect(made).toMatchObject({ status: 201, data: { test: true, payment: { amount: "5000.00", status: "awaiting", pay_to: null } } });
    const paid = await call("POST", "/test/pay", { payment_id: made?.data.payment.id });
    expect(paid?.data).toMatchObject({ alert: "delivered", payment: { status: "held" } });
    expect(alerts).toEqual([expect.objectContaining({ type: "connect.payment.paid", test: true, data: expect.objectContaining({ id: made?.data.payment.id, amount: "5000.00", reference: "order-1" }) })]);
    expect((await call("POST", "/test/pay", { payment_id: made?.data.payment.id }))?.data).toMatchObject({ replayed: true, alert: "not_repeated" });
    expect(alerts).toHaveLength(1);
    expect((await call("GET", `/connect/payments/${made?.data.payment.id}`))?.data.payment.status).toBe("held");
  });
});
