import { beforeEach, describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const state = vi.hoisted(() => ({
  rows: [] as any[],
  receipts: [] as any[],
  partner: "00000000-0000-0000-0000-000000000001",
  provider: vi.fn(),
  rpc: vi.fn(),
  fetch: vi.fn(),
  insertError: false,
  pooled: false,
  wallet: false,
}));
vi.mock("../rails/providers.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../rails/providers.server")>()),
  safeHaven: state.provider,
  safeEqual: (a: string, b: string) => a === b,
  hmacHex: async (a: string, b: string) => `${a}:${b}`,
  sha256Hex: async (s: string) => s,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: state.rpc,
    from(table: string) {
      let op = "select",
        value: any,
        list = false,
        filters: Record<string, unknown> = {}, upperBounds: Record<string, string> = {};
      const resolve = () => {
        if (table === "rails_customers")
          return {
            data:
              filters["partner_id"] === state.partner &&
              filters["id"] === "00000000-0000-0000-0000-000000000002"
                ? state.wallet ? { id: filters["id"], safehaven_account_number: null, pooled: false, account_type: "individual" } : state.pooled
                  ? { id: filters["id"], safehaven_account_number: null, pooled: true }
                  : { id: filters["id"], safehaven_account_number: "1234567890" }
                : null,
            error: null,
          };
        if (table === "rails_partners")
          return {
            data: {
              webhook_url: "https://custard.example/webhook",
              webhook_secret: "receiver-secret",
            },
            error: null,
          };
        const rows = table === "rails_collections" ? state.rows : state.receipts;
        if (op === "insert") {
          if (state.insertError) return { data: null, error: { code: "42501" } };
          if (
            rows.some(
              (r) =>
                r.partner_id === value.partner_id &&
                (r.idempotency_key === value.idempotency_key ||
                  r.external_reference === value.external_reference),
            )
          )
            return { data: null, error: { code: "23505" } };
          const r = {
            id: "00000000-0000-0000-0000-000000000003",
            status: "provisioning",
            created_at: new Date().toISOString(),
            ...value,
          };
          rows.push(r);
          return { data: r, error: null };
        }
        const hits = rows.filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v) && Object.entries(upperBounds).every(([k, v]) => Date.parse(r[k]) <= Date.parse(v)));
        if (op === "update") hits.forEach((r) => Object.assign(r, value));
        return { data: list ? hits : (hits[0] ?? null), error: null };
      };
      const q: any = {
        select: () => q,
        insert: (v: any) => {
          op = "insert";
          value = v;
          return q;
        },
        update: (v: any) => {
          op = "update";
          value = v;
          return q;
        },
        limit: () => {
          list = true;
          return q;
        },
        order: () => q,
        lte: (k: string, v: string) => { upperBounds[k] = v; return q; },
        eq: (k: string, v: unknown) => {
          filters[k] = v;
          return q;
        },
        is: (k: string, v: unknown) => {
          filters[k] = v;
          return q;
        },
        maybeSingle: async () => resolve(),
        single: async () => resolve(),
        then: (yes: any, no: any) => Promise.resolve(resolve()).then(yes, no),
      };
      return q;
    },
  },
}));
import {
  handleCollections,
  handleCollectionWebhook,
  collectionView,
  verifiedPayment,
  receiptEvent,
  releaseExpiredCollections,
} from "../rails/collections.server";
const customer = "00000000-0000-0000-0000-000000000002",
  id = "00000000-0000-0000-0000-000000000003";
