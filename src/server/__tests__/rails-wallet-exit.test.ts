import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_LEVELS } from "../rails/levels";
import { toUnits } from "../rails/economics";
import { hasFullName, ownBankAccount, paidInFrom, payoutStep } from "../rails/wallet";
import { keySpend } from "@/lib/quarter-keys";

const state = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, balance: 0, provider: vi.fn(), seq: 0 }));
vi.mock("../rails/providers.server", () => ({ sha256Hex: async (v: string) => v, hmacHex: async (_s: string, v: string) => v, safeEqual: (a: string, b: string) => a === b, safeHaven: state.provider }));
vi.mock("../rails/levels.server", async (original) => ({
  ...await original<typeof import("../rails/levels.server")>(), storedRules: async () => DEFAULT_LEVELS,
  // The customer without a bank account has passed the ID check (a verified wallet) unless a test marks them a starter.
  levelState: async (_sb: any, _id: string, c: any) => ({ level: c.safehaven_account_number ? 1 : 0, customer: c, evidence: { identity: !c.starter, address: false }, tier: c.safehaven_account_number || c.starter ? null : "verified_wallet" }),
}));
vi.mock("../rails/partner-credit.server", () => ({ chargeCreditNgn: vi.fn() }));

/** The database's own rules for setting a payout aside, closely enough to drive the server code. */
function rpc(name: string, a: any) {
  const txs = (state.tables["rails_transactions"] ??= []);
  if (name === "rails_wallet_balance" || name === "rails_wallet_committed") return { data: String(state.balance), error: null };
  if (name === "rails_reserve_wallet_withdrawal") {
    const prev = txs.find((t) => t.partner_id === a.p_partner && t.idempotency_key === a.p_key);
    if (prev) return { data: { result: "replayed", transaction: prev }, error: null };
    if (txs.some((t) => t.customer_id === a.p_customer && t.kind === "wallet_withdrawal" && t.status === "pending")) return { data: { result: "in_flight" }, error: null };
    const fee = Number(a.p_fee), amount = a.p_amount === null ? state.balance - fee : Number(a.p_amount);
    if (amount <= 0) return { data: { result: "empty" }, error: null };
    if (state.balance < amount + fee) return { data: { result: "insufficient" }, error: null };
    const today = txs.filter((t) => t.customer_id === a.p_customer && t.kind === "wallet_withdrawal" && t.status !== "failed" && t.details.destination === "external_bank").reduce((s, t) => s + Number(t.amount), 0);
    if (a.p_day_cap !== null && today + amount > Number(a.p_day_cap)) return { data: { result: "daily_limit" }, error: null };
    const id = `tx-${++state.seq}`;
    const tx = { id, partner_id: a.p_partner, customer_id: a.p_customer, kind: "wallet_withdrawal", idempotency_key: a.p_key, provider_ref: `wallet-bank-${id}`, amount: amount.toFixed(2), fee: fee.toFixed(2), status: "pending", updated_at: new Date().toISOString(), details: { ...a.p_details, funding: "wallet", request_hash: a.p_hash, payout: "queued" } };
    txs.push(tx); state.balance -= amount + fee;
    return { data: { result: "reserved", transaction: tx }, error: null };
  }
  if (name === "rails_close_wallet_withdrawal") {
    const tx = txs.find((t) => t.id === a.p_tx);
    if (!tx) return { data: null, error: null };
    if (tx.status === "pending") { tx.status = a.p_status; tx.details = { ...tx.details, payout: "done" }; if (a.p_status === "failed") state.balance += Number(tx.amount) + Number(tx.fee); }
    return { data: tx, error: null };
  }
  if (name === "rails_wallets_to_sweep") return { data: (state.tables["rails_customers"] ?? []).filter((c) => c.safehaven_account_number && state.balance > 0).map((c) => ({ customer_id: c.id })), error: null };
  return { data: null, error: null };
}
function fakeDb() {
  return { rpc: async (n: string, a: any) => rpc(n, a), from(table: string) {
    const filters: [string, unknown][] = []; let mode = "select", values: any;
    const field = (r: any, k: string) => (k.includes("->>") ? r[k.split("->>")[0]!]?.[k.split("->>")[1]!] : r[k]);
    const run = () => {
      const rows = (state.tables[table] ??= []);
      if (mode === "insert") { rows.push(values); return { data: [values], error: null }; }
      const hits = rows.filter((r) => filters.every(([k, v]) => (Array.isArray(v) ? v.includes(field(r, k)) : field(r, k) === v)));
      if (mode === "update") hits.forEach((r) => Object.assign(r, values));
      return { data: hits, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, limit: () => q, lte: () => q,
      eq: (k: string, v: unknown) => { filters.push([k, v]); return q; }, in: (k: string, v: unknown[]) => { filters.push([k, v]); return q; }, is: (k: string, v: unknown) => { filters.push([k, v]); return q; },
      insert: (v: any) => { mode = "insert"; values = v; return q; }, update: (v: any) => { mode = "update"; values = v; return q; },
      maybeSingle: async () => { const r = run(); return { ...r, data: r.data[0] ?? null }; }, single: async () => { const r = run(); return { ...r, data: r.data[0] ?? null }; },
      then: (yes: any, no: any) => Promise.resolve(run()).then(yes, no),
    };
    return q;
  } };
}
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: fakeDb() }));

