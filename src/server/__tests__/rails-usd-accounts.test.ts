import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeFee, fromUnits, ruleFor, toUnits } from "../rails/economics";
import { UsdAccountInput, accountDetails, depositFee, enrollPayload, publicUsdAccount, splitNgPhone, usdAccountEvent, usdDeposit } from "../rails/usd-accounts";

const input = { date_of_birth: "1994-03-09", bvn: "22212345678", address: { street: "12 Admiralty Way", city: "Lekki", state: "Lagos", postal_code: "105102" }, redirect_url: "https://app.example/usd/done" };

describe("USD account rules", () => {
  it("charges 1% of each dollar payment received with a $1 minimum, kept entirely by the platform", () => {
    expect(fromUnits(computeFee("2500.00", ruleFor("usd_deposit", null)), 2)).toBe("25.00");
    expect(fromUnits(computeFee("40.00", ruleFor("usd_deposit", null)), 2)).toBe("1.00");
    expect(ruleFor("usd_deposit", null).partner_pct).toBe(0);
  });
  it("never credits more than arrived: the provider's own charge replaces a smaller fee, and the fee never exceeds the payment", () => {
    expect(fromUnits(depositFee("100.00", toUnits("1"), "0.50"), 2)).toBe("1.00");
    expect(fromUnits(depositFee("100.00", toUnits("1"), "2.50"), 2)).toBe("2.50");
    expect(fromUnits(depositFee("0.60", toUnits("1"), "0.00"), 2)).toBe("0.60");
  });
  it("registers the person with the provider from the Rails customer and the application, date as DD-MM-YYYY", () => {
    const b = UsdAccountInput.parse(input);
    expect(enrollPayload({ first_name: "Ada", last_name: "Obi", email: "ada@example.com", phone: "08031234567" }, b)).toEqual({
      first_name: "Ada", last_name: "Obi", email: "ada@example.com", country: "NG", identification_number: "22212345678", dob: "09-03-1994",
      phone: { phone_country_code: "+234", phone_number: "8031234567" },
      address: { street: "12 Admiralty Way", city: "Lekki", state: "Lagos", country: "NG", postal_code: "105102" },
    });
    expect(enrollPayload({ first_name: "Ada", last_name: "Obi", email: "", phone: "08031234567" }, b)).toBeNull();
    expect(splitNgPhone("+234 803 123 4567")?.phone_number).toBe("8031234567");
    expect(splitNgPhone("12345")).toBeNull();
    expect(UsdAccountInput.safeParse({ ...input, redirect_url: "http://app.example" }).success).toBe(false);
    expect(UsdAccountInput.safeParse({ ...input, bvn: "123" }).success).toBe(false);
  });
  it("shows receiving details and never provider references", () => {
    const row = { id: "ua-1", customer_id: "cust-1", status: "active", provider_customer_id: "ml-cust", provider_reference: "ml-ref", provider_account_id: "ml-acct", kyc_link: "https://kyc.example/x", decline_reasons: [] };
    const shown = publicUsdAccount(row);
    expect(shown).toMatchObject({ id: "ua-1", status: "active", kyc_link: null });
    expect(JSON.stringify(shown)).not.toMatch(/ml-(cust|ref|acct)/);
    expect(publicUsdAccount({ ...row, status: "pending" }).kyc_link).toBe("https://kyc.example/x");
    expect(accountDetails({ account_name: "Obi Ada", account_number: "075205633070", bank_name: "Bank of the Lakes", iban: [{ instruction_type: "ACH", routing_number: "021001208", bank_name: "Bank of the Lakes", account_number: "975205633350", account_name: "Obi Ada", memo: "RUJV3MB" }, { instruction_type: "SWIFT" }] }))
      .toMatchObject({ account_name: "Obi Ada", consent_required: false, instructions: [{ type: "ACH", routing_number: "021001208", account_number: "975205633350", memo: "RUJV3MB" }] });
  });
  it("reads Maplerad's account alerts", () => {
    expect(usdAccountEvent({ event: "account.creation.successful", id: "ml-acct", reference: "ml-ref", decline_reason: null })).toEqual({ kind: "request", reference: "ml-ref", status: "active", accountId: "ml-acct", reasons: [] });
    expect(usdAccountEvent({ event: "account.creation.failed", id: "x", reference: "ml-ref", Decline_reason: ["failed to verify proof of fund"] })).toMatchObject({ status: "failed", reasons: ["failed to verify proof of fund"] });
    expect(usdAccountEvent({ event: "account.creation.change_request", id: "", reference: "ml-ref", decline_reason: ["Receipts are not acceptable"] })).toMatchObject({ status: "action_required" });
    expect(usdAccountEvent({ event: "account.status", id: "ml-acct", status: "FROZEN" })).toEqual({ kind: "status", accountId: "ml-acct", status: "frozen" });
    expect(usdAccountEvent({ event: "collection.successful", id: "ml-tx" })).toEqual({ kind: "deposit", transactionId: "ml-tx" });
    expect(usdAccountEvent({ event: "issuing.transaction", card_id: "c" })).toBeNull();
  });
  it("counts only a successful dollar credit as a payment received", () => {
    const t = { id: "ml-tx", status: "SUCCESS", entry: "CREDIT", currency: "USD", amount: 250000, fee: 0, account_id: "ml-acct", source: { sender_name: "Acme Inc", bank_name: "Mercury", payment_rail: "ach_push" } };
    expect(usdDeposit(t)).toMatchObject({ accountId: "ml-acct", amount: "2500.00", providerFee: "0.00", payer: { name: "Acme Inc", bank: "Mercury" }, rail: "ach_push" });
    expect(usdDeposit({ ...t, currency: "NGN" })).toBeNull();
    expect(usdDeposit({ ...t, entry: "DEBIT" })).toBeNull();
    expect(usdDeposit({ ...t, status: "PENDING" })).toBeNull();
    expect(usdDeposit({ ...t, amount: 0 })).toBeNull();
  });
});

