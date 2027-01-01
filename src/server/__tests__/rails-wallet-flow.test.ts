import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LEVELS } from "../rails/levels";
import { toUnits } from "../rails/economics";
const state = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, rpc: vi.fn(), provider: vi.fn(), txUpdateDown: false, txInsertDown: false }));
vi.mock("../rails/providers.server", () => ({ sha256Hex: async (v: string) => v, hmacHex: async (_s: string, v: string) => v, safeEqual: (a: string, b: string) => a === b, safeHaven: state.provider }));
vi.mock("../rails/levels.server", async (importOriginal) => ({ ...await importOriginal<typeof import("../rails/levels.server")>(), storedRules: async () => DEFAULT_LEVELS, levelState: async (_sb: any, _id: string, c: any) => ({ level: c.safehaven_account_number ? 1 : 0, customer: c, tier: !c.safehaven_account_number && c.id_checked ? "verified_wallet" : null }) }));
function fakeDb() {
  return { rpc: state.rpc, from(table: string) {
    const filters: [string, unknown][] = []; let mode = "select", values: any;
    const run = () => {
      const rows = state.tables[table] ??= [];
      if (table === "rails_transactions" && ((mode === "insert" && state.txInsertDown) || (mode === "update" && state.txUpdateDown))) return { data: null, error: { code: "08006", message: "offline" } };
      if (mode === "insert") {
        if (table === "rails_transactions" && rows.some((r) => r.partner_id === values.partner_id && r.idempotency_key === values.idempotency_key)) return { data: null, error: { code: "23505" } };
        const row = { id: `00000000-0000-4000-8000-${String(rows.length + 1).padStart(12, "0")}`, ...values }; rows.push(row); return { data: row, error: null };
      }
      const field = (r: any, k: string) => k.includes("->>") ? r[k.split("->>")[0]!]?.[k.split("->>")[1]!] : r[k];
      const hits = rows.filter((r) => filters.every(([k, v]) => Array.isArray(v) ? v.includes(field(r, k)) : field(r, k) === v));
      if (mode === "update") hits.forEach((r) => Object.assign(r, values));
      if (mode === "delete") hits.forEach((r) => rows.splice(rows.indexOf(r), 1));
      return { data: hits, error: null };
    };
    const q: any = { select: () => q, eq: (k: string, v: unknown) => { filters.push([k, v]); return q; }, in: (k: string, v: unknown[]) => { filters.push([k, v]); return q; }, is: (k: string, v: unknown) => { filters.push([k, v]); return q; }, lte: () => q, order: () => q, limit: () => q,
      insert: (v: any) => { mode = "insert"; values = v; return q; }, update: (v: any) => { mode = "update"; values = v; return q; }, delete: () => { mode = "delete"; return q; },
      maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null }; }, single: async () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }; }, then: (yes: any, no: any) => Promise.resolve(run()).then(yes, no) };
    return q;
  } };
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: fakeDb() }));
vi.mock("../rails/partner-credit.server", () => ({ chargeCreditNgn: vi.fn() }));
vi.mock("@/server/service-api.server", () => ({ json: (data: unknown, status = 200) => Response.json(data, { status }), verifyServiceKey: () => null }));
vi.mock("../rails/customer-alert.server", () => ({ emailCustomerAlert: vi.fn(), emailCustomerReversal: vi.fn() }));
import { handleCustomerTransfers, moveWalletToOwnAccount } from "../rails/wallet.server";
import { openWalletBankAccount } from "../rails/wallet-account.server";
import { handleRailsAsPartner, handleRailsWebhook } from "../rails/router.server";
import { bankTransferStatus, settleBankTransfer } from "../rails/bank-transfer.server";
import { done } from "../rails/bank.server";
const p = "00000000-0000-0000-0000-000000000001", a = "00000000-0000-0000-0000-000000000002", b = "00000000-0000-0000-0000-000000000003";
const request = (data: unknown) => new Request("https://usequarter.com/api/public/rails/v1/transfers/wallet", { method: "POST", body: JSON.stringify(data) });
const input = { customer_id: a, to_customer_id: b, amount: "1000.00", idempotency_key: "wallet-request-1" };
const partner = { id: p, fee_schedule: {} };
const transfer = vi.fn(), forward = vi.fn();
const run = (data: unknown = input, seg = ["transfers", "wallet"]) => handleCustomerTransfers(request(data), seg, partner, { transfer, forward });
beforeEach(() => {
  state.tables = { rails_customers: [{ id: a, partner_id: p, pooled: false, safehaven_account_number: "1234567890" }, { id: b, partner_id: p, pooled: false, safehaven_account_number: null, first_name: "Ada", username: "ada" }],
    rails_tier_rules: [{ tier: "verified_wallet", rule: { max_balance_ngn: "500000", daily_wallet_transfer_ngn: "200000", daily_own_bank_ngn: "500000", daily_crypto_send_usd: "500" } }] };
  state.txUpdateDown = false; state.txInsertDown = false;
  transfer.mockReset().mockResolvedValue("confirmed"); forward.mockReset(); state.provider.mockReset();
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0110000009";
  state.rpc.mockReset().mockImplementation(async (name: string, args: any) => {
    if (name === "rails_wallet_balance" || name === "rails_wallet_committed") return { data: "0", error: null };
    if (name === "rails_reserve_daily_transfer") return { data: { ok: true }, error: null };
    if (name === "rails_reserve_wallet_transfer") {
      const tx = { id: "tx-1", partner_id: p, kind: "wallet_transfer", status: "pending", customer_id: a, amount: "1000.00", idempotency_key: input.idempotency_key, details: { request_hash: args.p_hash } };
      (state.tables["rails_transactions"] ??= []).push(tx);
      return { data: { result: "reserved", transaction: tx }, error: null };
    }
    if (name === "rails_close_wallet_transfer") return { data: { result: "done", transaction: { ...state.tables["rails_transactions"]?.[0], status: args.p_status } }, error: null };
    if (name === "rails_claim_bank_fee") {
      const row = state.tables["rails_transactions"]?.find((r) => r.id === args.p_tx && r.partner_id === args.p_partner);
      if (!row || row.status !== "successful" || row.details.fee_collection !== "unconfirmed" || Number(row.fee) <= 0) return { data: null, error: null };
      row.details = { ...row.details, fee_collection: "pending" };
      return { data: { ...row, details: { ...row.details } }, error: null };
    }
    return { data: null, error: null };
  });
});
describe("partner transfer API", () => {
  it("unverified customers receive but cannot send", async () => {
    const res = await run({ ...input, customer_id: b, to_customer_id: a });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("verification_required_to_send");
    expect(transfer).not.toHaveBeenCalled();
  });
  it("a verified wallet sends to another customer, within its own daily limit", async () => {
    state.tables["rails_customers"]![1].id_checked = true;
    const res = await run({ ...input, customer_id: b, to_customer_id: a });
    expect(res.status).toBe(201);
    // The day's allowance held is the verified wallet's own figure, not a level's.
    expect(state.rpc).toHaveBeenCalledWith("rails_reserve_daily_transfer", expect.objectContaining({ p_customer: b, p_cap: "200000" }));
    expect(state.rpc).toHaveBeenCalledWith("rails_reserve_wallet_transfer", expect.objectContaining({ p_from: b, p_to: a, p_route: "wallet_to_bank" }));
    // The money leaves the main account for the receiver's own account; nothing is taken from anyone else.
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(transfer).toHaveBeenCalledWith("0110000009", "1234567890", toUnits("1000.00"), expect.any(String), expect.any(String));
  });
  it("an unverified customer cannot cash out even to a supplied bank account", async () => {
    const res = await moveWalletToOwnAccount(request({ idempotency_key: "cashout-0001", account_number: "5010000001" }), partner, state.tables["rails_customers"]![1], { transfer, forward });
    expect(res.status).toBe(403);
    expect(transfer).not.toHaveBeenCalled();
  });
  it("a verified sender pays the master account, never the receiver's missing bank account", async () => {
    expect((await run()).status).toBe(201);
    expect(transfer).toHaveBeenCalledWith("1234567890", "0110000009", toUnits("1000"), "wallet-tx-1", "In-app transfer");
    expect(state.rpc).toHaveBeenCalledWith("rails_reserve_wallet_transfer", expect.objectContaining({ p_cap: "100000.00", p_fee: "0.00", p_route: "bank_to_wallet" }));
  });
  it("an unanswered transfer returns pending and a retry never sends again", async () => {
    transfer.mockResolvedValueOnce("uncertain");
    expect((await run()).status).toBe(202);
    expect((await run()).status).toBe(202);
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(state.rpc.mock.calls.filter(([name]) => name === "rails_close_wallet_transfer")).toHaveLength(0);
  });
  it("a changed payload cannot reuse an earlier reference", async () => {
    await run();
    expect((await run({ ...input, amount: "2000" })).status).toBe(409);
    expect(transfer).toHaveBeenCalledTimes(1);
  });
  it("a definitive reservation refusal releases only an unused daily allowance", async () => {
    const original = state.rpc.getMockImplementation()!;
    state.rpc.mockImplementation(async (name: string, args: any) => name === "rails_reserve_wallet_transfer" ? { data: { result: "recipient_limit" }, error: null } : original(name, args));
    expect((await run()).status).toBe(422);
    expect(state.rpc).toHaveBeenCalledWith("rails_release_unused_transfer_hold", { p_partner: p, p_customer: a, p_key: input.idempotency_key });
    expect(transfer).not.toHaveBeenCalled();
  });
  it("another business's customer is never resolved or paid", async () => {
    state.tables["rails_customers"]![1].partner_id = "other";
    expect((await run()).status).toBe(404);
    expect((await run({ recipient: "@ada" }, ["transfers", "wallet", "resolve"])).status).toBe(404);
    expect(transfer).not.toHaveBeenCalled();
  });
});
describe("later bank account opening", () => {
  const identity = { identity_id: "identity-1", bvn: "12345678901", otp: "123456" };
  it("refuses a partner's assertion without our own matching identity session", async () => {
    const res = await openWalletBankAccount(request(identity), partner, state.tables["rails_customers"]![1], (c) => c);
    expect(res.status).toBe(422);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("opens after our BVN check, preserves the customer, and stores no OTP or BVN", async () => {
    state.tables["rails_identity_sessions"] = [{ identity_id: "identity-1", partner_id: p, identity_type: "BVN", number_hash: "BVN:12345678901" }];
    state.provider.mockResolvedValue({ ok: true, status: 201, data: { data: { _id: "acct-1", accountNumber: "5010000001" } } });
    const customer = state.tables["rails_customers"]![1];
    const res = await openWalletBankAccount(request(identity), partner, customer, (c) => c);
    expect(res.status).toBe(201);
    expect((await res.json()).wallet_balance_preserved).toBe(true);
    expect(customer.id).toBe(b);
    expect(JSON.stringify(state.tables)).not.toContain('"otp"');
    expect(JSON.stringify(state.tables)).not.toContain('"bvn"');
    expect(customer.safehaven_account_number).toBe("5010000001");
  });
});
describe("wallet bill payments through the actual Rails router", () => {
  const bill = { customer_id: b, service_category_id: "a".repeat(24), amount: "2500.00", phone_number: "08012345678", idempotency_key: "wallet-airtime-0001" };
  beforeEach(() => { state.tables["rails_partners"] = [{ id: p, status: "active", name: "Wallet check", revenue_share_pct: 80, fee_schedule: {} }]; });
  it("holds the customer's wallet money before asking Safe Haven to pay a bill", async () => {
    state.provider.mockImplementation(async () => {
      expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "pending", details: { funding: "wallet" } });
      return { ok: true, status: 200, data: { data: { status: "Completed", debitedAmount: 2500, _id: "vas-1" } } };
    });
    const res = await handleRailsAsPartner(p, request(bill), "vas/airtime");
    expect(res.status).toBe(201);
    expect(state.provider).toHaveBeenCalledWith("POST", expect.any(String), expect.objectContaining({ debitAccountNumber: "0110000009", amount: 2500 }));
    expect((await res.json()).transaction).toMatchObject({ status: "successful", amount: "2500.00", details: { funding: "wallet" } });
  });
  it("an unanswered bill stays held and retry does not buy it twice", async () => {
    state.provider.mockResolvedValue({ ok: false, status: 502, data: {} });
    expect((await handleRailsAsPartner(p, request(bill), "vas/airtime")).status).toBe(202);
    const retry = await handleRailsAsPartner(p, request(bill), "vas/airtime");
    expect((await retry.json()).transaction.status).toBe("pending");
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
});
describe("bills paid from a bank account are reserved before the bank is asked", () => {
  const bill = { customer_id: a, service_category_id: "a".repeat(24), amount: "100.00", phone_number: "08012345678", idempotency_key: "bank-airtime-0001" };
  const pays = () => state.provider.mock.calls.filter((c) => c[0] === "POST" && String(c[1]).startsWith("/vas/pay")).length;
  beforeEach(() => { state.tables["rails_partners"] = [{ id: p, status: "active", name: "Bank check", revenue_share_pct: 80, fee_schedule: {} }]; });
  it("writes the pending bill first and completes it on the bank's yes", async () => {
    state.provider.mockImplementation(async () => {
      expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "pending", kind: "vas_airtime", details: { send: "claimed" } });
      return { ok: true, status: 200, data: { data: { status: "Completed", debitedAmount: 100, _id: "vas-2" } } };
    });
    const res = await handleRailsAsPartner(p, request(bill), "vas/airtime");
    expect(res.status).toBe(201);
    expect(state.provider).toHaveBeenCalledWith("POST", "/vas/pay/airtime", expect.objectContaining({ debitAccountNumber: "1234567890", externalReference: "bank-airtime-0001" }));
    expect((await res.json()).transaction).toMatchObject({ status: "successful", amount: "100.00", provider_ref: "vas-2", details: { send: "answered" } });
  });
  it("an unanswered bill is held as pending and a retry does not buy it twice", async () => {
    state.provider.mockResolvedValue({ ok: false, status: 502, data: {} });
    expect((await handleRailsAsPartner(p, request(bill), "vas/airtime")).status).toBe(202);
    const retry = await handleRailsAsPartner(p, request(bill), "vas/airtime");
    expect(retry.status).toBe(202);
    expect((await retry.json()).transaction.status).toBe("pending");
    expect(pays()).toBe(1);
  });
  it("a bill that was bought but could not be written is never bought again", async () => {
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { data: { status: "Completed", debitedAmount: 100, _id: "vas-3" } } });
    state.txUpdateDown = true;
    expect((await handleRailsAsPartner(p, request(bill), "vas/airtime")).status).toBe(202);
    state.txUpdateDown = false;
    expect((await handleRailsAsPartner(p, request(bill), "vas/airtime")).status).toBe(202);
    expect(pays()).toBe(1);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
  });
  it("a bill the bank refuses leaves no row, and the key works again", async () => {
    state.provider.mockResolvedValueOnce({ ok: false, status: 400, data: { message: "Insufficient funds" } });
    expect((await handleRailsAsPartner(p, request(bill), "vas/airtime")).status).toBe(502);
    expect(state.tables["rails_transactions"] ?? []).toHaveLength(0);
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { data: { status: "Completed", debitedAmount: 100, _id: "vas-4" } } });
    expect((await handleRailsAsPartner(p, request(bill), "vas/airtime")).status).toBe(201);
  });
  it("refuses a key already used for another customer's bill", async () => {
    state.provider.mockResolvedValue({ ok: false, status: 502, data: {} });
    await handleRailsAsPartner(p, request(bill), "vas/airtime");
    expect((await handleRailsAsPartner(p, request({ ...bill, customer_id: b }), "vas/airtime")).status).toBe(409);
  });
});
describe("outward bank-transfer durable reservations", () => {
  const bank = { customer_id: a, session_id: "enquiry-0001", bank_code: "058", account_number: "9876543210", amount: "1000.00", narration: "Lunch", idempotency_key: "outward-bank-0001" };
  const send = (body: unknown = bank) => handleRailsAsPartner(p, request(body), "transfers/bank");
  const reconcile = (id: string) => handleRailsAsPartner(p, request({}), `transfers/bank/${id}/reconcile`);
  beforeEach(() => { state.tables["rails_partners"] = [{ id: p, status: "active", name: "Wallet check", revenue_share_pct: 80, fee_schedule: { bank_transfer: { flat: "0" } } }]; });
  it("saves the pending payment before sending, with a globally unique provider reference", async () => {
    state.provider.mockImplementation(async (_method: string, path: string, payload: any) => {
      expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "pending", details: { bank_reservation: true } });
      expect(path).toBe("/transfers");
      expect(payload.paymentReference).toMatch(/^bank-/);
      expect(payload.paymentReference).not.toBe(bank.idempotency_key);
      return { ok: true, data: { data: { status: "Completed", sessionId: "provider-1" } } };
    });
    expect((await send()).status).toBe(201);
    const retry = await send();
    expect(retry.status).toBe(200);
    expect((await retry.json()).replayed).toBe(true);
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
  it("concurrent submissions of the same key send money once", async () => {
    state.provider.mockResolvedValue({ ok: true, data: { data: { status: "Completed" } } });
    await Promise.all([send(), send()]);
    expect(state.provider).toHaveBeenCalledTimes(1);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
  });
  it("does not call a bank when the reservation cannot be saved", async () => {
    state.txInsertDown = true;
    expect((await send()).status).toBe(503);
    expect(state.provider).not.toHaveBeenCalled();
  });
  it("retains a timed-out transfer and a retry never sends it again", async () => {
    state.provider.mockRejectedValue(new Error("connection lost"));
    expect((await send()).status).toBe(202);
    expect((await send()).status).toBe(202);
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
  it.each([408, 429, 502])("HTTP %i is uncertain, never a failed payment", async (status) => {
    state.provider.mockResolvedValue({ ok: false, status });
    expect((await send()).status).toBe(202);
    expect(state.tables["rails_transactions"]?.[0].status).toBe("pending");
    expect(state.rpc.mock.calls.some(([name]) => name === "rails_release_daily_transfer")).toBe(false);
  });
  it("processing status stays pending even in an HTTP 200 reply", async () => {
    state.provider.mockResolvedValue({ ok: true, data: { statusCode: 202, responseCode: "30", data: { status: "Processing" } } });
    expect((await send()).status).toBe(202);
  });
  it("a changed amount or destination cannot reuse an existing payment key", async () => {
    state.provider.mockResolvedValue({ ok: true, data: { data: { status: "Completed" } } });
    await send();
    expect((await send({ ...bank, amount: "2000" })).status).toBe(409);
    expect((await send({ ...bank, account_number: "9876543211" })).status).toBe(409);
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
  it("a definite bank refusal closes the saved reservation without collecting fees", async () => {
    state.provider.mockResolvedValue({ ok: false, status: 400 });
    const res = await send();
    expect((await res.json()).transaction).toMatchObject({ status: "failed", fee: "0.00" });
    expect(state.provider).toHaveBeenCalledTimes(1);
  });
  it("provider success followed by a failed ledger update is recovered by a status read, not another transfer", async () => {
    state.txUpdateDown = true;
    state.provider.mockResolvedValue({ ok: true, data: { statusCode: 200, data: { status: "Completed" } } });
    const first = await send();
    expect(first.status).toBe(202);
    const tx = (await first.json()).transaction;
    expect((await send()).status).toBe(202);
    state.txUpdateDown = false;
    const recovered = await reconcile(tx.id);
    expect(recovered.status).toBe(200);
    expect((await recovered.json()).transaction.status).toBe("successful");
    expect(state.provider.mock.calls.map(([, path]) => path)).toEqual(["/transfers", "/transfers/status"]);
  });
  it("a missing provider record remains pending and cannot belong to another partner", async () => {
    state.provider.mockResolvedValueOnce({ ok: false, status: 502 }).mockResolvedValueOnce({ ok: true, data: { statusCode: 400 } });
    await send(); const tx = state.tables["rails_transactions"]![0];
    expect((await reconcile(tx.id)).status).toBe(202);
    tx.partner_id = "someone-else";
    expect((await reconcile(tx.id)).status).toBe(404);
    expect(state.provider).toHaveBeenCalledTimes(2);
  });
  it("a fee is claimed once and an uncertain fee is reconciled without recharging", async () => {
    state.tables["rails_partners"]![0].fee_schedule.bank_transfer.flat = "15";
    state.provider.mockResolvedValueOnce({ ok: true, data: { data: { status: "Completed" } } }).mockResolvedValueOnce({ ok: true, data: { data: { sessionId: "fee-enquiry" } } }).mockResolvedValueOnce({ ok: true, data: { data: { status: "Processing" } } });
    const tx = (await (await send()).json()).transaction;
    expect(tx).toMatchObject({ status: "successful", fee: "15.00", details: { fee_collection: "pending" } });
    await send(); expect(state.provider).toHaveBeenCalledTimes(3);
    state.provider.mockResolvedValueOnce({ ok: true, data: { statusCode: 200, data: { status: "Completed" } } });
    const res = await reconcile(tx.id);
    expect((await res.json()).transaction.details.fee_collection).toBe("collected");
    expect(state.provider.mock.calls.map(([, path]) => path)).toEqual(["/transfers", "/transfers/name-enquiry", "/transfers", "/transfers/status"]);
  });
  it("recovers a fee whose first claim did not commit after principal success", async () => {
    state.tables["rails_partners"]![0].fee_schedule.bank_transfer.flat = "15";
    const original = state.rpc.getMockImplementation()!; let outage = true;
    state.rpc.mockImplementation(async (name: string, args: any) => {
      if (name === "rails_claim_bank_fee" && outage) { outage = false; return { data: null, error: { message: "offline" } }; }
      return original(name, args);
    });
    state.provider.mockResolvedValueOnce({ ok: true, data: { data: { status: "Completed" } } }).mockResolvedValueOnce({ ok: true, data: { data: { sessionId: "fee-enquiry" } } }).mockResolvedValueOnce({ ok: true, data: { data: { status: "Completed" } } });
    const tx = (await (await send()).json()).transaction;
    expect(state.tables["rails_transactions"]![0]).toMatchObject({ status: "successful", details: { fee_collection: "unconfirmed" } });
    await send(); expect(state.provider).toHaveBeenCalledTimes(1);
    const recovered = await reconcile(tx.id);
    expect((await recovered.json()).transaction.details.fee_collection).toBe("collected");
    expect(state.provider.mock.calls.map(([, path]) => path)).toEqual(["/transfers", "/transfers/name-enquiry", "/transfers"]);
  });
  it("a caller-chosen key cannot steal another transfer's provider callback", async () => {
    state.provider.mockResolvedValueOnce({ ok: true, data: { data: { status: "Completed", sessionId: "provider-session-A" } } }).mockResolvedValueOnce({ ok: false, status: 502 });
    await send(); const first = state.tables["rails_transactions"]![0];
    await send({ ...bank, idempotency_key: first.details.provider_reference });
    const second = state.tables["rails_transactions"]![1];
    process.env["RAILS_WEBHOOK_TOKEN"] = "webhook-unit-test-reference-only";
    const hook = (reference: string, id: string) => handleRailsWebhook(new Request("https://usequarter.com/api/public/rails/webhooks/safehaven?token=webhook-unit-test-reference-only", { method: "POST", body: JSON.stringify({ eventType: "outward.transfer", data: { id, paymentReference: reference, status: "Completed" } }) }), "safehaven");
    expect((await hook(first.details.provider_reference, "delayed-A")).status).toBe(200);
    expect(second.status).toBe("pending");
    // A bank reservation never matches merely because a provider value equals its caller key.
    expect((await hook(bank.idempotency_key, "caller-key-only")).status).toBe(200);
    expect(state.provider).toHaveBeenCalledTimes(2);
    expect(first.status).toBe("successful");
  });
  it("a stale failure cannot overwrite a completed payment", async () => {
    state.provider.mockResolvedValue({ ok: true, data: { data: { status: "Completed" } } });
    await send(); const tx = state.tables["rails_transactions"]![0];
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const saved = await settleBankTransfer(state.tables["rails_partners"]![0], tx, { status: "Failed" }, { sb: supabaseAdmin, customer: async () => state.tables["rails_customers"]![0], gate: async () => null, release: async () => {}, notify: async () => {} });
    expect(saved.status).toBe("successful");
  });
  it("reversed is failed, and found/accepted alone never implies a completed payment", () => {
    expect(bankTransferStatus({ status: "Completed", isReversed: true })).toBe("failed");
    expect(bankTransferStatus({ status: "Created", responseCode: "00" })).toBe("pending");
    expect(bankTransferStatus({ statusCode: 200 })).toBe("pending");
  });
  it("the hosted bank preserves a pending result rather than treating it as a refusal", () => {
    expect(done({ status: 202, data: { transaction: { status: "pending", amount: "1000.00" } } })).toMatchObject({ ok: true, status: "pending" });
  });
  it("a definite refusal is distinguished from a debit the bank later reversed", () => {
    expect(done({ status: 201, data: { transaction: { status: "failed" } } })).toMatchObject({ ok: false, explained: { nothingMoved: true } });
    expect(done({ status: 201, data: { transaction: { status: "failed", details: { reversed: true } } } })).toMatchObject({ ok: false, explained: { nothingMoved: false } });
  });
});