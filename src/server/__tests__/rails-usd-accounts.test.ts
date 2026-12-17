import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeFee, fromUnits, ruleFor, toUnits } from "../rails/economics";
import { USD_ACCOUNT_COUNTRIES, UsdAccountInput, accountDetails, depositFee, enrollPayload, localPayout, publicUsdAccount, sameHolder, splitNgPhone, splitPhone, usdAccountEvent, usdDeposit } from "../rails/usd-accounts";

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
  it("takes a customer outside Nigeria with their own country's ID number and phone, and no BVN", () => {
    const b = UsdAccountInput.parse({ ...input, bvn: undefined, identification_number: "A1234567" });
    const wanjiru = { first_name: "Wanjiru", last_name: "Kamau", email: "w@example.com", phone: "+254712345678", country: "KE" };
    expect(enrollPayload(wanjiru, b)).toMatchObject({ country: "KE", identification_number: "A1234567", phone: { phone_country_code: "+254", phone_number: "712345678" }, address: { country: "KE" } });
    // A BVN is not an ID outside Nigeria, and a Nigerian still needs one.
    expect(enrollPayload(wanjiru, UsdAccountInput.parse(input))).toBeNull();
    expect(enrollPayload({ ...wanjiru, country: "NG", phone: "08031234567" }, b)).toBeNull();
    // The phone must belong to the customer's country.
    expect(splitPhone("+233241234567", "KE")).toBeNull();
    expect(splitPhone("0712345678", "KE")?.phone_number).toBe("712345678");
    expect(splitPhone("+14155552671", "US")).toBeNull();
  });
  it("opens accounts only where the money can be taken out", () => {
    expect(Object.keys(USD_ACCOUNT_COUNTRIES).sort()).toEqual(["BJ", "CI", "CM", "GH", "KE", "NG"]);
  });
  it("prices a payout outside Nigeria at the live rate less 3%, with the provider's 3% charge taken from what arrives", () => {
    const ke = USD_ACCOUNT_COUNTRIES["KE"]!;
    // $100 at 129 shillings: the customer's rate is 125.13, so 12,513.00 shillings; 12,148.54 arrives and 364.46 is the charge.
    const q = localPayout("100.00", "129.000000", 300, ke, "mobile_money");
    expect([q.rate, fromUnits(q.receive, 2), fromUnits(q.charge, 2), fromUnits(q.need, 2), q.inRange]).toEqual(["125.1300", "12148.54", "364.46", "12513.00", true]);
    // The charge is never under 100 shillings.
    const small = localPayout("10.00", "129.000000", 300, ke, "mobile_money");
    expect([fromUnits(small.receive, 2), fromUnits(small.charge, 2)]).toEqual(["1151.30", "100.00"]);
    // Mobile money in Kenya carries at most 250,000 shillings; a bank payout carries more.
    expect(localPayout("2500.00", "129.000000", 300, ke, "mobile_money").inRange).toBe(false);
    expect(localPayout("2500.00", "129.000000", 300, ke, "bank").inRange).toBe(true);
    expect(localPayout("0.50", "129.000000", 300, ke, "mobile_money").inRange).toBe(false);
  });
  it("pays out only to an account in the customer's own name", () => {
    const ada = { first_name: "Ada", last_name: "Obi" };
    expect(sameHolder(ada, "OBI ADA CHIOMA")).toBe(true);
    expect(sameHolder(ada, "Obi, Ada")).toBe(true);
    expect(sameHolder(ada, "ADA NWOSU")).toBe(false);
    expect(sameHolder(ada, "EMEKA OBI")).toBe(false);
    expect(sameHolder(ada, null)).toBe(false);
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
    expect(usdAccountEvent({ event: "transfer.successful", id: "ml-transfer", status: "SUCCESS" })).toEqual({ kind: "payout", transferId: "ml-transfer", status: "successful" });
    expect(usdAccountEvent({ event: "transfer.failed", id: "ml-transfer" })).toEqual({ kind: "payout", transferId: "ml-transfer", status: "failed" });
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
const state = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, any>[]>, maplerad: vi.fn(), transfers: [] as { from: string; to: string; amount: string; ref: string; bank?: string }[], bankName: "OBI ADA CHIOMA" as string | null, transferResult: "confirmed" as "confirmed" | "failed" | "uncertain", forwarded: [] as any[], forwardOk: true }));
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
        eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; }, not: (k: string) => { filters.push((r) => r[k] != null); return q; }, is: (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return q; },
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
    const { markup, ...rest } = row;
    const tx = { id: `tx-${rows.length + 1}`, partner_id: p.id, ...rest, fee: fromUnits(row.fee, 2), partner_share: fromUnits(markup ?? 0n, 2) }; rows.push(tx); return tx;
  },
  replay: async (_p, key) => (state.tables["rails_transactions"] ?? []).find((r) => r["idempotency_key"] === key) ?? null,
  hasFunds: async () => true,
  transfer: async (from, to, amount, ref) => { if (state.transferResult !== "failed") state.transfers.push({ from, to, amount: fromUnits(amount, 2), ref }); return state.transferResult; },
  resolveBank: async (_bank, account) => (state.bankName === null ? null : { name: state.bankName, session: `sess-${account}` }),
  sendBank: async (from, _session, bank, to, amount, ref) => { if (state.transferResult !== "failed") state.transfers.push({ from, to, amount: fromUnits(amount, 2), ref, bank }); return state.transferResult; },
  banks: async () => [{ code: "000013", name: "GTBank" }],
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
const postAs = (c: Record<string, unknown>, path: string[], body: unknown) => usdAccountRoute(new Request("https://api.example/x", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), "POST", ["customers", "cust-1", "usd-account", ...path], partner, c, deps);
const getAs = (c: Record<string, unknown>, path: string[] = [], qs = "") => usdAccountRoute(new Request(`https://api.example/x${qs}`), "GET", ["customers", "cust-1", "usd-account", ...path], partner, c, deps);
const calls = () => state.maplerad.mock.calls.map((c) => `${c[0]} ${c[1]}`);
const openAccount = { id: "ua-1", partner_id: "p1", customer_id: "cust-1", provider: "maplerad", provider_customer_id: "ml-cust", provider_reference: "ml-ref", provider_account_id: "ml-acct", status: "active", decline_reasons: [] };
const credit = (amount: string, fee = "0.00") => ({ id: "dep", customer_id: "cust-1", kind: "usd_deposit", currency: "usd", status: "successful", amount, fee });
// Provider rate ₦1,600 per dollar; dollars → naira pays 3% less: ₦1,552.
const fxQuote = ok({ source: { currency: "NGN", amount: 100000000 }, target: { currency: "USD", amount: 62500 }, rate: 0.000625 });