import { checkOwnBank, moveOwnWallet, settleWalletPayouts, withdrawToOwnBank } from "../rails/wallet.server";
import { openWalletBankAccount } from "../rails/wallet-account.server";

const P = "00000000-0000-0000-0000-000000000001", A = "00000000-0000-0000-0000-000000000002";
const partner = { id: P, fee_schedule: {} };
const MASTER = "0110000009";
const transfer = vi.fn(), resolve = vi.fn(), send = vi.fn();
const deps = { transfer, resolve, send };
const req = (data: unknown) => new Request("https://usequarter.com/api/public/rails/v1/x", { method: "POST", body: JSON.stringify(data) });
const ask = { bank_code: "000013", account_number: "0123456789", amount: "20000.00", idempotency_key: "cash-out-0001" };
const guest = () => state.tables["rails_customers"]![0]!;
const sentRows = () => state.tables["rails_transactions"] ?? [];

beforeEach(() => {
  state.tables = { rails_customers: [{ id: A, partner_id: P, pooled: false, account_type: "individual", safehaven_account_number: null, first_name: "Ada", last_name: "Okafor", phone: "08030000000", email: "ada@example.com", external_ref: "u1" }],
    rails_tier_rules: [{ tier: "verified_wallet", rule: { max_balance_ngn: "500000", daily_wallet_transfer_ngn: "200000", daily_own_bank_ngn: "100000", daily_crypto_send_usd: "500" } }] };
  state.balance = 60000; state.seq = 0;
  transfer.mockReset().mockResolvedValue("confirmed"); send.mockReset().mockResolvedValue("confirmed");
  resolve.mockReset().mockResolvedValue({ name: "OKAFOR ADA CHIOMA", session: "sess-1" });
  state.provider.mockReset();
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = MASTER;
});

