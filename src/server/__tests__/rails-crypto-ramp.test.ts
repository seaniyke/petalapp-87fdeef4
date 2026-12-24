import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ quidax: vi.fn(), safeHaven: vi.fn() }));
vi.mock("../rails/providers.server", () => ({ quidax: h.quidax, safeHaven: h.safeHaven }));
vi.mock("../rails/customer-alert.server", () => ({ emailCustomerAlert: async () => undefined }));

import { addressOn, checkoutFor, checkoutState, lockedSellRate, publicSale, readAddress, readDeposit, receiveNetwork, saleProgress, sameAddress, sellAt, sellRate } from "../rails/crypto-ramp";
import { bookDeposit, depositAddress, handleCryptoSales, settleCryptoSales, type RampDeps } from "../rails/crypto-ramp.server";
import { cryptoFacts, transactionEvent } from "../rails/transaction-event";
import { fromUnits, toUnits } from "../rails/economics";

const USDC = { default_network: "erc20", networks: [{ id: "erc20", name: "Ethereum", deposits_enabled: true, withdraws_enabled: true }, { id: "arbitrum", name: "Arbitrum One", deposits_enabled: true, withdraws_enabled: false }, { id: "lisk", name: "Lisk", deposits_enabled: false, withdraws_enabled: false }] };

describe("which network a coin is received on", () => {
  it("answers the network asked for, the wallet's own when none is named, and refuses one that is off or unknown", () => {
    expect(receiveNetwork(USDC, "arbitrum")).toEqual({ network: "arbitrum" });
    expect(receiveNetwork(USDC, null)).toEqual({ network: "erc20" });
    expect(receiveNetwork(USDC, "lisk")).toEqual({ refused: "deposits_off" });
    expect(receiveNetwork(USDC, "tron")).toEqual({ refused: "unknown_network" });
  });
  it("reads an address only when one is there, and treats 0x addresses as the same whatever their letter case", () => {
    expect(readAddress({ id: 9, address: "0xc0a1AbCdEf0123456789", network: "ARBITRUM", destination_tag: null })).toEqual({ id: "9", address: "0xc0a1AbCdEf0123456789", network: "arbitrum", tag: null });
    expect(readAddress({ id: 9, address: null, network: "ARBITRUM" })).toBeNull();
    expect(addressOn([{ address: "0xaaaaaaaaaaaaaaaa", network: "ERC20" }, { address: "So1anaAddre55So1ana", network: "SOLANA" }], "solana")?.address).toBe("So1anaAddre55So1ana");
    expect(sameAddress("0xABCDEFabcdef0000", "0xabcdefABCDEF0000")).toBe(true);
    expect(sameAddress("TQ5NMqJjhpQGK7YJ", "tq5nmqjjhpqgk7yj")).toBe(false);
  });
});

describe("price of a sale", () => {
  it("the customer gets the price shown; the business's fee is its share and the rest below market value is the margin", () => {
    const rate = sellRate("1450", 200, 100); // 2% margin, 1% business fee
    const p = sellAt("100", rate, "1450", 200, 100)!;
    expect(fromUnits(p.gross, 2)).toBe("145000.00");
    expect(fromUnits(p.partnerFee, 2)).toBe("1421.00"); // 1% of what is left after the 2% margin
    expect(p.naira + p.partnerFee + p.spread).toBe(p.gross);
    expect(Number(fromUnits(p.naira, 2))).toBeCloseTo(100 * 1450 * 0.98 * 0.99, 1);
  });
  it("a fixed fee that would swallow the sale gives no price", () => {
    expect(sellAt("1", sellRate("1450", 200, 0), "1450", 200, 0, toUnits("5000"))).toBeNull();
  });
  it("keeps the price shown when the market dips a little, gives the better one when it rises, and stops when it drops", () => {
    expect(lockedSellRate(toUnits("1398"), "1400")).toBe(toUnits("1400"));
    expect(lockedSellRate(toUnits("1420"), "1400")).toBe(toUnits("1420"));
    expect(lockedSellRate(toUnits("1380"), "1400")).toBeNull();
    expect(lockedSellRate(toUnits("1380"), undefined)).toBe(toUnits("1380"));
  });
});

