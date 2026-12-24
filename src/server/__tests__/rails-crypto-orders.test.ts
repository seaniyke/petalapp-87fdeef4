import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ quidax: vi.fn(), safeHaven: vi.fn() }));
vi.mock("../rails/providers.server", () => ({ quidax: h.quidax, safeHaven: h.safeHaven }));

import { buyAt, buyRate, findDelivery, lockedRate, nextStep, publicOrder, deliveryRef } from "../rails/crypto-orders";
import { handleCryptoOrders, settleCryptoOrders, type CryptoOrderDeps } from "../rails/crypto-orders.server";
import { fromUnits, toUnits, conversionSplit } from "../rails/economics";
import { addressProblem } from "../rails/bank";

describe("price of a naira crypto order", () => {
  it("the customer pays exactly the naira asked; the business's fee is its share and the rest above cost is the margin", () => {
    const rate = buyRate("1600", 200, 100); // 2% margin, 1% business fee
    const p = buyAt("100000", "usdt", rate, "1600", 100)!;
    expect(fromUnits(p.partnerFee, 2)).toBe("1000.00");
    expect(p.partnerFee + p.spread + p.cost).toBeLessThanOrEqual(toUnits("100000"));
    expect(toUnits("100000") - (p.partnerFee + p.spread + p.cost)).toBeLessThan(toUnits("0.01"));
    expect(Number(fromUnits(p.coins, 6))).toBeCloseTo(100000 / (1600 * 1.02 / 0.99), 3);
  });
  it("keeps the price shown when the market moves a little, gives the better one when it falls, and stops when it jumps", () => {
    expect(lockedRate(toUnits("1650"), "1648")).toBe(toUnits("1648"));
    expect(lockedRate(toUnits("1600"), "1648")).toBe(toUnits("1600"));
    expect(lockedRate(toUnits("1700"), "1648")).toBeNull();
  });
  it("the business keeps all of its own fee and the margin is the platform's", () => {
    const s = conversionSplit(toUnits("1900"), 0n, 80, 2, toUnits("1000"));
    expect(s).toEqual({ fee: "2900.00", partner_share: "1000.00", platform_share: "1900.00" });
  });
});

describe("hand-over safety", () => {
  it("only a hand-over the provider says is done counts, and not finding one proves nothing", () => {
    const ref = deliveryRef("x");
    expect(findDelivery([{ reference: "a" }, { reference: ref, id: 7, status: "Done" }], ref)).toEqual({ state: "done", id: "7" });
    expect(findDelivery([{ reference: ref, id: 7, status: "processing" }], ref)).toEqual({ state: "pending", id: "7" });
    expect(findDelivery([{ reference: ref, id: 7, status: "rejected" }], ref)).toEqual({ state: "failed", id: "7" });
    expect(findDelivery([{ reference: "a" }], ref)).toBe("unknown");
    expect(findDelivery(null, ref)).toBe("unknown");
  });
  it("each stage has one next step", () => {
    expect([nextStep("opened"), nextStep("payment_unconfirmed"), nextStep("paid"), nextStep("delivering"), nextStep("delivered")]).toEqual(["check_payment", "check_payment", "deliver", "check_delivery", null]);
  });
  it("customers never see stages, cost or margin", () => {
    const o = publicOrder({ id: "1", status: "pending", amount: "5000", details: { stage: "paid", coin: "usdt", coins: "3.01", rate: "1650.00", cost_ngn: "4800", waiting_on: "liquidity" } });
    expect(o).toEqual({ id: "1", coin: "usdt", coins: "3.01", naira: "5000.00", rate: "1650.00", status: "processing", created_at: null });
  });
});