describe("a verified wallet pays out only to its owner's own bank account", () => {
  it("knows an own-name account from someone else's", () => {
    const ada = { first_name: "Ada", last_name: "Okafor" };
    expect(ownBankAccount(ada, "OKAFOR ADA CHIOMA")).toBe(true);
    expect(ownBankAccount(ada, "ADA EZE")).toBe(false);
    expect(ownBankAccount(ada, "CHINEDU OKAFOR")).toBe(false);
    // One name alone matches too many accounts to count as the owner's.
    expect(hasFullName({ first_name: "Ada", last_name: "" })).toBe(false);
    expect(ownBankAccount({ first_name: "Ada", last_name: "" }, "ADA OKAFOR")).toBe(false);
  });

  it("sends from the main account to the looked-up account when the name is the customer's", async () => {
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(res.status).toBe(201);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(MASTER, "sess-1", "000013", "0123456789", toUnits("20000.00"), "wallet-bank-tx-1", "Wallet withdrawal");
    const tx = (await res.json()).transaction;
    expect(tx.status).toBe("successful");
    expect(tx.amount).toBe("20000.00");
    // The ledger keeps only the last four digits of where it went.
    expect(tx.details.account).toBe("******6789");
    expect(state.balance).toBe(40000);
  });

  it("refuses an account in another name and sets nothing aside", async () => {
    resolve.mockResolvedValue({ name: "CHINEDU OKAFOR", session: "sess-2" });
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("destination_name_mismatch");
    expect(send).not.toHaveBeenCalled();
    expect(sentRows()).toHaveLength(0);
    expect(state.balance).toBe(60000);
  });

  it("refuses when the bank cannot say whose account it is", async () => {
    resolve.mockResolvedValue(null);
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(res.status).toBe(422);
    expect(send).not.toHaveBeenCalled();
  });

  it("refuses a customer held under one name only", async () => {
    guest().last_name = null;
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect((await res.json()).error).toBe("customer_name_required");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("is not for a customer who already has a bank account", async () => {
    guest().safehaven_account_number = "5010000001";
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(res.status).toBe(409);
    expect(send).not.toHaveBeenCalled();
  });

  it("a starter whose ID has not been checked cannot withdraw at all", async () => {
    (guest() as any).starter = true;
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("level_required");
    expect(resolve).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(sentRows()).toHaveLength(0);
  });

  it("refuses when the level rules do not unlock it, and when the business is not given it", async () => {
    const off = await withdrawToOwnBank(req(ask), { ...partner, blocked_products: ["own_bank_withdrawal"] }, guest(), deps);
    expect(off.status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it("never pays out more than the wallet holds, nor more in a day than the wallet may hold", async () => {
    const tooMuch = await withdrawToOwnBank(req({ ...ask, amount: "60000.01" }), partner, guest(), deps);
    expect((await tooMuch.json()).error).toBe("insufficient_wallet_balance");
    // ₦100,000 a day is this verified wallet's own-bank limit: 60,000 out, then 50,000 more the same day is refused.
    expect((await withdrawToOwnBank(req({ ...ask, amount: "60000.00" }), partner, guest(), deps)).status).toBe(201);
    state.balance = 50000;
    const second = await withdrawToOwnBank(req({ ...ask, amount: "50000.00", idempotency_key: "cash-out-0002" }), partner, guest(), deps);
    expect(second.status).toBe(403);
    expect((await second.json()).error).toBe("daily_withdrawal_limit");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("holds an unclear answer as being processed and never sends it again", async () => {
    send.mockResolvedValue("uncertain");
    const first = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(first.status).toBe(202);
    expect((await first.json()).reconciliation_required).toBe(true);
    const again = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(again.status).toBe(202);
    expect(send).toHaveBeenCalledTimes(1);
    // The money stays set aside, and a second payout cannot start beside it.
    expect(state.balance).toBe(40000);
    const other = await withdrawToOwnBank(req({ ...ask, idempotency_key: "cash-out-0003" }), partner, guest(), deps);
    expect((await other.json()).error).toBe("wallet_payout_in_progress");
  });

  it("gives the money back to the wallet when the bank refuses", async () => {
    send.mockResolvedValue("failed");
    const res = await withdrawToOwnBank(req(ask), partner, guest(), deps);
    expect(res.status).toBe(422);
    expect(state.balance).toBe(60000);
  });

  it("the same request key with another account is a conflict, not a second payout", async () => {
    await withdrawToOwnBank(req(ask), partner, guest(), deps);
    const res = await withdrawToOwnBank(req({ ...ask, account_number: "0999999999" }), partner, guest(), deps);
    expect(res.status).toBe(409);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("tells the app whose account it is before anything is sent, and offers only the owner's own funding accounts", async () => {
    state.tables["rails_collections"] = [{ id: "col-1", customer_id: A, wallet: true }];
    state.tables["rails_collection_receipts"] = [
      { collection_id: "col-1", payer: { account_number: "0123456789", bank_code: "000013", account_name: "ADA OKAFOR" } },
      { collection_id: "col-1", payer: { account_number: "0777777777", bank_code: "000014", account_name: "BOLA TINUBU" } },
    ];
    const res = await checkOwnBank(req({ bank_code: "000014", account_number: "0777777777", amount: "1000.00" }), partner, guest(), deps);
    const body = await res.json();
    expect(body.matches).toBe(true); // resolve is stubbed to the customer's own name
    expect(body.paid_in_from).toEqual([{ bank_code: "000013", account_number: "0123456789", account_name: "ADA OKAFOR" }]);
    expect(send).not.toHaveBeenCalled();
    expect(paidInFrom({ first_name: "Ada", last_name: "Okafor" }, [{ account_number: "0777777777", bank_code: "000014", account_name: "BOLA TINUBU" }])).toEqual([]);
  });

  it("counts against a key's daily naira limit", () => {
    expect(keySpend("POST", ["customers", A, "wallet", "withdraw"], ask)).toEqual({ kind: "naira", amount: "20000.00", ref: "cash-out-0001" });
  });
});

describe("opening a bank account empties the wallet into it", () => {
  const identity = { identity_id: "id-1", otp: "123456", bvn: "12345678901" };
  beforeEach(() => {
    state.tables["rails_identity_sessions"] = [{ identity_id: "id-1", partner_id: P, identity_type: "BVN", number_hash: "BVN:12345678901" }];
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { data: { _id: "acc-1", accountNumber: "5010000001" } } });
  });

  it("moves everything left, once, from the main account to the new account", async () => {
    const res = await openWalletBankAccount(req(identity), partner, guest(), (c) => c, transfer);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.wallet).toEqual({ status: "moved", amount: "60000.00" });
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(transfer.mock.calls[0]!.slice(0, 2)).toEqual([MASTER, "5010000001"]);
    expect(state.balance).toBe(0);
  });

  it("keeps the new account when the move is unclear, and shows it as being processed", async () => {
    transfer.mockResolvedValue("uncertain");
    const res = await openWalletBankAccount(req(identity), partner, guest(), (c) => c, transfer);
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.customer.safehaven_account_number).toBe("5010000001");
    expect(body.wallet.status).toBe("being_processed");
    // A second try cannot start while the first is unanswered.
    const again = await moveOwnWallet((await import("@/integrations/supabase/client.server")).supabaseAdmin, P, guest(), transfer, "wallet-sweep-again");
    expect(again.status).toBe("being_processed");
    expect(transfer).toHaveBeenCalledTimes(1);
  });

  it("an empty wallet moves nothing", async () => {
    state.balance = 0;
    const res = await openWalletBankAccount(req(identity), partner, guest(), (c) => c, transfer);
    expect((await res.json()).wallet.status).toBe("nothing");
    expect(transfer).not.toHaveBeenCalled();
  });
});

describe("the background pass over wallet payouts", () => {
  const sb = async () => (await import("@/integrations/supabase/client.server")).supabaseAdmin;
  const old = (ms: number) => new Date(Date.now() - ms).toISOString();

  it("decides by what was done with the payout, not by how long it has waited alone", () => {
    const now = Date.now();
    expect(payoutStep({ status: "pending", updated_at: old(30_000), details: { payout: "queued" } }, now)).toBe("wait");
    expect(payoutStep({ status: "pending", updated_at: old(180_000), details: { payout: "queued" } }, now)).toBe("unsent");
    expect(payoutStep({ status: "pending", updated_at: old(180_000), details: { payout: "claimed" } }, now)).toBe("look_up");
    expect(payoutStep({ status: "successful", updated_at: old(180_000), details: { payout: "claimed" } }, now)).toBe("wait");
  });

  it("closes a payout that never reached the bank as not sent, without asking the bank to pay", async () => {
    state.tables["rails_transactions"] = [{ id: "tx-q", kind: "wallet_withdrawal", status: "pending", customer_id: A, provider_ref: "wallet-bank-tx-q", amount: "500.00", fee: "0.00", updated_at: old(180_000), details: { payout: "queued" } }];
    state.balance = 0;
    const out = await settleWalletPayouts(await sb(), transfer);
    expect(out.unsent).toBe(1);
    expect(sentRows()[0]!.status).toBe("failed");
    expect(transfer).not.toHaveBeenCalled();
    expect(state.provider).not.toHaveBeenCalled();
  });

  it("only looks up a payout the bank was asked about, and closes it on the bank's own answer", async () => {
    state.tables["rails_transactions"] = [{ id: "tx-c", kind: "wallet_withdrawal", status: "pending", customer_id: A, provider_ref: "wallet-bank-tx-c", amount: "500.00", fee: "0.00", updated_at: old(180_000), details: { payout: "claimed" } }];
    state.balance = 0;
    state.provider.mockResolvedValue({ ok: false, status: 404, data: {} });
    await settleWalletPayouts(await sb(), transfer);
    // Not found is not proof it did not happen: it stays open.
    expect(sentRows()[0]!.status).toBe("pending");
    sentRows()[0]!.updated_at = old(180_000);
    state.provider.mockResolvedValue({ ok: true, status: 200, data: { statusCode: 200, data: { status: "Completed" } } });
    await settleWalletPayouts(await sb(), transfer);
    expect(sentRows()[0]!.status).toBe("successful");
    expect(state.provider).toHaveBeenCalledWith("POST", "/transfers/status", { paymentReference: "wallet-bank-tx-c" });
    expect(transfer).not.toHaveBeenCalled();
  });

  it("moves money that reached an old wallet after its owner got a bank account", async () => {
    guest().safehaven_account_number = "5010000001";
    state.balance = 2500;
    const out = await settleWalletPayouts(await sb(), transfer);
    expect(out.moved).toBe(1);
    expect(transfer.mock.calls[0]!.slice(0, 2)).toEqual([MASTER, "5010000001"]);
    expect(state.balance).toBe(0);
  });
});