beforeEach(() => {
  state.tables = { rails_customers: [customer], rails_partners: [{ id: "p1", revenue_share_pct: 80, fee_schedule: {} }] };
  state.transfers = []; state.transferResult = "confirmed"; state.forwarded = []; state.forwardOk = true; state.bankName = "OBI ADA CHIOMA";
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
  it("registers a customer in Kenya with their national ID, and refuses a country with no way to take money out", async () => {
    const kenyan = { ...customer, first_name: "Wanjiru", last_name: "Kamau", phone: "+254712345678", country: "KE", safehaven_account_number: null };
    state.maplerad = vi.fn(async (_m: string, path: string) => (path === "/customers/enroll" ? ok({ id: "ml-cust" }) : ok({ reference: "ml-ref", kyc_link: "https://kyc.example/x" })));
    const noId = await postAs(kenyan, [], input);
    expect([noId.status, (await noId.json()).error]).toEqual([422, "identification_required"]);
    expect(state.maplerad).not.toHaveBeenCalled();
    expect((await postAs(kenyan, [], { ...input, bvn: undefined, identification_number: "A1234567" })).status).toBe(202);
    expect(state.maplerad.mock.calls[0]?.[2]).toMatchObject({ country: "KE", identification_number: "A1234567", phone: { phone_country_code: "+254" } });
    const us = await postAs({ ...kenyan, country: "US", phone: "+14155552671" }, [], { ...input, bvn: undefined, identification_number: "123456789" });
    expect([us.status, (await us.json()).error]).toEqual([422, "country_not_supported"]);
    const ngNoBvn = await postAs({ ...customer, safehaven_account_number: null }, [], { ...input, bvn: undefined });
    expect((await ngNoBvn.json()).error).toBe("identification_required");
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

  it("takes the one-time $3 opening price from the first payment only (17 Dec 2026)", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount }];
    state.maplerad = vi.fn(async () => verified());
    await deposit();
    // 1% of $2,500 is $25, plus $3 to open the account.
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ amount: "2500.00", fee: "28.00", details: { opening_fee: "3.00" } });
    expect(state.tables["rails_usd_accounts"]?.[0]?.["opening_fee_charged_at"]).toBeTruthy();
    state.maplerad = vi.fn(async () => verified({ id: "ml-tx-2" }));
    await handleUsdAccountEvent({ kind: "deposit", transactionId: "ml-tx-2" }, "msg_second", deps);
    expect(state.tables["rails_transactions"]?.[1]).toMatchObject({ amount: "2500.00", fee: "25.00" });
    expect((await (await get()).json()).usd_account.balance).toEqual({ currency: "usd", available: "4947.00" });
  });
  it("credits a verified payment once, less 1%, and tells the partner", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount, opening_fee_charged_at: "2026-12-01T00:00:00Z" }];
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
  it("adds the business's own price on top of the provider's charge when that charge is the larger", async () => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount, opening_fee_charged_at: "2026-12-01T00:00:00Z" }];
    // $100 arrives, the provider took $5 (more than Quarter's $1 minimum) and the business adds $2: the customer pays $7, the business gets $2.
    state.maplerad = vi.fn(async () => verified({ amount: 10000, fee: 500 }));
    state.tables["rails_partners"] = [{ id: "p1", revenue_share_pct: 80, fee_schedule: {}, markups: { usd_deposit: { flat: "2" } } }];
    await deposit();
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ amount: "100.00", fee: "7.00", partner_share: "2.00" });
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

  it("takes a flat $1 withdrawal fee, then pays naira from the platform account at the live rate less 3%, once", async () => {
    // $100 out: $1 is the withdrawal fee, $99 is exchanged at ₦1,552 (the ₦1,600 rate less 3%, untouched by the fee).
    expect(await (await get(["quote"], "?amount=100.00")).json()).toEqual({ rate: "1552.0000", usd: { amount: "100.00", fee: "1.00", converted: "99.00" }, ngn: { amount: "153648.00" }, receives: { currency: "ngn", amount: "153648.00", fee: "0.00" } });
    const res = await convert("100.00", "convert-0001");
    expect(res.status).toBe(201);
    expect(state.transfers).toEqual([{ from: "0110000009", to: "5010000001", amount: "153648.00", ref: "convert-0001-payout" }]);
    expect((await res.json()).transaction).toMatchObject({ kind: "usd_conversion", currency: "usd", amount: "99.00", fee: "1.00", status: "successful", details: { rate: "1552.0000", fx: { spread_bps: 300, margin: "4752.00" } } });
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
});

