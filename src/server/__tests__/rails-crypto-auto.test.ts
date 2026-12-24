import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ quidax: vi.fn(), safeHaven: vi.fn() }));
vi.mock("../rails/providers.server", () => ({ quidax: h.quidax, safeHaven: h.safeHaven }));
vi.mock("../rails/customer-alert.server", () => ({ emailCustomerAlert: async () => undefined }));

import { autoAfterRefusal, autoAmount, autoConvertOn, publicAutoConvert } from "../rails/crypto-ramp";
import { bookDeposit, handleAutoConvert, ownAccount, settleCryptoSales, sweepAutoConvert, type RampDeps } from "../rails/crypto-ramp.server";
import { payoutState, sameOwnAccount, swapState, topupAmount, worthSwapping } from "../rails/crypto-treasury";
import { setAutopilot, sweepTreasury } from "../rails/crypto-treasury.server";
import { fromUnits, toUnits } from "../rails/economics";

type Row = Record<string, any>;
/** A pretend database: enough of the query builder for the sale, the deposit and the autopilot. */
function fakeDb(tables: Record<string, Row[]>) {
  const get = (r: Row, k: string): unknown => {
    const parts = k.split(/->>|->/);
    let v: any = r;
    for (const p of parts) v = v == null ? undefined : v[p];
    return v;
  };
  const clash = (t: string, row: Row) => t === "rails_treasury_moves" && ((row["kind"] === "swap" && tables[t]!.some((m) => m["kind"] === "swap" && m["sale_id"] === row["sale_id"] && m["state"] !== "failed")) || (row["kind"] === "topup" && tables[t]!.some((m) => m["kind"] === "topup" && ["claimed", "sent", "unclear"].includes(m["state"]))));
  return {
    rpc: async () => ({ data: null }),
    from(t: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let patch: Row | null = null;
      const run = () => { const hit = (tables[t] ??= []).filter((r) => filters.every((f) => f(r))); if (patch) for (const r of hit) Object.assign(r, patch); return hit; };
      const q: any = {
        select: () => q, order: () => q, limit: () => q, gt: () => q,
        eq: (k: string, v: unknown) => { filters.push((r) => get(r, k) === v); return q; },
        is: (k: string, v: unknown) => { filters.push((r) => (get(r, k) ?? null) === v); return q; },
        not: (k: string) => { filters.push((r) => get(r, k) != null); return q; },
        in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(get(r, k))); return q; },
        gte: (k: string, v: string) => { filters.push((r) => String(get(r, k)) >= v); return q; },
        update: (p: Row) => { patch = p; return q; },
        upsert: async (row: Row) => { const list = (tables[t] ??= []), at = list.findIndex((r) => r["key"] === row["key"]); if (at >= 0) list[at] = row; else list.push(row); return { error: null }; },
        insert: (row: Row) => {
          const bad = clash(t, row), made = { id: `${t}-${(tables[t] ??= []).length + 1}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...row };
          if (!bad) tables[t]!.push(made);
          return { select: () => ({ single: async () => (bad ? { data: null, error: { code: "23505" } } : { data: made, error: null }) }) };
        },
        maybeSingle: async () => ({ data: run()[0] ?? null }), single: async () => ({ data: run()[0] ?? null }), then: (ok: (v: unknown) => unknown) => ok({ data: run() }),
      };
      return q;
    },
  };
}

let partner: Row, customer: Row, tables: Record<string, Row[]>, sb: ReturnType<typeof fakeDb>;
let naira: number, held: string, taken: Row[], paid: Row[], holder: string, quote: string, cryptoNaira: string, foundName: string, swaps: Row[], topups: Row[];
const res = (data: unknown, status = 200) => ({ ok: status < 400, status, data });
function deps(): RampDeps {
  return {
    json: (d, s = 200) => Response.json(d, { status: s }), err: (s, code) => Response.json({ error: code }, { status: s }),
    body: (async (req: Request, schema: any) => schema.parse(await req.json())) as any, db: async () => sb,
    record: async (_p, row) => {
      if (row.idempotency_key && tables["rails_transactions"]!.some((r) => r["idempotency_key"] === row.idempotency_key)) throw new Error("duplicate");
      if (row.provider_ref && tables["rails_transactions"]!.some((r) => r["provider_ref"] === row.provider_ref && r["kind"] === row.kind)) throw new Error("duplicate");
      const { partner_fee: _own, ...rest } = row;
      const t = { id: `tx${tables["rails_transactions"]!.length + 1}`, partner_id: "p1", ...rest, fee: fromUnits(row.fee + (row.partner_fee ?? 0n), 2), partner_share: fromUnits(row.partner_fee ?? 0n, 2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      tables["rails_transactions"]!.push(t); return t;
    },
    replay: async (_p, key) => tables["rails_transactions"]!.find((r) => r["idempotency_key"] === key) ?? null,
    customerOf: async () => customer, level: async () => null,
    resolveBank: async () => ({ name: holder, session: "sess" }),
    sendBank: async (_from, _s, code, to, amount, ref) => { paid.push({ code, to, amount: fromUnits(amount, 2), ref }); return "confirmed"; },
    partnerOf: async () => partner as any,
  };
}
const arrive = (id = "d1", extra: Row = {}) => bookDeposit(sb, { id, currency: "USDT", amount: "100", status: "accepted", txid: "0xabc", user: { id: "qx-c1" }, ...extra }, "webhook", deps());
const sales = () => tables["rails_transactions"]!.filter((t) => t["kind"] === "crypto_sell");
const deposit = () => tables["rails_transactions"]!.find((t) => t["kind"] === "crypto_deposit")!;

beforeEach(() => {
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0000000001"; process.env["QUIDAX_MASTER_USER_ID"] = "qx-master";
  partner = { id: "p1", name: "Acme", fee_schedule: {}, platform_schedule: {}, exchange_fee_bps: 100, auto_convert: true };
  customer = { id: "c1", partner_id: "p1", pooled: false, first_name: "Ada", last_name: "Obi", quidax_user_id: "qx-c1", safehaven_account_number: "0123456789", auto_convert: null };
  tables = { rails_transactions: [], rails_customers: [customer], system_settings: [], rails_crypto_checkouts: [], rails_crypto_addresses: [], rails_treasury_moves: [] }; sb = fakeDb(tables);
  naira = 1_000_000; held = "500"; taken = []; paid = []; holder = "ADA OBI"; quote = "145000"; cryptoNaira = "0"; foundName = "MAIN ACCOUNT LTD"; swaps = []; topups = [];
  h.safeHaven.mockReset(); h.quidax.mockReset();
  h.safeHaven.mockImplementation(async (_m: string, path: string) => path.startsWith("/accounts") ? res({ data: [{ accountNumber: "0000000001", accountBalance: naira, lienBalance: 0, accountName: "MAIN ACCOUNT" }] }) : res({ statusCode: 404 }, 200));
  h.quidax.mockImplementation(async (method: string, path: string, body?: Row) => {
    if (method === "POST" && path === "/users/me/swap_quotation" && body?.["from_currency"] !== "usdt") return res({ data: { id: "preflight", from_currency: body?.["from_currency"], to_currency: body?.["to_currency"], from_amount: body?.["from_amount"] ?? "100", to_amount: body?.["to_amount"] ?? quote } });
    if (path.startsWith("/markets/tickers/")) return res({ data: { ticker: { buy: "1450", last: "1451" } } });
    if (method === "GET" && path === "/users/qx-c1/wallets/usdt") return res({ data: { balance: held } });
    if (method === "POST" && path === "/users/qx-c1/withdraws") { taken.push(body!); return res({ data: { id: "w1", status: "done" } }); }
    // the platform's own crypto account
    if (method === "GET" && path === "/users/me/wallets/usdt") return res({ data: { balance: String(taken.reduce((a, t) => a + Number(t["amount"]), 0) - swaps.reduce((a, s) => a + Number(s["coins"]), 0)) } });
    if (method === "GET" && path === "/users/me/wallets/ngn") return res({ data: { balance: cryptoNaira } });
    if (method === "POST" && path === "/users/me/swap_quotation") return res({ data: { id: `q${swaps.length + 1}`, from_currency: "USDT", to_currency: "NGN", from_amount: body!["from_amount"], to_amount: quote } });
    if (method === "POST" && /^\/users\/me\/swap_quotation\/q\d+\/confirm$/.test(path)) { swaps.push({ coins: "100" }); cryptoNaira = String(Number(cryptoNaira) + Number(quote)); return res({ data: { id: `s${swaps.length}`, status: "completed", to_currency: "NGN", received_amount: quote } }); }
    if (method === "POST" && path === "/banks/verify_account") return res({ data: { account_name: foundName } });
    if (method === "POST" && path === "/users/me/withdraws") { topups.push(body!); return res({ data: { id: "FW-1", status: "Done", fee: "200.0", stamp_duty_fee: "50.0" } }); }
    if (method === "GET" && path === "/users/me/withdraws/FW-1") return res({ data: { id: "FW-1", status: "done", done_at: "2026-12-24T16:00:00Z" } });
    return res({}, 404);
  });
});

describe("who gets auto-convert, and how much is sold", () => {
  it("the customer's own choice wins; with none, the business decides", () => {
    expect(autoConvertOn({ auto_convert: true }, { auto_convert: null })).toBe(true);
    expect(autoConvertOn({ auto_convert: true }, { auto_convert: false })).toBe(false);
    expect(autoConvertOn({ auto_convert: false }, { auto_convert: true })).toBe(true);
    expect(autoConvertOn({ auto_convert: false }, {})).toBe(false);
  });
  it("sells what arrived less the receiving fee, and never more than the wallet still holds", () => {
    expect(autoAmount("100", "0", toUnits("500"), "usdt")).toBe("100.000000");
    expect(autoAmount("100", "1.5", toUnits("500"), "usdt")).toBe("98.500000");
    expect(autoAmount("100", "0", toUnits("40"), "usdt")).toBe("40.000000");
    expect(autoAmount("100", "0", 0n, "usdt")).toBeNull();
  });
  it("tries again while there is no price, and otherwise leaves the coins in the wallet as crypto", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    expect(autoAfterRefusal(503, "fee_rate_unavailable", "2026-12-24T11:00:00Z", now)).toEqual({ next: "retry" });
    expect(autoAfterRefusal(503, "fee_rate_unavailable", "2026-12-23T11:00:00Z", now)).toEqual({ next: "kept", reason: "not_available" });
    expect(autoAfterRefusal(422, "below_auto_minimum", "2026-12-24T11:00:00Z", now)).toEqual({ next: "kept", reason: "too_small" });
    expect(autoAfterRefusal(409, "no_payout_account", "2026-12-24T11:00:00Z", now)).toEqual({ next: "kept", reason: "no_bank_account" });
  });
  it("never shows the full account number of where the naira goes", () => {
    const a = publicAutoConvert({ auto_convert: true }, { auto_convert: null, payout_bank_code: "000014", payout_account_number: "0987654321", payout_bank_name: "Access Bank", payout_account_name: "ADA OBI" });
    expect(a).toMatchObject({ enabled: true, choice: null, business_default: true, pays_into: { own_account: false, bank: "Access Bank", account_ending: "4321" } });
    expect(JSON.stringify(a)).not.toContain("0987654321");
  });
});

describe("crypto arriving on a customer's own address", () => {
  it("keeps a deposit as crypto when the current swap minimum rejects it, before taking any coins", async () => {
    const original = h.quidax.getMockImplementation()!;
    h.quidax.mockImplementation(async (m: string, p: string, b?: Row) => p === "/users/me/swap_quotation" ? res({ message: "The minimum swap amount is 101 USDT" }, 400) : original(m, p, b));
    await arrive();
    expect(deposit()["details"].auto).toMatchObject({ state: "kept", reason: "too_small" });
    expect(sales()).toHaveLength(0); expect(taken).toHaveLength(0); expect(paid).toHaveLength(0);
  });
  it("is sold once and paid into their own account when the business has auto-convert on; a repeated alert sells nothing more", async () => {
    await arrive();
    expect(sales()).toHaveLength(1);
    expect(sales()[0]).toMatchObject({ status: "successful", idempotency_key: `auto-${deposit()["id"]}`, details: { deposit_id: deposit()["id"], coin: "usdt", coins: "100.000000" } });
    expect(taken).toEqual([expect.objectContaining({ currency: "usdt", amount: "100.000000", fund_uid: "qx-master" })]);
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({ to: "0123456789" });
    expect(Number(paid[0]!["amount"])).toBeCloseTo(100 * 1450 * 0.98 * 0.99, 0);
    expect(deposit()["details"].auto).toMatchObject({ state: "sold", sale_id: sales()[0]!["id"] });
    await arrive();
    await sweepAutoConvert(sb, deps());
    expect(sales()).toHaveLength(1);
    expect(taken).toHaveLength(1);
    expect(paid).toHaveLength(1);
  });
  it("stays as crypto when nobody asked, and switching it on later does not reach back", async () => {
    partner["auto_convert"] = false;
    await arrive();
    expect(sales()).toHaveLength(0);
    expect(deposit()["details"].auto).toEqual({ state: "off" });
    partner["auto_convert"] = true;
    await arrive();
    await sweepAutoConvert(sb, deps());
    expect(sales()).toHaveLength(0);
    expect(taken).toHaveLength(0);
  });
  it("a customer who chose to keep crypto keeps it, whatever the business set", async () => {
    customer["auto_convert"] = false;
    await arrive();
    expect(sales()).toHaveLength(0);
    expect(taken).toHaveLength(0);
  });
  it("a customer on hold has nothing sold or paid out, on arrival or when the hold comes while a deposit is waiting", async () => {
    customer["held_at"] = "2026-12-24T10:00:00Z";
    await arrive();
    expect(deposit()["details"].auto).toEqual({ state: "off" });
    delete customer["held_at"];
    const real = h.quidax.getMockImplementation()!;
    h.quidax.mockImplementation(async (m: string, p: string, b?: Row) => (p.startsWith("/markets/tickers/") ? res({}, 503) : real(m, p, b)));
    await arrive("d7");
    customer["held_at"] = "2026-12-24T11:00:00Z";
    h.quidax.mockImplementation(real);
    await sweepAutoConvert(sb, deps());
    expect(tables["rails_transactions"]!.find((t) => t["provider_ref"] === "d7")!["details"].auto).toMatchObject({ state: "kept", reason: "not_allowed" });
    expect(sales()).toHaveLength(0);
    expect(taken).toHaveLength(0);
    expect(paid).toHaveLength(0);
  });
  it("a deposit worth less than the minimum stays in the wallet and nothing is taken", async () => {
    await arrive("d2", { amount: "0.5" });
    expect(sales()).toHaveLength(0);
    expect(taken).toHaveLength(0);
    expect(deposit()["details"].auto).toMatchObject({ state: "kept", reason: "too_small" });
  });
  it("a deposit for a payment request is left to that request", async () => {
    tables["rails_crypto_checkouts"]!.push({ id: "k1", partner_id: "p1", customer_id: "c1", coin: "usdt", network: "trc20", address: "TQ5NMqJjhpQGK7YJbESKtGr", amount: null, received: "0", status: "pending", settle: "hold", sale_id: null, metadata: {}, created_at: "2026-12-24T00:59:00Z" });
    await arrive("d3", { payment_address: { address: "TQ5NMqJjhpQGK7YJbESKtGr", network: "trc20" } });
    expect(sales()).toHaveLength(0);
    expect(taken).toHaveLength(0);
  });
  it("with no price it waits and is sold on a later pass, still only once", async () => {
    const real = h.quidax.getMockImplementation()!;
    let priced = false;
    h.quidax.mockImplementation(async (m: string, p: string, b?: Row) => (!priced && p.startsWith("/markets/tickers/") ? res({}, 503) : real(m, p, b)));
    await arrive();
    expect(sales()).toHaveLength(0);
    expect(deposit()["details"].auto).toMatchObject({ state: "due", note: "fee_rate_unavailable" });
    priced = true;
    expect(await sweepAutoConvert(sb, deps())).toMatchObject({ checked: 1, sold: 1 });
    await sweepAutoConvert(sb, deps());
    expect(sales()).toHaveLength(1);
    expect(taken).toHaveLength(1);
  });
  it("a customer with no account here is paid into the account they named, only while it is in their own name", async () => {
    customer["safehaven_account_number"] = null;
    const put = (body: Row) => handleAutoConvert(new Request("https://x/customers/c1/crypto/auto-convert", { method: "PUT", body: JSON.stringify(body) }), "PUT", ["customers", "c1", "crypto", "auto-convert"], partner as any, deps());
    expect((await put({ enabled: true })).status).toBe(409);
    holder = "SOMEONE ELSE";
    expect(await (await put({ enabled: true, destination: { bank_code: "000014", account_number: "0987654321" } })).json()).toMatchObject({ error: "destination_name_mismatch" });
    expect(customer["payout_account_number"]).toBeUndefined();
    holder = "OBI ADA";
    const ok = await (await put({ enabled: true, destination: { bank_code: "000014", account_number: "0987654321", bank_name: "Access Bank" } })).json();
    expect(ok.auto_convert).toMatchObject({ enabled: true, choice: true, pays_into: { own_account: false, bank: "Access Bank", account_ending: "4321" } });
    await arrive();
    expect(paid[0]).toMatchObject({ code: "000014", to: "0987654321" });
    // The account is checked again at the sale: once it is in another name, nothing is taken and the coins stay.
    holder = "SOMEONE ELSE";
    await arrive("d5");
    expect(sales()).toHaveLength(1);
    expect(taken).toHaveLength(1);
  });
});

describe("the autopilot's rules", () => {
  it("swaps only when it brings in at least what the sale owes", () => {
    expect(worthSwapping(toUnits("145000"), toUnits("142100"))).toBe(true);
    expect(worthSwapping(toUnits("142099.99"), toUnits("142100"))).toBe(false);
  });
  it("moves only what is missing, in whole naira, and leaves room for the payout's own charge", () => {
    expect(topupAmount(toUnits("140679.20"), toUnits("145000"))).toBe("140680");
    expect(topupAmount(toUnits("140679.20"), toUnits("50300"))).toBe("50000");
    expect(topupAmount(toUnits("200"), toUnits("145000"))).toBe("1000");
    expect(topupAmount(toUnits("140679.20"), toUnits("900"))).toBeNull();
    expect(topupAmount(0n, toUnits("145000"))).toBeNull();
  });
  it("counts a swap or a payout as done only on the provider's plain word", () => {
    expect(swapState({ status: "completed" })).toBe("done");
    expect(swapState({ status: "confirmed" })).toBe("pending");
    expect(payoutState({ status: "Done" })).toBe("pending");
    expect(payoutState({ status: "done", done_at: "2026-12-24T16:00:00Z" })).toBe("done");
    expect(payoutState({ status: "rejected" })).toBe("failed");
  });
  it("recognises the platform's own account by its name", () => {
    expect(sameOwnAccount("HASHIT APP LIMITED", "Hashit App Ltd")).toBe(true);
    expect(sameOwnAccount("ADA OBI", "HASHIT APP LIMITED")).toBe(false);
  });
});

describe("the autopilot, end to end", () => {
  const since = () => tables["system_settings"]!.push({ key: "rails_crypto_autopilot", value: { on: true, since: new Date(Date.now() - 3_600_000).toISOString() } });
  const moves = (kind: string) => tables["rails_treasury_moves"]!.filter((m) => m["kind"] === kind);
  it("an unanswered top-up stays reserved after 30 minutes and never allows a replacement", async () => {
    since(); naira = 0; cryptoNaira = "200000";
    await arrive();
    tables["rails_treasury_moves"]!.push({ id: "old-topup", kind: "topup", state: "sent", reference: "old-ref", created_at: new Date(Date.now() - 3600000).toISOString() });
    const original = h.quidax.getMockImplementation()!;
    h.quidax.mockImplementation(async (m: string, p: string, b?: Row) => p === "/users/me/withdraws?currency=ngn" ? res({ data: [] }) : original(m, p, b));
    expect(await sweepTreasury(sb, ownAccount)).toMatchObject({ topped_up: null, note: "topup_unconfirmed" });
    expect(moves("topup")[0]!["state"]).toBe("unclear");
    await sweepTreasury(sb, ownAccount);
    expect(topups).toHaveLength(0); expect(moves("topup")).toHaveLength(1);
  });
  it("with the main account empty: the sale waits, its coins are swapped, the main account is topped up once, and the customer is paid once", async () => {
    since(); naira = 0;
    await arrive();
    expect(sales()[0]).toMatchObject({ status: "pending", details: { stage: "taken", waiting_on: "naira" } });
    const first = await sweepTreasury(sb, ownAccount);
    expect(first).toMatchObject({ on: true, swapped: 1 });
    expect(moves("swap")).toEqual([expect.objectContaining({ sale_id: sales()[0]!["id"], state: "done", coin: "usdt" })]);
    const owed = Math.ceil(Number(sales()[0]!["amount"]));
    expect(topups).toEqual([expect.objectContaining({ currency: "ngn", amount: String(owed), fund_uid: "0000000001", fund_uid2: "090286" })]);
    expect(moves("topup")).toEqual([expect.objectContaining({ state: "sent", provider_id: "FW-1" })]);
    // A second pass sends nothing again.
    await sweepTreasury(sb, ownAccount);
    await sweepTreasury(sb, ownAccount);
    expect(swaps).toHaveLength(1);
    expect(topups).toHaveLength(1);
    expect(paid).toHaveLength(0);
    // The naira lands in the main account; the sale itself pays the customer, once.
    naira = owed;
    for (const r of tables["rails_transactions"]!) r["updated_at"] = new Date(Date.now() - 60_000).toISOString();
    await settleCryptoSales(sb, deps());
    await settleCryptoSales(sb, deps());
    expect(paid).toHaveLength(1);
    expect(sales()[0]).toMatchObject({ status: "successful" });
  });
  it("does not swap for less than the sale owes", async () => {
    since(); naira = 0; quote = "100000";
    await arrive();
    expect(await sweepTreasury(sb, ownAccount)).toMatchObject({ swapped: 0, held_for_price: 1, note: expect.any(String) });
    expect(swaps).toHaveLength(0);
    expect(moves("swap")).toHaveLength(0);
  });
  it("moves no naira when the account found is not the platform's own", async () => {
    since(); naira = 0; foundName = "ADA OBI";
    await arrive();
    expect(await sweepTreasury(sb, ownAccount)).toMatchObject({ topped_up: null, note: "main_account_name_differs" });
    expect(topups).toHaveLength(0);
  });
  it("does nothing new while it is switched off, and sales made while it was off stay with the owner", async () => {
    since(); naira = 0;
    await setAutopilot(sb, false, "owner");
    await arrive();
    expect(await sweepTreasury(sb, ownAccount)).toMatchObject({ on: false, swapped: 0 });
    await setAutopilot(sb, true, "owner");
    await sweepTreasury(sb, ownAccount);
    expect(swaps).toHaveLength(0);
    expect(topups).toHaveLength(0);
  });
});
