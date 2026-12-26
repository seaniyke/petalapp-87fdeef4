import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  events: [] as Record<string, unknown>[],
  alerts: [] as Record<string, any>[],
  transactions: [] as Record<string, unknown>[],
  customers: [] as Record<string, unknown>[],
  partner: {
    id: "partner-monex", name: "Monex", status: "active", revenue_share_pct: 80,
    fee_schedule: {}, webhook_url: "https://monex.example/rails-webhook", webhook_secret: "whsec_monex_test",
  } as Record<string, unknown>,
  eventError: null as { code?: string } | null,
  partnerFetch: vi.fn(),
}));

async function digest(algorithm: string, value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest(algorithm, new TextEncoder().encode(value));
}
async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
}

vi.mock("@/server/service-api.server", () => ({
  json: (data: unknown, status = 200) => Response.json(data, { status }),
  verifyServiceKey: () => null,
}));
vi.mock("../rails/providers.server", () => ({
  hmacHex: hmac,
  safeEqual: (a: string, b: string) => a === b,
  sha256Hex: async (value: string) => Array.from(new Uint8Array(await digest("SHA-256", value)), b => b.toString(16).padStart(2, "0")).join(""),
  safeHaven: vi.fn(), quidax: vi.fn(), safeHavenConfigured: () => true, quidaxConfigured: () => true, randomToken: () => "unused",
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from(table: string) {
    const filters: Record<string, unknown> = {};
    let operation: "select" | "insert" | "update" = "select";
    let values: Record<string, unknown> | null = null;
    const resolve = () => {
      if (table === "rails_webhook_events") {
        if (operation === "insert") {
          if (state.eventError) return { data: null, error: state.eventError };
          if (state.events.some(e => e.provider === values?.provider && e.event_id === values?.event_id)) return { data: null, error: { code: "23505" } };
          state.events.push({ ...values });
          return { data: values, error: null };
        }
        if (operation === "update") {
          for (const event of state.events) if (event.provider === filters.provider && event.event_id === filters.event_id) Object.assign(event, values);
          return { data: null, error: null };
        }
        return { data: state.events.find(e => e.provider === filters.provider && e.event_id === filters.event_id) ?? null, error: null };
      }
      // The kept alerts: one per payment and result, sent until the receiver accepts.
      if (table === "rails_wallet_events") {
        if (operation === "insert") {
          if (!state.alerts.some(a => a.transaction_id === values?.transaction_id && a.status === values?.status))
            state.alerts.push({ id: `alert-${state.alerts.length + 1}`, attempts: 0, next_attempt_at: "2000-01-01T00:00:00.000Z", delivered_at: null, ...values });
          return { data: null, error: null };
        }
        if (operation === "update") {
          const target = state.alerts.find(a => a.id === filters.id && (filters.next_attempt_at === undefined || a.next_attempt_at === filters.next_attempt_at));
          if (target) Object.assign(target, values);
          return { data: target ? { id: target.id } : null, error: null };
        }
        return { data: state.alerts.filter(a => a.delivered_at === null && a.next_attempt_at <= String(filters["lte:next_attempt_at"] ?? "9999") && (filters.partner_id === undefined || a.partner_id === filters.partner_id)), error: null };
      }
      if (table === "rails_transactions") {
        if (operation === "insert") {
          const row = { id: `rails-tx-${state.transactions.length + 1}`, ...values };
          state.transactions.push(row);
          return { data: row, error: null };
        }
        const row = state.transactions.find(tx => Object.entries(filters).every(([key, value]) =>
          key === "reference" ? tx["provider_ref"] === value || tx["idempotency_key"] === value :
          key === "details->>provider_reference" ? (tx["details"] as any)?.provider_reference === value : tx[key] === value));
        if (operation === "update") {
          // A status-conditional write: only a row still in the named state is changed.
          const target = state.transactions.find(tx => tx["id"] === filters["id"] && (filters["status"] === undefined || tx["status"] === filters["status"]));
          if (target) Object.assign(target, values);
          return { data: target ?? null, error: null };
        }
        return { data: row ?? null, error: null };
      }
      if (table === "rails_customers") {
        return { data: state.customers.find(c => c.safehaven_account_number === filters.safehaven_account_number) ?? null, error: null };
      }
      if (table === "rails_partners") return { data: state.partner.id === filters.id ? state.partner : null, error: null };
      return { data: null, error: null };
    };
    const query = {
      select: (_?: string) => query,
      insert: (input: Record<string, unknown>) => { operation = "insert"; values = input; return query; },
      update: (input: Record<string, unknown>) => { operation = "update"; values = input; return query; },
      upsert: (input: Record<string, unknown>) => { operation = "insert"; values = input; return query; },
      is: (_k: string, _v: unknown) => query,
      lte: (key: string, value: unknown) => { filters[`lte:${key}`] = value; return query; },
      order: () => query,
      limit: () => query,
      eq: (key: string, value: unknown) => { filters[key] = value; return query; },
      or: (expression: string) => { filters["reference"] = expression.split(",")[0]?.split(".eq.")[1]; return query; },
      maybeSingle: async () => resolve(),
      single: async () => resolve(),
      then: (yes: (value: unknown) => unknown, no?: (reason: unknown) => unknown) => Promise.resolve(resolve()).then(yes, no),
    };
    return query;
  },
  // The database's one settlement format, as migration 0095 builds it.
  rpc: async (name: string, args: Record<string, unknown>) => {
    if (name !== "rails_enqueue_tx_event") return { data: null, error: null };
    const t = state.transactions.find(tx => tx["id"] === args["p_tx"]) as Record<string, any> | undefined;
    if (!t || !["successful", "failed"].includes(t["status"])) return { data: false, error: null };
    if (state.alerts.some(a => a.transaction_id === t["id"] && a.status === t["status"])) return { data: false, error: null };
    const known = ["Insufficient funds.", "Invalid beneficiary account.", "Provider timeout.", "Destination bank unavailable."];
    state.alerts.push({ id: `alert-${state.alerts.length + 1}`, attempts: 0, next_attempt_at: "2000-01-01T00:00:00.000Z", delivered_at: null, partner_id: t["partner_id"], transaction_id: t["id"], status: t["status"],
      payload: { type: `transaction.${t["status"]}`, data: { id: t["id"], customer_id: t["customer_id"], idempotency_key: t["idempotency_key"], kind: t["kind"], amount: String(t["amount"]), currency: t["currency"], fee: String(t["fee"]),
        status: t["status"], provider_ref: t["provider_ref"], created_at: t["created_at"], updated_at: t["updated_at"],
        reason: t["status"] === "failed" ? (known.includes(t["details"]?.alert_reason) ? t["details"].alert_reason : "Provider rejected the transaction.") : null,
        transfer_id: ["wallet_transfer", "wallet_receipt", "bank_transfer"].includes(t["kind"]) ? t["details"]?.transfer_id ?? t["id"] : t["details"]?.transfer_id ?? null } } });
    return { data: true, error: null };
  },
} }));