describe("sending crypto out", () => {
  it("refuses an address of the wrong shape for the network", () => {
    expect(addressProblem("usdt", "trc20", "TQ5NMqJjhpQGK7YJbESKtNCo86PJ89ujio")).toBeNull();
    expect(addressProblem("usdt", "trc20", "0x52908400098527886E0F7030069857D2E4169EE7")).toMatch(/Tron/);
    expect(addressProblem("eth", "erc20", "0x52908400098527886E0F7030069857D2E4169EE7")).toBeNull();
    expect(addressProblem("btc", "trc20", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq")).toMatch(/network/);
  });
});

// ───── the whole order, against a pretend database, bank and crypto provider ─────
type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const get = (r: Row, k: string) => (k === "details->>stage" ? r["details"]?.stage : r[k]);
  return {
    from(t: string) {
      const filters: [string, unknown][] = [];
      let patch: Row | null = null;
      const run = () => { const hit = (tables[t] ??= []).filter((r) => filters.every(([k, v]) => get(r, k) === v)); if (patch) for (const r of hit) Object.assign(r, patch); return hit; };
      const q: any = {
        select: () => q, order: () => q, limit: () => q, eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
        update: (p: Row) => { patch = p; return q; }, upsert: async () => ({ error: null }),
        maybeSingle: async () => ({ data: run()[0] ?? null }), then: (ok: (v: unknown) => unknown) => ok({ data: run() }),
      };
      return q;
    },
  };
}
const partner = { id: "p1", name: "Acme", fee_schedule: {}, platform_schedule: {}, exchange_fee_bps: 100 };
const customer = { id: "c1", quidax_user_id: "qx-c1", safehaven_account_id: "sh1", safehaven_account_number: "0123456789" };
let tables: Record<string, Row[]>, sb: ReturnType<typeof fakeDb>, bank: "confirmed" | "failed" | "uncertain", coins: string, sent: Row[], sendStatus: number, sendState: string;
const res = (data: unknown, status = 200) => ({ ok: status < 400, status, data });
function deps(): CryptoOrderDeps {
  return {
    json: (d, s = 200) => Response.json(d, { status: s }), err: (s, code) => Response.json({ error: code }, { status: s }),
    body: (async (req: Request, schema: any) => schema.parse(await req.json())) as any, db: async () => sb,
    record: async (_p, row) => {
      if (tables["rails_transactions"]!.some((r) => r["idempotency_key"] === row.idempotency_key)) throw new Error("duplicate");
      const { partner_fee: _own, ...rest } = row;
      const t = { id: `tx${tables["rails_transactions"]!.length + 1}`, partner_id: "p1", ...rest, fee: fromUnits(row.fee + (row.partner_fee ?? 0n), 2), partner_share: fromUnits(row.partner_fee ?? 0n, 2), created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      tables["rails_transactions"]!.push(t); return t;
    },
    replay: async (_p, key) => tables["rails_transactions"]!.find((r) => r["idempotency_key"] === key) ?? null,
    hasFunds: async () => true, transfer: async () => bank, customerOf: async () => customer, level: async () => null,
  };
}
const order = (key = "order-key-1", max = "9999999") => handleCryptoOrders(new Request("https://x/customers/c1/crypto/buy", { method: "POST", body: JSON.stringify({ coin: "usdt", amount: "50000", max_rate: max, idempotency_key: key }) }), "POST", ["customers", "c1", "crypto", "buy"], partner, deps());
const age = (seconds: number) => { for (const r of tables["rails_transactions"]!) r["updated_at"] = new Date(Date.now() - seconds * 1000).toISOString(); };

beforeEach(() => {
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0000000001";
  tables = { rails_transactions: [], rails_customers: [customer], system_settings: [] }; sb = fakeDb(tables); bank = "confirmed"; coins = "0"; sent = []; sendStatus = 200; sendState = "done";
  h.safeHaven.mockReset(); h.quidax.mockReset();
  h.quidax.mockImplementation(async (method: string, path: string, body?: Row) => {
    if (method === "POST" && path === "/users/me/swap_quotation") return res({ data: { id: "preflight", from_currency: body!["from_currency"], to_currency: body!["to_currency"], from_amount: "10000", to_amount: body!["to_amount"] ?? "5" } });
    if (path.startsWith("/markets/tickers/")) return res({ data: { ticker: { sell: "1600", last: "1600" } } });
    if (path === "/users/me/wallets/usdt") return res({ data: { balance: coins } });
    if (path === "/users/me/wallets/ngn") return res({ data: { balance: "0" } });
    if (method === "POST" && path === "/users/me/withdraws") { if (sendStatus === 200) sent.push(body!); return res({ data: { id: "w1", status: sendState } }, sendStatus); }
    if (method === "GET" && path.startsWith("/users/me/withdraws")) return res({ data: sent.map((s) => ({ reference: s["reference"], id: "w1", status: sendState })) });
    return res({}, 404);
  });
});

describe("pay first, coins follow", () => {
  it("a current minimum refusal starts no order and makes no bank payment", async () => {
    const original = h.quidax.getMockImplementation()!;
    h.quidax.mockImplementation(async (m: string, p: string, b?: Row) => p === "/users/me/swap_quotation" ? res({ message: "The minimum swap amount is 100 USDT" }, 400) : original(m, p, b));
    const d = deps(), transfer = vi.fn(d.transfer); d.transfer = transfer;
    const r = await handleCryptoOrders(new Request("https://x/customers/c1/crypto/buy", { method: "POST", body: JSON.stringify({ coin: "usdt", amount: "50000", max_rate: "9999999", idempotency_key: "buy-small-1" }) }), "POST", ["customers", "c1", "crypto", "buy"], partner, d);
    expect(r.status).toBe(422); expect(await r.json()).toMatchObject({ error: "crypto_below_minimum", minimum: "100" });
    expect(tables["rails_transactions"]).toHaveLength(0); expect(transfer).not.toHaveBeenCalled(); expect(sent).toHaveLength(0);
  });
  it("hands the coins over at once when the platform holds them", async () => {
    coins = "1000";
    const r = await order(), j: any = await r.json();
    expect(r.status).toBe(201);
    expect(j.order.status).toBe("completed");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ currency: "usdt", fund_uid: "qx-c1", amount: j.order.coins });
  });

  it("with no coins the customer is charged, the order waits, nothing is refunded, and it completes at the paid price once coins arrive", async () => {
    const r = await order(), j: any = await r.json();
    expect(r.status).toBe(202);
    expect(j.order.status).toBe("processing");
    const tx = tables["rails_transactions"]![0]!;
    expect(tx["status"]).toBe("pending");
    expect(tx["details"]).toMatchObject({ stage: "paid", waiting_on: "liquidity", fee_collection: "collected" });
    expect(sent).toHaveLength(0);

    age(60);
    expect(await settleCryptoOrders(sb)).toMatchObject({ checked: 1, completed: 0, waiting: 1 });
    expect(tx["status"]).toBe("pending"); // still never failed or refunded

    coins = "1000"; age(60);
    expect(await settleCryptoOrders(sb)).toMatchObject({ completed: 1, waiting: 0 });
    expect(tx["status"]).toBe("successful");
    expect(sent).toHaveLength(1);
    expect(sent[0]!["amount"]).toBe(j.order.coins);
  });

  it("asks the customer to look again when the price jumped, and takes nothing", async () => {
    const r = await order("order-key-2", "1000");
    expect(r.status).toBe(409);
    expect(((await r.json()) as any).error).toBe("price_moved");
    expect(tables["rails_transactions"]).toHaveLength(0);
  });

  it("a payment the bank refused places no order", async () => {
    bank = "failed"; coins = "1000";
    const r = await order();
    expect(r.status).toBe(402);
    expect(tables["rails_transactions"]![0]).toMatchObject({ status: "failed" });
    expect(sent).toHaveLength(0);
  });

  it("an unconfirmed payment hands nothing over, whatever a statement says, until the owner settles it", async () => {
    bank = "uncertain"; coins = "1000";
    expect((await order()).status).toBe(202);
    const tx = tables["rails_transactions"]![0]!;
    expect(tx["details"].stage).toBe("payment_unconfirmed");
    age(600);
    h.safeHaven.mockResolvedValue(res({ data: [{ narration: `Crypto purchase cbp-${tx["id"]}`, paymentReference: `cbp-${tx["id"]}`, type: "Debit" }] }));
    await settleCryptoOrders(sb);
    expect(sent).toHaveLength(0);
    expect(tx).toMatchObject({ status: "pending", details: { stage: "payment_unconfirmed", waiting_on: "owner" } });
  });

  it("coins the provider has only accepted are not booked as delivered until it says done; a failed hand-over is tried again", async () => {
    coins = "1000"; sendState = "processing";
    expect((await order()).status).toBe(202);
    const tx = tables["rails_transactions"]![0]!;
    expect(tx).toMatchObject({ status: "pending", details: { stage: "delivering", delivery_id: "w1" } });
    h.quidax.mockImplementationOnce(async () => res({ data: { id: "w1", status: "rejected" } })); // read back by id
    age(600); await settleCryptoOrders(sb);
    expect(tx).toMatchObject({ status: "pending", details: { stage: "paid", attempt: 1 } });
    sendState = "done"; age(60); await settleCryptoOrders(sb);
    expect(tx["status"]).toBe("successful");
    expect(sent.map((x) => x["reference"])).toEqual([`cbd-${tx["id"]}`, `cbd-${tx["id"]}-1`]);
  });

  it("a hand-over with no clear answer is never sent twice", async () => {
    coins = "1000"; sendStatus = 502;
    expect((await order()).status).toBe(202);
    const tx = tables["rails_transactions"]![0]!;
    expect(tx["details"]).toMatchObject({ stage: "delivering", send_attempted: true });
    sendStatus = 200; age(600);
    await settleCryptoOrders(sb); // the provider's list does not show it: that proves nothing
    age(6000); await settleCryptoOrders(sb);
    expect(sent).toHaveLength(0);
    expect(tx).toMatchObject({ status: "pending", details: { stage: "delivering" } });
    sent.push({ reference: deliveryRef(tx["id"]) }); age(600); // it did go through the first time
    await settleCryptoOrders(sb);
    expect(tx["status"]).toBe("successful");
    expect(sent).toHaveLength(1);
  });

  it("the same request twice is one order", async () => {
    coins = "1000";
    await order("same-key-123");
    const again: any = await (await order("same-key-123")).json();
    expect(again.replayed).toBe(true);
    expect(tables["rails_transactions"]).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });
});