// ───── flows ─────
const state = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, any>[]>, maplerad: vi.fn(), transfers: [] as { from: string; to: string; amount: string; ref: string }[], transferResult: "confirmed" as "confirmed" | "failed" | "uncertain", forwarded: [] as any[], forwardOk: true }));
vi.mock("../rails/providers.server", () => ({ maplerad: (...a: unknown[]) => state.maplerad(...a), mapleradConfigured: () => true }));

function fakeDb() {
  return {
    // Mirrors the database's rails_usd_balance.
    async rpc(_name: string, args: { p_customer: string }) {
      const total = (state.tables["rails_transactions"] ?? []).filter((r) => r["customer_id"] === args.p_customer && r["currency"] === "usd").reduce((sum, r) =>
        r["kind"] === "usd_deposit" ? (r["status"] === "successful" ? sum + Number(r["amount"]) - Number(r["fee"]) : sum) : r["status"] !== "failed" ? sum - Number(r["amount"]) - Number(r["fee"]) : sum, 0);
      return { data: total.toFixed(2), error: null };
    },
    from(table: string) {
      const rows = (state.tables[table] ??= []);
      const filters: ((r: Record<string, any>) => boolean)[] = [];
      let op: "select" | "insert" | "update" = "select", values: Record<string, any> = {}, many = false;
      const run = () => {
        if (op === "insert") {
          if (table === "rails_usd_accounts" && rows.some((r) => r["customer_id"] === values["customer_id"])) return { data: null, error: { code: "23505" } };
          const row = { id: `${table}-${rows.length + 1}`, provider: "maplerad", ...values }; rows.push(row); return { data: row, error: null };
        }
        const hits = rows.filter((r) => filters.every((f) => f(r)));
        if (op === "update") for (const h of hits) Object.assign(h, values);
        return { data: many ? hits : hits[0] ?? null, error: null };
      };
      const q: any = {
        select: () => q, insert: (v: Record<string, any>) => { op = "insert"; values = v; return q; }, update: (v: Record<string, any>) => { op = "update"; values = v; return q; },
        eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; }, not: (k: string) => { filters.push((r) => r[k] != null); return q; },
        limit: () => { many = true; return q; }, maybeSingle: async () => run(), single: async () => run(),
        then: (yes: (v: unknown) => unknown, no?: (r: unknown) => unknown) => Promise.resolve(run()).then(yes, no),
      };
      return q;
    },
  };
}

import { handleUsdAccountEvent, usdAccountRoute } from "../rails/usd-accounts.server";
import { resetUsdFxCache, type UsdCardDeps } from "../rails/usd-cards.server";