describe("what a customer sees of a sale", () => {
  it("four steps, and never the stage names, the market value or the full account number", () => {
    const tx = { id: "1", status: "pending", amount: "140000", details: { stage: "taken", coin: "usdt", coins: "100.000000", rate: "1400.00", gross_ngn: "145000.00", waiting_on: "naira", destination: { bank_code: "090286", account_number: "0123456789", bank_name: "Safe Haven MFB" } } };
    expect(saleProgress(tx)).toMatchObject({ step: 2, of: 4, name: "converting" });
    const s = publicSale(tx);
    expect(s).toMatchObject({ status: "processing", naira: "140000.00", paid_to: { bank: "Safe Haven MFB", account_ending: "6789" } });
    expect(JSON.stringify(s)).not.toMatch(/"stage"|"taken"|145000|0123456789|waiting_on/);
    expect(saleProgress({ status: "successful", details: { stage: "paid" } })).toMatchObject({ step: 4, name: "completed" });
  });
});

describe("payment requests", () => {
  it("a request is paid when what arrived covers what was asked, part paid when it does not, and paid at any amount when none was asked", () => {
    expect(checkoutState("25", toUnits("25"))).toBe("paid");
    expect(checkoutState("25", toUnits("24.99"))).toBe("underpaid");
    expect(checkoutState(null, toUnits("0.5"))).toBe("paid");
    expect(checkoutState("25", 0n)).toBe("pending");
  });
  it("reads a deposit as the provider reports it and matches it to the request on its address", () => {
    const dep = readDeposit({ id: "d1", currency: "USDC", amount: "25.0000000000000000", status: "accepted", txid: "0xabc", user: { id: "qx-c1" }, payment_address: { address: "0xC0A1000000000000", network: "ERC20" }, created_at: "2026-12-24T01:00:00Z" })!;
    expect(dep).toMatchObject({ id: "d1", userId: "qx-c1", coin: "usdc", amount: "25.000000", status: "successful", address: "0xC0A1000000000000" });
    expect(readDeposit({ id: "d2", currency: "USDC", amount: "0", status: "accepted", user: { id: "u" } })).toBeNull();
    const open = { id: "k2", coin: "usdc", address: "0xc0a1000000000000", status: "pending", created_at: "2026-12-24T00:59:00Z" };
    const older = { id: "k1", coin: "usdc", address: "0xc0a1000000000000", status: "paid", created_at: "2026-12-23T00:00:00Z" };
    expect(checkoutFor(dep, [older, open])?.id).toBe("k2");
    expect(checkoutFor(dep, [older])?.id).toBe("k1"); // a late payment still counts toward the request that used the address
    expect(checkoutFor(dep, [{ ...open, address: "0xdead000000000000" }])).toBeNull();
  });
  it("a business is told only named facts about the crypto behind a payment", () => {
    const facts = cryptoFacts({ coin: "usdc", network: "arbitrum", txid: "0xabc", secret: "x", checkout: { id: "k1", status: "paid", reference: "camp-7", amount: "25.000000", received: "25.000000", metadata: { campaign: "7" }, address: "0x1" } });
    expect(facts).toEqual({ coin: "usdc", network: "arbitrum", txid: "0xabc", checkout: { id: "k1", status: "paid", reference: "camp-7", amount: "25.000000", received: "25.000000", metadata: { campaign: "7" } } });
    const line = { id: "t1", customer_id: "c1", idempotency_key: null, kind: "crypto_deposit", amount: "25", currency: "usdc", fee: "0", provider_ref: "d1", created_at: "x", crypto: { coin: "usdc" } };
    expect(transactionEvent(line, "successful", "y", line).data).toMatchObject({ kind: "crypto_deposit", crypto: { coin: "usdc" } });
    expect("crypto" in transactionEvent({ ...line, crypto: undefined }, "successful", "y", line).data).toBe(false);
  });
});