import { handleRailsWebhook } from "../rails/router.server";

const token = "hashit-forwarding-test-token";
const credit = {
  eventType: "account.credit",
  type: "transfer",
  data: {
    _id: "safehaven-event-1", sessionId: "100033261005164021958568653551",
    paymentReference: "100033261005164021958568653551", creditAccountNumber: "0000000000",
    creditAccountName: "HASHIT / TEST CUSTOMER", debitAccountName: "TEST SENDER",
    amount: 5000, status: "Completed", isReversed: false,
  },
};

function post(payload: unknown, authToken = token) {
  return handleRailsWebhook(new Request(`https://api.custardai.dev/api/public/rails/webhooks/safehaven?token=${authToken}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  }), "safehaven");
}

beforeEach(() => {
  state.events = [];
  state.alerts = [];
  state.transactions = [];
  state.customers = [{ id: "customer-monex", partner_id: "partner-monex", safehaven_account_number: "0000000000" }];
  state.eventError = null;
  state.partnerFetch = vi.fn(async () => new Response("ok", { status: 200 }));
  vi.stubGlobal("fetch", state.partnerFetch);
  process.env["RAILS_WEBHOOK_TOKEN"] = token;
});

describe("Hashit-forwarded Safe Haven deposits", () => {
  it("books the official account.credit payload and sends Monex a signed deposit alert", async () => {
    const response = await post(credit);
    expect(response.status).toBe(200);
    expect(state.events[0]).toMatchObject({ event_type: "account.credit", event_id: "safehaven-event-1", processed_at: expect.any(String) });
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({
      partner_id: "partner-monex", customer_id: "customer-monex", kind: "bank_deposit",
      provider: "safehaven", amount: "5000", fee: "0.00", partner_share: "0.00", platform_share: "0.00", status: "successful",
    });
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
    const [url, init] = state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://monex.example/rails-webhook");
    const event = JSON.parse(String(init.body));
    expect(event).toMatchObject({ type: "deposit.successful", data: { id: "rails-tx-1", customer_id: "customer-monex", amount: "5000", currency: "ngn", fee: "0.00", status: "successful" } });
    const signature = String((init.headers as Record<string, string>)["X-Rails-Signature"]);
    const [t, s] = signature.split(",").map(part => part.split("=")[1]);
    expect(s).toBe(await hmac("whsec_monex_test", `${t}.${String(init.body)}`));
  });

  it("deduplicates Hashit retries without a second ledger row or Monex alert", async () => {
    expect((await post(credit)).status).toBe(200);
    const retry = await post(credit);
    expect(await retry.json()).toEqual({ ok: true, duplicate: true });
    expect(state.transactions).toHaveLength(1);
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
  });

  it("stores but does not book deposits for unrelated Hashit accounts", async () => {
    const response = await post({ ...credit, data: { ...credit.data, creditAccountNumber: "9999999999" } });
    expect(response.status).toBe(200);
    expect(state.events).toHaveLength(1);
    expect(state.transactions).toHaveLength(0);
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });

  it("does not turn an account.debit into a deposit", async () => {
    const response = await post({ ...credit, eventType: "account.debit", data: { ...credit.data, type: "Outwards" } });
    expect(response.status).toBe(200);
    expect(state.transactions).toHaveLength(0);
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });

  it("rejects a bad forwarding token before storing anything", async () => {
    const response = await post(credit, "wrong-token");
    expect(response.status).toBe(401);
    expect(state.events).toHaveLength(0);
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });

  it("does not disguise webhook storage failures as duplicate events", async () => {
    state.eventError = { code: "42501" };
    const response = await post(credit);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "webhook_store_failed" });
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });
});

describe("Partner transaction settlement payloads", () => {
  beforeEach(() => {
    state.transactions = [{
      id: "rails-transfer-1", partner_id: "partner-monex", customer_id: "customer-monex",
      provider: "safehaven", provider_ref: "nip-reference", idempotency_key: "custard-transfer-001",
      kind: "bank_transfer", amount: "100.00", currency: "ngn", fee: "15.00",
      status: "pending", created_at: "2026-12-13T19:53:00.000Z",
    }];
  });

  it("sends correlation fields inside data and signs the exact successful payload", async () => {
    expect((await post({ data: { id: "settlement-1", reference: "nip-reference", status: "Completed" } })).status).toBe(200);
    const call = state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit] | undefined;
    if (!call) throw new Error("Missing partner delivery");
    const init = call[1];
    const event = JSON.parse(String(init.body));
    expect(event).toEqual({ id: expect.any(String), type: "transaction.successful", data: {
      id: "rails-transfer-1", customer_id: "customer-monex", idempotency_key: "custard-transfer-001",
      kind: "bank_transfer", amount: "100.00", currency: "ngn", fee: "15.00",
      status: "successful", provider_ref: "nip-reference", created_at: "2026-12-13T19:53:00.000Z", updated_at: expect.any(String), transfer_id: "rails-transfer-1",
    } });
    expect((init.headers as Record<string, string>)["X-Rails-Delivery"]).toBe(event.id);
    expect(state.transactions[0]?.["updated_at"]).toBe(event.data.updated_at);
    const signature = String((init.headers as Record<string, string>)["X-Rails-Signature"]);
    const [t, s] = signature.split(",").map(part => part.split("=")[1]);
    expect(s).toBe(await hmac("whsec_monex_test", `${t}.${String(init.body)}`));
  });

  it("sends a safe failure reason without raw provider fields", async () => {
    expect((await post({ data: { id: "settlement-2", reference: "nip-reference", status: "failed",
      message: "Insufficient funds for account 1234567890", token: "private-provider-token" } })).status).toBe(200);
    const call = state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit] | undefined;
    if (!call) throw new Error("Missing partner delivery");
    const event = JSON.parse(String(call[1].body));
    expect(event.type).toBe("transaction.failed");
    expect(event.data.idempotency_key).toBe("custard-transfer-001");
    expect(event.data.reason).toBe("Insufficient funds.");
    expect(JSON.stringify(event)).not.toContain("1234567890");
    expect(JSON.stringify(event)).not.toContain("private-provider-token");
  });
});

describe("Alerts are kept until the business accepts them", () => {
  it("a deposit alert the receiver refused is kept and sent again, with the same delivery id, without booking twice", async () => {
    state.partnerFetch = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", state.partnerFetch);
    expect((await post(credit)).status).toBe(200);
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
    expect(state.alerts).toHaveLength(1);
    expect(state.alerts[0]?.delivered_at).toBeNull();
    const first = JSON.parse(String((state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    // The receiver is back; the next pass sends the kept alert.
    state.partnerFetch = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", state.partnerFetch);
    state.alerts[0]!.next_attempt_at = "2000-01-01T00:00:00.000Z";
    const { drainWalletEvents } = await import("../rails/wallet.server");
    await drainWalletEvents();
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
    const again = JSON.parse(String((state.partnerFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(again).toEqual(first);
    expect(again.type).toBe("deposit.successful");
    expect(state.alerts[0]?.delivered_at).not.toBeNull();
    expect(state.transactions).toHaveLength(1);
    // The provider repeating its event changes nothing.
    expect(await (await post(credit)).json()).toEqual({ ok: true, duplicate: true });
    expect(state.partnerFetch).toHaveBeenCalledTimes(1);
  });

  it("an event cut off before it was finished is handled again, booking the deposit once", async () => {
    expect((await post(credit)).status).toBe(200);
    // As if the first request died after booking: the event was never marked handled and is old.
    Object.assign(state.events[0]!, { processed_at: null, created_at: "2026-12-01T00:00:00.000Z" });
    state.alerts = [];
    const retry = await post(credit);
    expect(await retry.json()).toEqual({ ok: true });
    expect(state.transactions).toHaveLength(1);
    expect(state.alerts).toHaveLength(1);
    expect(state.alerts[0]?.payload.type).toBe("deposit.successful");
    expect(state.events[0]?.["processed_at"]).toEqual(expect.any(String));
  });

  it("a second event still being handled is left to the request that has it", async () => {
    expect((await post(credit)).status).toBe(200);
    Object.assign(state.events[0]!, { processed_at: null, created_at: new Date().toISOString() });
    const retry = await post(credit);
    expect(retry.status).toBe(202);
    expect(state.transactions).toHaveLength(1);
  });
});

describe("A late alert never reopens a finished payment", () => {
  beforeEach(() => {
    state.transactions = [{
      id: "rails-send-1", partner_id: "partner-monex", customer_id: "customer-monex", provider: "safehaven", provider_ref: "done-reference",
      idempotency_key: "send-001", kind: "bank_transfer", amount: "100.00", currency: "ngn", fee: "15.00", status: "successful", created_at: "2026-12-13T19:53:00.000Z", details: {},
    }];
  });
  it("a late 'pending' leaves a successful payment successful and tells nobody", async () => {
    expect((await post({ data: { id: "late-1", reference: "done-reference", status: "processing" } })).status).toBe(200);
    expect(state.transactions[0]?.["status"]).toBe("successful");
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });
  it("a late 'failed' never swaps a successful result", async () => {
    expect((await post({ data: { id: "late-2", reference: "done-reference", status: "failed" } })).status).toBe(200);
    expect(state.transactions[0]?.["status"]).toBe("successful");
    expect(state.partnerFetch).not.toHaveBeenCalled();
  });
});