const partner = { id: "p1", fee_schedule: {} };
const customer = { id: "cust-1", account_type: "individual", first_name: "Ada", last_name: "Obi", email: "ada@example.com", phone: "08031234567", safehaven_account_number: "5010000001" };
const deps: UsdCardDeps = {
  json: (data, status = 200) => Response.json(data, { status }),
  err: (status, code, message) => Response.json({ error: code, ...(message ? { message } : {}) }, { status }),
  body: async (req, schema) => { const r = schema.safeParse(await req.json()); return r.success ? r.data : Response.json({ error: "invalid_request" }, { status: 422 }); },
  db: async () => fakeDb(),
  record: async (p, row) => {
    const rows = (state.tables["rails_transactions"] ??= []);
    if (row.idempotency_key && rows.some((r) => r["idempotency_key"] === row.idempotency_key)) throw new Error("duplicate key");
    const tx = { id: `tx-${rows.length + 1}`, partner_id: p.id, ...row, fee: fromUnits(row.fee, 2) }; rows.push(tx); return tx;
  },
  replay: async (_p, key) => (state.tables["rails_transactions"] ?? []).find((r) => r["idempotency_key"] === key) ?? null,
  hasFunds: async () => true,
  transfer: async (from, to, amount, ref) => { if (state.transferResult !== "failed") state.transfers.push({ from, to, amount: fromUnits(amount, 2), ref }); return state.transferResult; },
  forward: async (_id, event) => { if (state.forwardOk) state.forwarded.push(event); return state.forwardOk; },
  claimEvent: async (provider, event_id, event_type, payload) => {
    const rows = (state.tables["rails_webhook_events"] ??= []);
    const seen = rows.find((r) => r["provider"] === provider && r["event_id"] === event_id);
    if (seen) return seen["processed_at"] ? Response.json({ ok: true, duplicate: true }) : null;
    rows.push({ provider, event_id, event_type, payload }); return null;
  },
};
const ok = (data: unknown = {}) => ({ ok: true, status: 200, data: { status: true, data } });
const post = (path: string[], body: unknown) => usdAccountRoute(new Request("https://api.example/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), "POST", ["customers", "cust-1", "usd-account", ...path], partner, customer, deps);
const get = (path: string[] = [], qs = "") => usdAccountRoute(new Request(`https://api.example/x${qs}`), "GET", ["customers", "cust-1", "usd-account", ...path], partner, customer, deps);
const calls = () => state.maplerad.mock.calls.map((c) => `${c[0]} ${c[1]}`);
const openAccount = { id: "ua-1", partner_id: "p1", customer_id: "cust-1", provider: "maplerad", provider_customer_id: "ml-cust", provider_reference: "ml-ref", provider_account_id: "ml-acct", status: "active", decline_reasons: [] };
const credit = (amount: string, fee = "0.00") => ({ id: "dep", customer_id: "cust-1", kind: "usd_deposit", currency: "usd", status: "successful", amount, fee });
// Provider rate ₦1,600 per dollar; dollars → naira pays 3% less: ₦1,552.
const fxQuote = ok({ source: { currency: "NGN", amount: 100000000 }, target: { currency: "USD", amount: 62500 }, rate: 0.000625 });

beforeEach(() => {
  state.tables = { rails_customers: [customer], rails_partners: [{ id: "p1", revenue_share_pct: 80, fee_schedule: {} }] };
  state.transfers = []; state.transferResult = "confirmed"; state.forwarded = []; state.forwardOk = true;
  state.maplerad = vi.fn(async (_m: string, path: string, body?: any) => path === "/fx/quote" ? (body?.source_currency === "NGN" ? fxQuote : { ok: false, status: 400, data: { message: "currency pair exchange is disabled" } }) : ok());
  resetUsdFxCache();
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0110000009";
  delete process.env["USD_CARD_SETTLEMENT_ACCOUNT"];
});

describe("applying for a USD account", () => {
  it("registers the customer once, returns the identity-check link and never stores the BVN", async () => {
    state.maplerad = vi.fn(async (_m: string, path: string) => (path === "/customers/enroll" ? ok({ id: "ml-cust" }) : ok({ reference: "ml-ref", status: "PENDING", kyc_link: "https://kyc.example/x" })));
    const res = await post([], input);
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ usd_account: { status: "pending", kyc_link: "https://kyc.example/x" } });
    expect(calls()).toEqual(["POST /customers/enroll", "POST /collections/usd/kyc_link"]);
    expect(JSON.stringify(state.tables["rails_usd_accounts"])).not.toContain(input.bvn);
    expect((await (await post([], input)).json()).replayed).toBe(true);
    expect(state.maplerad).toHaveBeenCalledTimes(2);
  });
  it("records a refusal and lets the customer apply again without registering twice", async () => {
    state.maplerad = vi.fn(async (_m: string, path: string) => (path === "/customers/enroll" ? ok({ id: "ml-cust" }) : { ok: false, status: 400, data: { status: false, message: "customer tier too low" } }));
    const res = await post([], input);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "usd_account_request_failed", message: "customer tier too low" });
    expect(state.tables["rails_usd_accounts"]?.[0]).toMatchObject({ status: "failed", provider_customer_id: "ml-cust" });
    state.maplerad = vi.fn(async () => ok({ reference: "ml-ref-2", kyc_link: "https://kyc.example/y" }));
    expect((await post([], input)).status).toBe(202);
    expect(calls()).toEqual(["POST /collections/usd/kyc_link"]);
  });
  it("opens accounts for individuals only", async () => {
    const res = await usdAccountRoute(new Request("https://api.example/x", { method: "POST", body: JSON.stringify(input) }), "POST", ["customers", "cust-1", "usd-account"], partner, { ...customer, account_type: "business" }, deps);
    expect(res.status).toBe(422);
    expect(state.maplerad).not.toHaveBeenCalled();
  });
  it("opens the account when Maplerad approves it, and a late refusal never closes it", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount, status: "pending", provider_account_id: null, kyc_link: "https://kyc.example/x" }];
    await handleUsdAccountEvent({ kind: "request", reference: "ml-ref", status: "active", accountId: "ml-acct", reasons: [] }, "msg_1", deps);
    expect(state.tables["rails_usd_accounts"]?.[0]).toMatchObject({ status: "active", provider_account_id: "ml-acct" });
    expect(state.forwarded[0]).toMatchObject({ type: "usd_account.active", data: { id: "ua-1", status: "active", kyc_link: null } });
    await handleUsdAccountEvent({ kind: "request", reference: "ml-ref", status: "failed", accountId: null, reasons: ["late"] }, "msg_2", deps);
    expect(state.tables["rails_usd_accounts"]?.[0]?.["status"]).toBe("active");
    expect(await (await handleUsdAccountEvent({ kind: "request", reference: "someone-else", status: "active", accountId: "x", reasons: [] }, "msg_3", deps)).json()).toEqual({ ok: true, ignored: true });
  });
});