// ───── the whole sale, against a pretend database, bank and crypto provider ─────
type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  const get = (r: Row, k: string) => (k.startsWith("details->>") ? r["details"]?.[k.slice(10)] : r[k]);
  return {
    rpc: async (_name: string, args: Row) => {
      const k = tables["rails_crypto_checkouts"]!.find((x) => x["id"] === args["p_checkout"]);
      if (!k) return { data: null };
      const total = tables["rails_transactions"]!.filter((t) => t["kind"] === "crypto_deposit" && t["status"] === "successful" && t["details"]?.checkout_id === k["id"]).reduce((a, t) => a + Number(t["amount"]), 0);
      k["received"] = String(total); k["status"] = k["amount"] == null || total >= Number(k["amount"]) ? "paid" : "underpaid";
      return { data: k };
    },
    from(t: string) {
      const filters: ((r: Row) => boolean)[] = [];
      let patch: Row | null = null;
      const run = () => { const hit = (tables[t] ??= []).filter((r) => filters.every((f) => f(r))); if (patch) for (const r of hit) Object.assign(r, patch); return hit; };
      const q: any = {
        select: () => q, order: () => q, limit: () => q, gt: () => q,
        eq: (k: string, v: unknown) => { filters.push((r) => get(r, k) === v); return q; },
        is: (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return q; },
        not: (k: string) => { filters.push((r) => r[k] != null); return q; },
        in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; },
        update: (p: Row) => { patch = p; return q; }, upsert: async (row: Row) => { (tables[t] ??= []).push(row); return { error: null }; },
        maybeSingle: async () => ({ data: run()[0] ?? null }), then: (ok: (v: unknown) => unknown) => ok({ data: run() }),
      };
      return q;
    },
  };
}
const partner = { id: "p1", name: "Acme", fee_schedule: {}, platform_schedule: {}, exchange_fee_bps: 100 };
const customer = { id: "c1", partner_id: "p1", pooled: false, first_name: "Ada", last_name: "Obi", quidax_user_id: "qx-c1", safehaven_account_number: "0123456789" };
let tables: Record<string, Row[]>, sb: ReturnType<typeof fakeDb>, bank: "confirmed" | "failed" | "uncertain", naira: number, held: string, taken: Row[], paid: Row[], takeStatus: number, made: Row[];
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
    resolveBank: async () => ({ name: "ADA OBI", session: "sess" }),
    sendBank: async (_from, _s, _code, to, amount, ref) => { if (bank !== "failed") paid.push({ to, amount: fromUnits(amount, 2), ref }); return bank; },
    partnerOf: async () => partner,
  };
}
const sell = (key = "sale-key-1", body: Row = {}) => handleCryptoSales(new Request("https://x/customers/c1/crypto/sell", { method: "POST", body: JSON.stringify({ coin: "usdt", amount: "100", idempotency_key: key, ...body }) }), "POST", ["customers", "c1", "crypto", "sell"], partner, deps());
const age = (seconds: number) => { for (const r of tables["rails_transactions"]!) r["updated_at"] = new Date(Date.now() - seconds * 1000).toISOString(); };

beforeEach(() => {
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0000000001"; process.env["QUIDAX_MASTER_USER_ID"] = "qx-master";
  tables = { rails_transactions: [], rails_customers: [customer], system_settings: [], rails_crypto_checkouts: [], rails_crypto_addresses: [] }; sb = fakeDb(tables);
  bank = "confirmed"; naira = 1_000_000; held = "500"; taken = []; paid = []; takeStatus = 200; made = [];
  h.safeHaven.mockReset(); h.quidax.mockReset();
  h.safeHaven.mockImplementation(async (_m: string, path: string) => path.startsWith("/accounts") ? res({ data: [{ accountNumber: "0000000001", accountBalance: naira, lienBalance: 0, accountName: "MAIN" }] }) : res({ statusCode: 404 }, 200));
  h.quidax.mockImplementation(async (method: string, path: string, body?: Row) => {
    if (method === "POST" && path === "/users/me/swap_quotation") return res({ data: { id: "preflight", from_currency: body!["from_currency"], to_currency: body!["to_currency"], from_amount: body!["from_amount"], to_amount: "145000" } });
    if (path.startsWith("/markets/tickers/")) return res({ data: { ticker: { buy: "1450", last: "1451" } } });
    if (method === "GET" && path === "/users/qx-c1/wallets/usdt") return res({ data: { balance: held } });
    if (method === "GET" && path === "/users/qx-c1/wallets/usdc") return res({ data: { balance: "0", ...USDC } });
    if (method === "GET" && path === "/users/qx-c1/wallets/usdc/address") return res({ data: { id: "a0", address: "0xdefa0000000000000000", network: "ERC20" } });
    if (method === "POST" && path.startsWith("/users/qx-c1/wallets/usdc/addresses")) { const n = new URL(`https://x${path}`).searchParams.get("network") ?? ""; made.push({ n }); return res({ data: { id: `a${made.length}`, address: `0xc0a1${String(made.length).padStart(16, "0")}`, network: (n || "erc20").toUpperCase() } }); }
    if (method === "POST" && path === "/users/qx-c1/withdraws") { if (takeStatus === 200) taken.push(body!); return res({ data: { id: "w1", status: "done" } }, takeStatus); }
    return res({}, 404);
  });
});