describe("a Nigerian with only a USD account", () => {
  const usdOnly = { ...customer, safehaven_account_number: null };
  const gtb = { type: "bank", bank_code: "000013", account_number: "0123456789" };
  const convert = (key: string, destination?: unknown) => postAs(usdOnly, ["convert"], { amount: "100.00", idempotency_key: key, ...(destination ? { destination } : {}) });
  beforeEach(() => { state.tables["rails_usd_accounts"] = [{ ...openAccount }]; state.tables["rails_transactions"] = [credit("1000.00", "10.00")]; });

  it("is asked where to pay, and offered the Nigerian banks", async () => {
    const res = await convert("bank-0001");
    expect([res.status, (await res.json()).error]).toEqual([422, "payout_destination_required"]);
    expect(await (await getAs(usdOnly, ["destinations"])).json()).toMatchObject({ country: "NG", currency: "ngn", types: ["bank"], own_account: false, data: [{ code: "000013", name: "GTBank" }] });
  });
  it("is paid in naira to their own account at any bank, at the same rate, without a Safe Haven account", async () => {
    const res = await convert("bank-0002", gtb);
    expect(res.status).toBe(201);
    expect(state.transfers).toEqual([{ from: "0110000009", to: "0123456789", amount: "153648.00", ref: "bank-0002-payout", bank: "000013" }]);
    const tx = (await res.json()).transaction;
    expect(tx).toMatchObject({ status: "successful", details: { destination: { type: "bank", bank_code: "000013", account: "******6789", account_name: "OBI ADA CHIOMA" } } });
    expect(JSON.stringify(tx)).not.toContain("0123456789");
  });
  it("is never paid into someone else's account or one that does not exist, and nothing is held", async () => {
    state.bankName = "EMEKA NWOSU";
    const other = await convert("bank-0003", gtb);
    expect([other.status, (await other.json()).error]).toEqual([422, "destination_name_mismatch"]);
    state.bankName = null;
    expect((await (await convert("bank-0004", gtb)).json()).error).toBe("destination_not_found");
    expect((await (await convert("bank-0005", { ...gtb, type: "mobile_money" })).json()).error).toBe("invalid_destination");
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
  });
  it("gets the dollars back when the bank refuses", async () => {
    state.transferResult = "failed";
    expect((await convert("bank-0006", gtb)).status).toBe(502);
    expect((await (await getAs(usdOnly)).json()).usd_account.balance.available).toBe("990.00");
  });
});