describe("dollars received", () => {
  const verified = (over: Record<string, unknown> = {}) => ok({ id: "ml-tx", status: "SUCCESS", entry: "CREDIT", currency: "USD", amount: 250000, fee: 0, account_id: "ml-acct", source: { sender_name: "Acme Inc", bank_name: "Mercury", payment_rail: "ach_push" }, ...over });
  const deposit = (id = "msg_1") => handleUsdAccountEvent({ kind: "deposit", transactionId: "ml-tx" }, id, deps);

  it("credits a verified payment once, less 1%, and tells the partner", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount }];
    state.maplerad = vi.fn(async () => verified());
    expect((await deposit()).status).toBe(200);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ kind: "usd_deposit", currency: "usd", amount: "2500.00", fee: "25.00", status: "successful" });
    // The provider's own id never lands on a ledger row partners can read.
    expect(JSON.stringify(state.tables["rails_transactions"])).not.toContain("ml-tx");
    expect(state.forwarded[0]).toMatchObject({ type: "usd_account.deposit", data: { customer_id: "cust-1", amount: "2500.00", fee: "25.00", net: "2475.00", payer: { name: "Acme Inc" } } });
    // The same payment announced again under another alert id is not credited twice.
    await deposit("msg_2");
    expect(state.tables["rails_transactions"]).toHaveLength(1);
    expect((await (await get()).json()).usd_account.balance).toEqual({ currency: "usd", available: "2475.00" });
  });
  it("keeps the alert open for a re-send when the partner did not accept it, without crediting twice", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount }];
    state.maplerad = vi.fn(async () => verified());
    state.forwardOk = false;
    expect((await deposit()).status).toBe(502);
    state.forwardOk = true;
    expect((await deposit()).status).toBe(200);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
    expect(state.forwarded).toHaveLength(1);
  });
  it("ignores naira payments, other businesses' accounts and unverified claims", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount }];
    for (const answer of [verified({ currency: "NGN" }), verified({ account_id: "someone-else" }), verified({ status: "PENDING" }), { ok: false, status: 404, data: {} }]) {
      state.maplerad = vi.fn(async () => answer);
      expect(await (await deposit(`m-${Math.random()}`)).json()).toEqual({ ok: true, ignored: true });
    }
    expect(state.tables["rails_transactions"]).toBeUndefined();
    // With no open dollar account, the provider is not even asked.
    state.tables["rails_usd_accounts"] = [];
    state.maplerad = vi.fn();
    await deposit("m-none");
    expect(state.maplerad).not.toHaveBeenCalled();
  });
});