describe("coins first, naira follows", () => {
  it("takes the coins and pays the customer's own bank account at once when the naira is there", async () => {
    const r = await sell(), j: any = await r.json();
    expect(r.status).toBe(201);
    expect(j.sale).toMatchObject({ status: "completed", coin: "usdt", coins: "100.000000", paid_to: { account_ending: "6789" } });
    expect(j.transaction).toBeUndefined();
    expect(taken).toEqual([expect.objectContaining({ currency: "usdt", amount: "100.000000", fund_uid: "qx-master" })]);
    expect(paid).toEqual([{ to: "0123456789", amount: j.sale.naira, ref: "csp-tx1" }]);
  });

  it("with no naira in the main account the sale waits as processing, is never failed, and is paid at the price it was sold at once the naira arrives", async () => {
    naira = 5_000;
    const r = await sell(), j: any = await r.json();
    expect(r.status).toBe(202);
    expect(j.sale).toMatchObject({ status: "processing", progress: { step: 2, name: "converting" } });
    const tx = tables["rails_transactions"]![0]!;
    expect(tx["details"]).toMatchObject({ stage: "taken", waiting_on: "naira" });
    expect(taken).toHaveLength(1);
    expect(paid).toHaveLength(0);

    age(60);
    expect(await settleCryptoSales(sb, deps())).toMatchObject({ checked: 1, completed: 0, waiting: 1, short_naira: j.sale.naira });
    expect(tx["status"]).toBe("pending");

    naira = 1_000_000; age(60);
    expect(await settleCryptoSales(sb, deps())).toMatchObject({ completed: 1, waiting: 0, short_naira: "0.00" });
    expect(tx["status"]).toBe("successful");
    expect(taken).toHaveLength(1); // the coins were moved once
    expect(paid).toEqual([{ to: "0123456789", amount: j.sale.naira, ref: "csp-tx1" }]);
  });

  it("a bank answer that is not clear is never sent again by code", async () => {
    bank = "uncertain";
    const r = await sell();
    expect(r.status).toBe(202);
    const tx = tables["rails_transactions"]![0]!;
    expect(tx["details"]).toMatchObject({ stage: "paying", pay_attempted: true, waiting_on: "confirmation" });
    bank = "confirmed"; age(600);
    await settleCryptoSales(sb, deps()); await settleCryptoSales(sb, deps());
    expect(paid).toHaveLength(1);
    expect(tx["status"]).toBe("pending");
  });

  it("a payment the bank plainly refused is tried again with a new reference", async () => {
    bank = "failed";
    await sell();
    const tx = tables["rails_transactions"]![0]!;
    expect(tx["details"]).toMatchObject({ stage: "taken", attempt: 1 });
    bank = "confirmed"; age(60);
    await settleCryptoSales(sb, deps());
    expect(paid).toEqual([expect.objectContaining({ ref: "csp-tx1-1" })]);
    expect(tx["status"]).toBe("successful");
  });

  it("coins the provider refused to move end the sale with nothing taken and nothing paid", async () => {
    takeStatus = 422;
    const r = await sell(), j: any = await r.json();
    expect(r.status).toBe(422);
    expect(j.error).toBe("coins_not_taken");
    expect(tables["rails_transactions"]![0]!["status"]).toBe("failed");
    expect(paid).toHaveLength(0);
  });

  it("refuses to sell more than the wallet holds, and a price that dropped, before anything moves", async () => {
    expect((await sell("sale-key-2", { amount: "900" })).status).toBe(402);
    const moved = await sell("sale-key-3", { min_rate: "2000" });
    expect(moved.status).toBe(409);
    expect(((await moved.json()) as any).error).toBe("price_moved");
    expect(tables["rails_transactions"]).toHaveLength(0);
    expect(taken).toHaveLength(0);
  });

  it("an attempt that was overtaken by a newer one sends nothing", async () => {
    naira = 5_000;
    await sell();
    const tx = tables["rails_transactions"]![0]!;
    naira = 1_000_000; age(60);
    // A slow first attempt reaches the bank step only after a second attempt has re-entered the same stage.
    const d = deps(), slow = d.resolveBank;
    let overtaken = false;
    d.resolveBank = async (...a) => { if (!overtaken) { overtaken = true; tx["details"] = { ...tx["details"], claim: "a-newer-attempt" }; } return slow(...a); };
    await settleCryptoSales(sb, d);
    expect(paid).toHaveLength(0);
    expect(tx["status"]).toBe("pending");
  });

  it("the same request twice makes one sale", async () => {
    await sell("sale-key-9");
    const again = await sell("sale-key-9");
    expect(((await again.json()) as any).replayed).toBe(true);
    expect(tables["rails_transactions"]).toHaveLength(1);
    expect(taken).toHaveLength(1); expect(paid).toHaveLength(1);
  });

  it("pays another bank only when the account is in the customer's own name", async () => {
    const d = deps(); d.resolveBank = async () => ({ name: "SOMEONE ELSE", session: "s" });
    const r = await handleCryptoSales(new Request("https://x", { method: "POST", body: JSON.stringify({ coin: "usdt", amount: "100", idempotency_key: "sale-key-4", destination: { bank_code: "058", account_number: "1234567890" } }) }), "POST", ["customers", "c1", "crypto", "sell"], partner, d);
    expect(r.status).toBe(422);
    expect(((await r.json()) as any).error).toBe("destination_name_mismatch");
    expect(taken).toHaveLength(0);
  });
});