describe("a customer outside Nigeria", () => {
  const kenyan = { ...customer, first_name: "Wanjiru", last_name: "Kamau", phone: "+254712345678", country: "KE", safehaven_account_number: null };
  const mpesa = { type: "mobile_money", bank_code: "1271", account_number: "254712345678" };
  const convert = (key: string, destination: unknown = mpesa, amount = "100.00") => postAs(kenyan, ["convert"], { amount, idempotency_key: key, ...(destination ? { destination } : {}) });
  let walletKes = 0, transfer: () => unknown = () => ok({ id: "ml-transfer", status: "PENDING" }), exchange: () => unknown = () => ok({});
  // 129 shillings per dollar at the provider.
  const provider = () => vi.fn(async (m: string, path: string, body?: any) => {
    if (path === "/fx/quote") return body?.target_currency === "KES" ? ok({ reference: `q-${body.amount}`, source: { currency: "USD", amount: body.amount }, target: { currency: "KES", amount: body.amount * 129 }, rate: 129 }) : { ok: false, status: 400, data: { status: false, message: "could not convert" } };
    if (path === "/wallets") return ok([{ currency: "USD", available_balance: 500000 }, { currency: "KES", available_balance: walletKes }]);
    if (path === "/fx") return exchange();
    if (path === "/transfers") return transfer();
    if (m === "GET" && path.startsWith("/institutions")) return ok([{ name: "MPESA", code: "1271" }, { name: "", code: "9" }]);
    return ok();
  });
  const sent = (path: string) => state.maplerad.mock.calls.filter((c) => c[1] === path).map((c) => c[2]);
  beforeEach(() => {
    state.tables["rails_usd_accounts"] = [{ ...openAccount }]; state.tables["rails_transactions"] = [credit("1000.00", "10.00")];
    walletKes = 0; transfer = () => ok({ id: "ml-transfer", status: "PENDING" }); exchange = () => ok({});
    state.maplerad = provider();
  });

  it("sees what will arrive and where it can be sent", async () => {
    expect(await (await getAs(kenyan, ["quote"], "?amount=100.00")).json()).toEqual({ rate: "125.1300", usd: { amount: "100.00", fee: "1.00", converted: "99.00" }, receives: { currency: "kes", amount: "12027.05", fee: "360.82" } });
    expect(await (await getAs(kenyan, ["destinations"])).json()).toMatchObject({ country: "KE", currency: "kes", types: ["mobile_money", "bank"], type: "mobile_money", data: [{ code: "1271", name: "MPESA" }] });
    expect(sent("/institutions?country=KE&type=MOMO")).toHaveLength(1);
  });
  it("is paid to mobile money: the shillings are bought, sent in the customer's own name, and settled by the provider's answer", async () => {
    const res = await convert("local-0001");
    expect(res.status).toBe(202);
    // $1 withdrawal fee, $99 exchanged: 12,387.87 shillings are needed (payout + charge) and $96.04 buys them, never more than the $99.
    expect(sent("/fx")).toEqual([{ quote_reference: "q-9604" }]);
    expect(sent("/transfers")).toEqual([expect.objectContaining({ bank_code: "1271", account_number: "254712345678", amount: 1202705, currency: "KES", meta: { scheme: "MOBILEMONEY", counterparty: { name: "Wanjiru Kamau" } } })]);
    const tx = (await res.json()).transaction;
    expect(tx).toMatchObject({ kind: "usd_conversion", provider: "maplerad", amount: "99.00", fee: "1.00", status: "pending", provider_ref: "ml-transfer", details: { receives: { currency: "kes", amount: "12027.05", fee: "360.82" }, destination: { type: "mobile_money", account: "********5678" }, exchanged_usd: "96.04" } });
    expect(state.transfers).toHaveLength(0); // no naira and no Safe Haven account involved
    expect((await (await getAs(kenyan)).json()).usd_account.balance.available).toBe("890.00");

    await handleUsdAccountEvent({ kind: "payout", transferId: "ml-transfer", status: "successful" }, "msg_p1", deps);
    expect(state.tables["rails_transactions"]?.[1]).toMatchObject({ status: "successful", details: { payout: "paid" } });
    expect(state.forwarded[0]).toMatchObject({ type: "usd_payout.successful", data: { customer_id: "cust-1", status: "successful", receives: { currency: "kes", amount: "12027.05" } } });
    // A later "failed" for a payout already paid changes nothing.
    await handleUsdAccountEvent({ kind: "payout", transferId: "ml-transfer", status: "failed" }, "msg_p2", deps);
    expect(state.tables["rails_transactions"]?.[1]?.["status"]).toBe("successful");
    // Asking again with the same key sends nothing more.
    expect((await (await convert("local-0001")).json()).replayed).toBe(true);
    expect(sent("/transfers")).toHaveLength(1);
  });
  it("gets the dollars back when the provider later says the payout failed, and ignores other businesses' transfers", async () => {
    await convert("local-0002");
    expect(await (await handleUsdAccountEvent({ kind: "payout", transferId: "someone-else", status: "failed" }, "msg_x", deps)).json()).toEqual({ ok: true, ignored: true });
    await handleUsdAccountEvent({ kind: "payout", transferId: "ml-transfer", status: "failed" }, "msg_f", deps);
    expect(state.forwarded[0]).toMatchObject({ type: "usd_payout.failed" });
    expect((await (await getAs(kenyan)).json()).usd_account.balance.available).toBe("990.00");
  });
  it("uses shillings the wallet already holds instead of buying more", async () => {
    walletKes = 2_000_000;
    expect((await convert("local-0003")).status).toBe(202);
    expect(sent("/fx")).toHaveLength(0);
    expect(sent("/transfers")).toHaveLength(1);
  });
  it("returns the dollars when the provider refuses, and holds them when its answer is unclear", async () => {
    transfer = () => ({ ok: false, status: 400, data: { status: false, message: "invalid account" } });
    const no = await convert("local-0004");
    expect([no.status, (await no.json()).error]).toEqual([502, "conversion_payout_failed"]);
    expect((await (await getAs(kenyan)).json()).usd_account.balance.available).toBe("990.00");
    transfer = () => ({ ok: false, status: 504, data: {} });
    const unclear = await convert("local-0005");
    expect(unclear.status).toBe(202);
    expect((await unclear.json()).transaction).toMatchObject({ status: "pending", details: { payout: "unconfirmed", reconcile: true } });
    // An exchange that gave no clear answer sends nothing and keeps the dollars held.
    exchange = () => ({ ok: false, status: 502, data: {} });
    const before = sent("/transfers").length;
    expect((await convert("local-0006")).status).toBe(202);
    expect(sent("/transfers")).toHaveLength(before);
    expect((await (await getAs(kenyan)).json()).usd_account.balance.available).toBe("790.00");
  });
  it("needs a destination of a kind the country has, an amount within the limits, and enough dollars", async () => {
    expect((await (await convert("local-0007", null)).json()).error).toBe("payout_destination_required");
    expect((await (await postAs({ ...kenyan, country: "CM", phone: "+237670000000" }, ["convert"], { amount: "10.00", idempotency_key: "local-0008", destination: { ...mpesa, type: "bank" } })).json()).error).toBe("payout_type_not_supported");
    expect((await (await convert("local-0009", mpesa, "0.50")).json()).error).toBe("amount_too_small");
    expect((await (await convert("local-0011", mpesa, "1.50")).json()).error).toBe("amount_out_of_range");
    expect((await convert("local-0010", mpesa, "995.00")).status).toBe(402);
    expect(sent("/transfers")).toHaveLength(0);
    expect(state.tables["rails_transactions"]).toHaveLength(1);
  });
});