describe("converting dollars to naira", () => {
  const convert = (amount: string, key: string) => post(["convert"], { amount, idempotency_key: key });
  beforeEach(() => { state.tables["rails_usd_accounts"] = [{ ...openAccount }]; state.tables["rails_transactions"] = [credit("1000.00", "10.00")]; });

  it("pays naira from the platform account at the live rate less 3%, once", async () => {
    expect(await (await get(["quote"], "?amount=100.00")).json()).toEqual({ rate: "1552.0000", usd: { amount: "100.00" }, ngn: { amount: "155200.00" } });
    const res = await convert("100.00", "convert-0001");
    expect(res.status).toBe(201);
    expect(state.transfers).toEqual([{ from: "0110000009", to: "5010000001", amount: "155200.00", ref: "convert-0001-payout" }]);
    expect((await res.json()).transaction).toMatchObject({ kind: "usd_conversion", currency: "usd", amount: "100.00", status: "successful", details: { rate: "1552.0000", fx: { spread_bps: 300, margin: "4800.00" } } });
    expect((await (await convert("100.00", "convert-0001")).json()).replayed).toBe(true);
    expect(state.transfers).toHaveLength(1);
    expect((await (await get()).json()).usd_account.balance.available).toBe("890.00");
  });
  it("never pays out at a hand-set rate when no live rate exists", async () => {
    state.tables["system_settings"] = [{ key: "rails_usd_ngn_rate", value: { rate: "900" } }];
    state.maplerad = vi.fn(async () => ({ ok: false, status: 502, data: {} }));
    expect((await get(["quote"], "?amount=100.00")).status).toBe(503);
    const res = await convert("100.00", "convert-0009");
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("usd_rate_unavailable");
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
  });
  it("refuses more than the balance and sends nothing", async () => {
    const res = await convert("990.01", "convert-0002");
    expect(res.status).toBe(402);
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
  });
  it("counts dollars already held by another conversion", async () => {
    state.tables["rails_transactions"]?.push({ id: "held", customer_id: "cust-1", kind: "usd_conversion", currency: "usd", status: "pending", amount: "950.00", fee: "0.00" });
    expect((await convert("100.00", "convert-0003")).status).toBe(402);
    expect(state.transfers).toHaveLength(0);
  });
  it("returns the dollars when the bank refuses, and holds them when the bank does not confirm", async () => {
    state.transferResult = "failed";
    expect((await convert("100.00", "convert-0004")).status).toBe(502);
    expect((await (await get()).json()).usd_account.balance.available).toBe("990.00");
    state.transferResult = "uncertain";
    const res = await convert("100.00", "convert-0005");
    expect(res.status).toBe(202);
    expect((await res.json()).transaction).toMatchObject({ status: "pending", details: { payout: "unconfirmed", reconcile: true } });
    expect((await (await get()).json()).usd_account.balance.available).toBe("890.00");
    // Asking again with the same key never sends the money a second time.
    await convert("100.00", "convert-0005");
    expect(state.transfers).toHaveLength(1);
  });
  it("needs the customer's own naira account to pay into", async () => {
    const res = await usdAccountRoute(new Request("https://api.example/x", { method: "POST", body: JSON.stringify({ amount: "10.00", idempotency_key: "convert-0006" }) }), "POST", ["customers", "cust-1", "usd-account", "convert"], partner, { ...customer, safehaven_account_number: null }, deps);
    expect(res.status).toBe(409);
  });
});