const input = {
  customer_id: customer,
  amount: "5000.00",
  external_reference: "order-123",
  idempotency_key: "checkout-123",
};
describe("unverified wallet collections", () => {
  it("opens a temporary account settling into Hashit and deducts a flat 100 naira", async () => {
    state.wallet = true;
    process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0110000009";
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { data: { _id: "wallet-va", accountNumber: "1111111111", accountName: "Wallet", expiryDate: "2099-01-01T00:00:00Z" } } });
    const res = await post({ ...input, amount: "50000.00" });
    expect(res.status).toBe(201);
    const result = await res.json();
    expect(result.collection).toMatchObject({ fee: "100.00", credited_amount: "49900.00", funding: "wallet" });
    expect(state.provider).toHaveBeenCalledWith("POST", "/virtual-accounts", expect.objectContaining({ settlementAccount: expect.objectContaining({ accountNumber: "0110000009" }) }));
    expect(state.rows[0]).toMatchObject({ wallet: true, fee: "100.00" });
  });
  it("does not open a deposit of more than 100,000 or one consumed by the fee", async () => {
    state.wallet = true;
    process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0110000009";
    expect((await post({ ...input, amount: "100001" })).status).toBe(422);
    expect((await post({ ...input, amount: "100" })).status).toBe(422);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("releases expired capacity only after the provider confirms expiry and no payment", async () => {
    state.rows.push({ id: "expired-row", partner_id: state.partner, customer_id: customer, wallet: true, status: "pending", capacity_released_at: null, expires_at: "2026-01-01T00:00:00Z", provider_account_id: "expired-va" });
    state.provider.mockResolvedValueOnce({ ok: true, data: { data: { _id: "expired-va", status: "Expired" } } }).mockResolvedValueOnce({ ok: true, data: { data: null } });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await releaseExpiredCollections(supabaseAdmin, state.partner, customer);
    expect(state.rows[0].capacity_released_at).not.toBeNull();
    expect(state.provider).toHaveBeenCalledTimes(2);
  });
  it("never frees an expired-looking reservation after an uncertain provider read", async () => {
    state.rows.push({ id: "expired-row", partner_id: state.partner, customer_id: customer, wallet: true, status: "pending", capacity_released_at: null, expires_at: "2026-01-01T00:00:00Z", provider_account_id: "expired-va" });
    state.provider.mockResolvedValueOnce({ ok: true, data: { data: { _id: "expired-va", status: "Expired" } } }).mockResolvedValueOnce({ ok: false, status: 502 });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await releaseExpiredCollections(supabaseAdmin, state.partner, customer);
    expect(state.rows[0].capacity_released_at).toBeNull();
  });
});
const account = {
  _id: "provider-va",
  accountNumber: "1111111111",
  accountName: "CUSTARD MERCHANT",
  expiryDate: "2099-01-01T00:00:00Z",
};
const c = {
  id,
  partner_id: state.partner,
  customer_id: customer,
  provider_account_id: "provider-va",
  account_number: account.accountNumber,
  amount: "5000.00",
  status: "pending",
  expires_at: account.expiryDate,
};
const payment = {
  virtualAccount: { _id: "provider-va" },
  creditAccountNumber: account.accountNumber,
  status: "Completed",
  isReversed: false,
  responseCode: "00",
  amount: 5000,
  sessionId: "session-123",
  createdAt: "2026-12-13T15:00:00Z",
};
function post(body: unknown = input, partner = state.partner) {
  return handleCollections(
    new Request("https://api.custardai.dev/api/public/rails/v1/collections", {
      method: "POST",
      body: JSON.stringify(body),
    }),
    ["collections"],
    partner,
  );
}
function webhook(token = `secret-token-long:collection:${id}`) {
  return handleCollectionWebhook(
    new Request(
      `https://api.custardai.dev/api/public/rails/webhooks/collections?id=${id}&token=${encodeURIComponent(token)}`,
      {
        method: "POST",
        body: JSON.stringify({
          type: "virtualAccount.transfer",
          data: { amount: 99999, status: "Completed" },
        }),
      },
    ),
  );
}
beforeEach(() => {
  state.rows = [];
  state.receipts = [];
  state.insertError = false;
  state.pooled = false;
  state.wallet = false;
  delete process.env["SAFEHAVEN_REVENUE_ACCOUNT"];
  state.provider.mockReset();
  state.rpc.mockReset().mockImplementation(async (name: string) => ({ data: name === "rails_wallet_cap" ? 100000 : null, error: null }));
  state.fetch.mockReset();
  vi.stubGlobal("fetch", state.fetch);
  process.env["RAILS_WEBHOOK_TOKEN"] = "secret-token-long";
  process.env["SAFEHAVEN_BASE_URL"] = "https://api.safehavenmfb.com";
  state.provider.mockResolvedValue({
    ok: true,
    status: 200,
    data: { statusCode: 200, data: account },
  });
  state.fetch.mockResolvedValue(new Response("ok"));
});
describe("collections contract", () => {
  it("creates an exact-amount account settling only to the owned business account", async () => {
    const r = await post();
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({
      collection: { status: "pending", amount: "5000.00", account_number: account.accountNumber },
    });
    expect(state.provider).toHaveBeenCalledWith(
      "POST",
      "/virtual-accounts",
      expect.objectContaining({
        amountControl: "Fixed",
        amount: 5000,
        validFor: 1800,
        externalReference: id,
        settlementAccount: { bankCode: "090286", accountNumber: "1234567890" },
      }),
    );
    expect(
      JSON.stringify(
        await (
          await handleCollections(
            new Request("https://api.custardai.dev"),
            ["collections", id],
            state.partner,
          )
        ).json(),
      ),
    ).not.toContain("callbackUrl");
  });
  it("settles a pooled company customer's payments into the platform account from server settings", async () => {
    state.pooled = true;
    // Not configured: refuse rather than guess an account.
    expect((await post()).status).toBe(409);
    expect(state.provider).not.toHaveBeenCalled();
    process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0110000009";
    expect((await post()).status).toBe(201);
    expect(state.provider).toHaveBeenCalledWith(
      "POST",
      "/virtual-accounts",
      expect.objectContaining({
        settlementAccount: { bankCode: "090286", accountNumber: "0110000009" },
      }),
    );
  });
  it("uses the provider sandbox default when its base URL is unset", async () => {
    delete process.env["SAFEHAVEN_BASE_URL"];
    expect((await post()).status).toBe(201);
    expect(state.provider).toHaveBeenCalledWith(
      "POST",
      "/virtual-accounts",
      expect.objectContaining({
        settlementAccount: { bankCode: "999240", accountNumber: "1234567890" },
      }),
    );
  });
  it("replays without creating another provider account and rejects changed parameters", async () => {
    await post();
    expect((await post()).status).toBe(200);
    expect(state.provider).toHaveBeenCalledTimes(1);
    expect((await post({ ...input, amount: "6000" })).status).toBe(409);
  });
  it("isolates other partners and forbids caller settlement/callback injection", async () => {
    expect((await post(input, "other-partner")).status).toBe(404);
    expect((await post({ ...input, settlement_account: "9999999999" })).status).toBe(422);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("reserves concurrently before calling the provider", async () => {
    const rs = await Promise.all([post(), post()]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 202]);
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
  it("does not issue a provider account when persistence fails", async () => {
    state.insertError = true;
    expect((await post()).status).toBe(503);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it.each(["0", "1.50", "2147483648"])("rejects invalid provider amount %s", async (amount) => {
    expect((await post({ ...input, amount })).status).toBe(422);
  });
  it("keeps uncertain provisioning and never automatically resends", async () => {
    state.provider.mockRejectedValue(new Error("lost response"));
    expect((await post()).status).toBe(202);
    expect((await post()).status).toBe(202);
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
  it("shows expiry without falsely treating it as a paid collection", () => {
    expect(collectionView({ ...c, expires_at: "2020-01-01T00:00:00Z" }).status).toBe("expired");
    expect(
      collectionView({ ...c, status: "succeeded", expires_at: "2020-01-01T00:00:00Z" }).status,
    ).toBe("succeeded");
  });
  it("rejects webhook tokens before reading or verifying payment", async () => {
    expect((await webhook("bad")).status).toBe(401);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("confirms with the provider amount, not untrusted webhook money", async () => {
    state.rows.push({ ...c });
    state.provider.mockResolvedValue({ ok: true, data: { data: payment } });
    state.rpc.mockResolvedValue({
      data: {
        id: "receipt-1",
        collection_id: id,
        amount: 5000,
        status: "succeeded",
        delivery_attempts: 0,
        delivered_at: null,
        next_delivery_at: new Date().toISOString(),
      },
      error: null,
    });
    expect((await webhook()).status).toBe(200);
    expect(state.rpc).toHaveBeenCalledWith(
      "confirm_rails_collection",
      expect.objectContaining({ p_amount: "5000", p_session: "session-123" }),
    );
    expect(state.fetch).toHaveBeenCalledWith(
      "https://custard.example/webhook",
      expect.objectContaining({
        headers: expect.objectContaining({ "X-Rails-Delivery": "receipt-1" }),
      }),
    );
  });
  it.each([
    { status: "Created" },
    { isReversed: true },
    { responseCode: "99" },
    { virtualAccount: "another-account" },
    { creditAccountNumber: "2222222222" },
    { sessionId: "" },
  ])("never confirms unverified payment %j", async (change) => {
    state.rows.push({ ...c });
    state.provider.mockResolvedValue({ ok: true, data: { data: { ...payment, ...change } } });
    expect((await webhook()).status).toBe(503);
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("keeps failed receiver delivery durable for the scheduled retry", async () => {
    state.rows.push({ ...c });
    const r = {
      id: "receipt-1",
      amount: 5000,
      status: "succeeded",
      delivery_attempts: 0,
      delivered_at: null,
      next_delivery_at: new Date().toISOString(),
    };
    state.receipts.push(r);
    state.provider.mockResolvedValue({ ok: true, data: { data: payment } });
    state.rpc.mockResolvedValue({ data: r, error: null });
    state.fetch.mockResolvedValue(new Response("down", { status: 500 }));
    expect((await webhook()).status).toBe(200);
    expect(state.receipts[0]).toMatchObject({
      delivered_at: null,
      delivery_attempts: 1,
      next_delivery_at: expect.any(String),
    });
  });
  it("repeated callbacks respect the saved notification backoff", async () => {
    state.rows.push({ ...c });
    state.provider.mockResolvedValue({ ok: true, data: { data: payment } });
    state.rpc.mockResolvedValue({
      data: {
        id: "receipt-1",
        amount: 5000,
        status: "succeeded",
        delivery_attempts: 1,
        delivered_at: null,
        next_delivery_at: "2099-01-01T00:00:00Z",
      },
      error: null,
    });
    expect((await webhook()).status).toBe(200);
    expect(state.fetch).not.toHaveBeenCalled();
  });
  it("lets only the owning partner explicitly retry a failed notification", async () => {
    state.rows.push({ ...c });
    const r = {
      id: "receipt-1",
      collection_id: id,
      amount: 5000,
      status: "succeeded",
      delivery_attempts: 7,
      delivered_at: null,
      next_delivery_at: "9999-12-31T00:00:00Z",
    };
    state.receipts.push(r);
    const req = () =>
      new Request(
        "https://api.custardai.dev/api/public/rails/v1/collections/" + id + "/retry-notifications",
        { method: "POST" },
      );
    expect(
      (await handleCollections(req(), ["collections", id, "retry-notifications"], "other-partner"))
        .status,
    ).toBe(404);
    expect(state.fetch).not.toHaveBeenCalled();
    expect(
      (await handleCollections(req(), ["collections", id, "retry-notifications"], state.partner))
        .status,
    ).toBe(200);
    expect(state.receipts[0]).toMatchObject({
      delivery_attempts: 1,
      delivered_at: expect.any(String),
    });
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("uses stable receipt identity and excludes cardholder or provider personal records", () => {
    const e = receiptEvent(
      { id: "receipt", status: "review", amount: 6000, reason: "amount_mismatch" },
      c,
    );
    expect(e).toMatchObject({ id: "receipt", type: "collection.review" });
    expect(JSON.stringify(e)).not.toContain("provider_account_id");
    expect(verifiedPayment(c, payment)?.amount).toBe("5000");
  });
});

let sql: PGlite;
beforeAll(async () => {
  sql = new PGlite();
  await sql.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE TABLE rails_partners(id uuid PRIMARY KEY);CREATE TABLE rails_customers(id uuid PRIMARY KEY);
CREATE TABLE rails_transactions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),partner_id uuid,customer_id uuid,kind text,provider text,provider_ref text,idempotency_key text,currency text,amount numeric,fee numeric,partner_share numeric,platform_share numeric,status text,details jsonb,UNIQUE(partner_id,idempotency_key));`);
  await sql.exec(readFileSync("drizzle/migrations/0014_rails_collections.sql", "utf8"));
  await sql.query("INSERT INTO rails_partners VALUES($1)", [state.partner]);
  await sql.query("INSERT INTO rails_customers VALUES($1)", [customer]);
}, 60000);
afterAll(async () => {
  await sql?.close();
});
let n = 10;
async function collection(amount = 5000) {
  const v = `00000000-0000-0000-0000-${String(n++).padStart(12, "0")}`;
  await sql.query(
    `INSERT INTO rails_collections(id,partner_id,customer_id,amount,validity_minutes,external_reference,idempotency_key,request_hash,settlement_account,status) VALUES($1::uuid,$2,$3,$4,30,$1::text,$1::text,'hash','1234567890','pending')`,
    [v, state.partner, customer, amount],
  );
  return v;
}
async function confirm(v: string, session: string, amount = 5000) {
  return (
    await sql.query<any>(
      `SELECT * FROM confirm_rails_collection($1,$2,$3,'2026-12-13T15:00:00Z')`,
      [v, session, amount],
    )
  ).rows[0];
}
describe("atomic collection ledger (real Postgres)", () => {
  it("concurrent callbacks create one receipt and one credit", async () => {
    const v = await collection();
    const rs = await Promise.all([confirm(v, "sql-session-1"), confirm(v, "sql-session-1")]);
    expect(rs[0].id).toBe(rs[1].id);
    const rows = await sql.query(
      `SELECT * FROM rails_transactions WHERE details->>'collection_id'=$1`,
      [v],
    );
    expect(rows.rows).toHaveLength(1);
    expect(rs[0].status).toBe("succeeded");
  });
  it("an amount mismatch goes to review, never fulfills the order", async () => {
    const v = await collection();
    expect(await confirm(v, "sql-session-2", 4900)).toMatchObject({
      status: "review",
      reason: "amount_mismatch",
      transaction_id: null,
    });
    expect(
      (await sql.query<any>("SELECT status FROM rails_collections WHERE id=$1", [v])).rows[0]
        .status,
    ).toBe("pending");
  });
  it("an additional real transfer does not fulfill or credit the order twice", async () => {
    const v = await collection();
    await confirm(v, "sql-session-3");
    expect(await confirm(v, "sql-session-4")).toMatchObject({
      status: "review",
      reason: "additional_payment",
      transaction_id: null,
    });
  });
  it("cannot use another collection’s payment session", async () => {
    const a = await collection(),
      b = await collection();
    await confirm(a, "sql-session-5");
    await expect(confirm(b, "sql-session-5")).rejects.toThrow("session_conflict");
  });
  it("rolls back the receipt and paid state when the ledger write fails", async () => {
    const v = await collection();
    await sql.query(`INSERT INTO rails_transactions(partner_id,idempotency_key) VALUES($1,$2)`, [
      state.partner,
      `collection:${v}`,
    ]);
    await expect(confirm(v, "sql-session-6")).rejects.toThrow();
    expect(
      (await sql.query<any>("SELECT status FROM rails_collections WHERE id=$1", [v])).rows[0]
        .status,
    ).toBe("pending");
    expect(
      (await sql.query("SELECT * FROM rails_collection_receipts WHERE collection_id=$1", [v])).rows,
    ).toHaveLength(0);
  });
});