describe("receiving", () => {
  it("asks for the named network, keeps the address, and never answers with another network's address", async () => {
    const a = await depositAddress(sb, customer, "usdc", "arbitrum");
    expect(a).toMatchObject({ network: "arbitrum", address: { address: "0xc0a10000000000000001" } });
    expect(made).toEqual([{ n: "arbitrum" }]);
    const again = await depositAddress(sb, customer, "usdc", "arbitrum");
    expect(again).toMatchObject({ address: { address: "0xc0a10000000000000001" } });
    expect(made).toHaveLength(1);
    expect(await depositAddress(sb, customer, "usdc", null)).toMatchObject({ network: "erc20", address: { address: "0xdefa0000000000000000" } });
    expect(await depositAddress(sb, customer, "usdc", "lisk")).toMatchObject({ refusal: { code: "network_deposits_off" } });
  });

  it("books a deposit once, counts it toward its payment request, and a repeated alert adds nothing", async () => {
    tables["rails_crypto_checkouts"]!.push({ id: "k1", partner_id: "p1", customer_id: "c1", coin: "usdc", network: "arbitrum", address: "0xc0a10000000000000001", amount: "25", received: "0", status: "pending", settle: "hold", sale_id: null, reference: "camp-7", metadata: { campaign: "7" }, created_at: "2026-12-24T00:59:00Z" });
    const alert = { id: "d1", currency: "USDC", amount: "25.0", status: "accepted", txid: "0xabc", user: { id: "qx-c1" }, payment_address: { address: "0xC0A10000000000000001", network: "ERC20" } };
    const first = await bookDeposit(sb, alert, "webhook", deps());
    expect(first?.tx).toMatchObject({ kind: "crypto_deposit", status: "successful", amount: "25.000000", provider_ref: "d1" });
    expect(first?.tx.details).toMatchObject({ checkout_id: "k1", network: "arbitrum", public: { coin: "usdc", network: "arbitrum", checkout: { id: "k1", reference: "camp-7", status: "paid", received: "25.000000" } } });
    expect(first?.checkout).toMatchObject({ status: "paid", received: "25" });
    await bookDeposit(sb, alert, "reread", deps());
    expect(tables["rails_transactions"]).toHaveLength(1);
    expect(tables["rails_crypto_checkouts"]![0]!["received"]).toBe("25");
  });

  it("a deposit first seen unconfirmed counts only once it settles", async () => {
    tables["rails_crypto_checkouts"]!.push({ id: "k1", partner_id: "p1", customer_id: "c1", coin: "usdc", network: "arbitrum", address: "0xc0a10000000000000001", amount: "25", received: "0", status: "pending", settle: "hold", sale_id: null, metadata: {}, created_at: "2026-12-24T00:59:00Z" });
    const seen = { id: "d1", currency: "USDC", amount: "10", status: "confirmation", user: { id: "qx-c1" }, payment_address: { address: "0xc0a10000000000000001" } };
    await bookDeposit(sb, seen, "webhook", deps());
    expect(tables["rails_crypto_checkouts"]![0]!["status"]).toBe("pending");
    await bookDeposit(sb, { ...seen, status: "accepted" }, "webhook", deps());
    expect(tables["rails_transactions"]).toHaveLength(1);
    expect(tables["rails_transactions"]![0]!["status"]).toBe("successful");
    expect(tables["rails_crypto_checkouts"]![0]!).toMatchObject({ status: "underpaid", received: "10" });
  });

  it("a deposit for nobody we know is ignored", async () => {
    expect(await bookDeposit(sb, { id: "d9", currency: "USDT", amount: "5", status: "accepted", user: { id: "stranger" } }, "webhook", deps())).toBeNull();
    expect(tables["rails_transactions"]).toHaveLength(0);
  });
});
