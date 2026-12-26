import { describe, expect, it, vi } from "vitest";
import { attachedSource, balanceAnswer, cardPurchaseFee, declineCode, floatSettlement, gatewayAnswer, gatewayRequest, payable, withdrawalParts } from "../rails/card-float";
import { brandOffered, publicCard } from "../rails/cards";
import { settleFloatCard, withdrawFloatCard } from "../rails/card-float.server";
import { cleanMarkups, computeFee, effectiveSchedule, fromUnits, ruleFor, toUnits, type FeeSchedule } from "../rails/economics";

const cashReturn = vi.hoisted(() => ({ confirmed: true }));
vi.mock("../rails/card-return.server", () => ({ returnCardCash: async (_sb: any, row: any) => ({ row, confirmed: cashReturn.confirmed }) }));

const ask = (over: Record<string, unknown> = {}) => ({
  type: "authorization.request",
  data: { object: { _id: "auth1", card: { _id: "card1", fundingSource: { type: "gateway" } }, amount: 0, fee: 5, vat: 0, currency: "NGN", merchantAmount: 1000, merchant: { name: "Shop", category: "5411" }, transactionMetadata: { channel: "web" }, pendingRequest: { amount: 1005, currency: "NGN", merchantAmount: 1000 }, ...over } },
});

describe("float cards: what the card provider asks", () => {
  it("holds the whole charge, purchase plus the provider's fee", () => {
    const r = gatewayRequest(ask());
    expect(r).toMatchObject({ kind: "authorize", sudoCardId: "card1", authId: "auth1", amount: 1005, currency: "NGN" });
    expect(r && r.kind === "authorize" && r.details).toMatchObject({ merchant: "Shop", channel: "web", purchase: 1000 });
  });
  it("adds purchase, fee and tax when no total is stated", () => {
    expect(gatewayRequest(ask({ pendingRequest: null, vat: 0.375 }))).toMatchObject({ amount: 1005.375 });
  });
  it("reads a balance enquiry by the card's own id", () => {
    expect(gatewayRequest({ type: "card.balance", data: { object: { _id: "card1" } } })).toEqual({ kind: "balance", sudoCardId: "card1" });
  });
  it("ignores anything it cannot identify", () => {
    expect(gatewayRequest(ask({ card: null }))).toBeNull();
    expect(gatewayRequest(ask({ _id: "" }))).toBeNull();
    expect(gatewayRequest({ type: "transaction.created", data: { object: { _id: "t" } } })).toBeNull();
    expect(gatewayRequest(null)).toBeNull();
  });
  it("puts only a positive naira amount to the balance", () => {
    expect(payable({ amount: 1005, currency: "NGN" })).toBe(true);
    expect(payable({ amount: 10, currency: "USD" })).toBe(false);
    expect(payable({ amount: 0, currency: "NGN" })).toBe(false);
  });
});

describe("float cards: what the card provider is told", () => {
  it("approves only an explicit approval", () => {
    expect(gatewayAnswer({ approved: true, reason: "approved" })).toEqual({ status: 200, body: { statusCode: 200, responseCode: "00", data: { responseCode: "00" } } });
    for (const r of [{ approved: "true" }, { approved: 1 }, {}, null, undefined]) expect(gatewayAnswer(r as never).status).toBe(400);
  });
  it("says not enough money, refused, or could not decide", () => {
    expect(gatewayAnswer({ approved: false, reason: "insufficient_funds" }).body).toMatchObject({ statusCode: 400, data: { responseCode: "51" } });
    expect(gatewayAnswer({ approved: false, reason: "card_inactive" }).body).toMatchObject({ data: { responseCode: "05" } });
    expect(gatewayAnswer(null).body).toMatchObject({ data: { responseCode: "96" } });
    expect(declineCode("not_allowed")).toBe("05");
  });
  it("answers a balance enquiry, never below zero, and refuses a card it does not keep", () => {
    expect(balanceAnswer("1234.50").body).toMatchObject({ statusCode: 200, data: { responseCode: "00", balance: 1234.5 } });
    expect(balanceAnswer(-20).body).toMatchObject({ data: { balance: 0 } });
    expect(balanceAnswer(null).status).toBe(400);
  });
});

describe("float cards: later alerts", () => {
  it("reads a completed payment, a refund and a hold that never completed", () => {
    expect(floatSettlement({ type: "transaction.created", data: { object: { _id: "tx1", authorization: "auth1", amount: -1005, fee: -5 } } })).toEqual({ event: "capture", auth: "auth1", tx: "tx1", amount: 1005, providerFee: 5, providerVat: 0 });
    expect(floatSettlement({ type: "transaction.refund", data: { object: { _id: "tx2", authorization: "auth1", amount: 1005, fee: 5 } } })).toEqual({ event: "refund", auth: "auth1", tx: "tx2", amount: 1005, providerFee: 5, providerVat: 0 });
    expect(floatSettlement({ type: "authorization.declined", data: { object: { _id: "auth1", amount: -1005 } } })).toEqual({ event: "release", auth: "auth1", tx: null, amount: 0, providerFee: 0, providerVat: 0 });
    expect(floatSettlement({ type: "card.updated", data: { object: { _id: "card1" } } })).toBeNull();
  });
  it("reads the funding source a new card was given", () => {
    expect(attachedSource({ fundingSource: "fs1" })).toBe("fs1");
    expect(attachedSource({ fundingSource: { _id: "fs1", type: "gateway" } })).toBe("fs1");
    expect(attachedSource({})).toBeNull();
  });
});

describe("float cards: total processing fee", () => {
  it("charges ₦20 in all when Sudo charges ₦5 plus ₦0.38 VAT, leaving ₦14.62 for Quarter", () => {
    expect(cardPurchaseFee(computeFee("0", ruleFor("card_purchase", null)), 5, 0.375)).toEqual({ quarterFee: "14.62", totalFee: "20.00", providerCost: "5.38" });
  });
  it("never adds a second ₦20 on top of the provider's charge, and never takes a negative margin", () => {
    expect(cardPurchaseFee(computeFee("0", ruleFor("card_purchase", null)), 25, 1.875)).toEqual({ quarterFee: "0.00", totalFee: "26.88", providerCost: "26.88" });
  });
  it("keeps the whole processing fee for Quarter", () => {
    expect(ruleFor("card_purchase", null)).toMatchObject({ flat: "20", partner_pct: 0, platform_only: true });
  });
});

describe("float cards: Quarter's recorded margin", () => {
  it("credits a transaction.created refund without recording another purchase or fee", async () => {
    const rpc = vi.fn(async () => ({ data: { applied: true, partner_id: "p1", customer_id: "c1", quarter_fee: 14.62 }, error: null }));
    const from = vi.fn();
    const event = { type: "transaction.created", data: { object: { _id: "refund1", authorization: "auth1", type: "refund", amount: 56.38, fee: 5, vat: 0.38 } } };
    expect(await settleFloatCard({ rpc, from }, "card1", event)).toEqual({ ok: true, quarterFee: null });
    expect(rpc).toHaveBeenCalledWith("rails_card_settle", { p_card: "card1", p_event: "refund", p_auth: "auth1", p_tx: "refund1", p_amount: 56.38 });
    expect(from).not.toHaveBeenCalled();
  });
  it("never treats a positive credit or explicitly labelled refund as a capture", () => {
    for (const object of [{ amount: "56.38" }, { type: "refund", amount: -56.38 }]) {
      expect(floatSettlement({ type: "transaction.created", data: { object: { _id: "refund1", authorization: "auth1", ...object } } })).toMatchObject({ event: "refund", amount: 56.38 });
    }
  });
  it("records ₦4.62 once for a completed purchase and nothing for a decline", async () => {
    const inserted: Record<string, any>[] = [];
    const sb = {
      rpc: async () => ({ data: { applied: true, partner_id: "p1", customer_id: "c1", quarter_fee: 4.62 }, error: null }),
      from: (table: string) => ({ insert: async (row: Record<string, any>) => { if (table === "rails_transactions") inserted.push(row); return { error: null }; } }),
    };
    const event = { type: "transaction.created", data: { object: { _id: "tx1", authorization: "auth1", amount: -7.38, fee: -5, vat: -0.38 } } };
    expect(await settleFloatCard(sb, "card1", event)).toEqual({ ok: true, quarterFee: "4.62" });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ kind: "card_purchase", amount: "7.38", fee: "4.62", partner_share: "0.00", platform_share: "4.62", status: "successful", idempotency_key: "card-purchase-tx1" });
    expect(inserted[0]?.details).toMatchObject({ provider_fee: "5.00", provider_vat: "0.38", quarter_fee: "4.62", total_card_fee: "10.00" });
    expect((await settleFloatCard(sb, "card1", { type: "authorization.declined", data: { object: { _id: "auth1", amount: 0 } } })).quarterFee).toBeNull();
    expect(inserted).toHaveLength(1);
  });
});

describe("float cards: price and label", () => {
  it("charges a float business its agreed ₦200 per card, all of it Quarter's", () => {
    const platform = { card_issuance: { flat: "500", partner_pct: 0 } };
    const schedule = effectiveSchedule(platform, { card_issuance: { flat: "200", partner_pct: 0 } });
    expect(computeFee("0", ruleFor("card_issuance", schedule))).toBe(computeFee("0", { flat: "200" }));
    expect(ruleFor("card_issuance", schedule).partner_pct).toBe(0);
  });
  it("labels a float card as such", () => {
    expect(publicCard({ id: "c", funding: "float" }).funding).toBe("float");
    expect(publicCard({ id: "c", funding: "account" }).funding).toBe("account");
    expect(publicCard({ id: "c" }).funding).toBe("prepaid");
  });
});

// Owner decision 24 Dec 2026: KeshPay pays ₦50 per card top-up (all Quarter's) on top of its ₦200 card price.
describe("KeshPay's negotiated card prices", () => {
  const saved = { card_issuance: { flat: 200, partner_pct: 0 }, card_topup: { flat: 50, partner_pct: 0 } } as unknown as FeeSchedule;
  const priced = effectiveSchedule(null, saved, {});
  it("charges ₦50 on a top-up whatever the amount", () => {
    expect(fromUnits(computeFee("800", ruleFor("card_topup", priced)), 2)).toBe("50.00");
    expect(fromUnits(computeFee("250000.50", ruleFor("card_topup", priced)), 2)).toBe("50.00");
  });
  it("keeps the card price at ₦200", () => {
    expect(fromUnits(computeFee("0", ruleFor("card_issuance", priced)), 2)).toBe("200.00");
  });
  it("leaves every other business's top-up free", () => {
    expect(fromUnits(computeFee("800", ruleFor("card_topup", effectiveSchedule(null, {}, {}))), 2)).toBe("0.00");
  });
});

describe("taking money off a float card (25 Dec 2026)", () => {
  const naira = (v: bigint) => fromUnits(v, 2);
  it("costs ₦50, taken out of the amount, unless a business has its own rule", () => {
    expect(naira(computeFee("1000", ruleFor("card_withdrawal", null)))).toBe("50.00");
    expect(withdrawalParts(toUnits("1000"), toUnits("50"))).toEqual({ taken: "1000.00", fee: "50.00", returned: "950.00" });
  });
  it("adds a business's own price on top of Quarter's ₦50", () => {
    const priced = effectiveSchedule(null, {}, cleanMarkups({ card_withdrawal: { flat: "30" } }));
    expect(naira(computeFee("1000", ruleFor("card_withdrawal", priced)))).toBe("80.00");
  });
  it("refuses an amount the fee would swallow", () => {
    expect(withdrawalParts(toUnits("50"), toUnits("50"))).toBeNull();
    expect(withdrawalParts(toUnits("50.01"), toUnits("50"))?.returned).toBe("0.01");
  });
  it("offers Verve only while AfriGo is paused", () => {
    expect(brandOffered("Verve")).toBe(true);
    expect(brandOffered(undefined)).toBe(true);
    expect(brandOffered("AfriGo")).toBe(false);
  });

  /** A pretend database: one float card with a balance, and the ledger rows of its business. */
  function world(balance: number, opts: { unloadFails?: boolean } = {}) {
    const rows: any[] = [], unloads = new Map<string, number>();
    const state = { balance, unloadFails: opts.unloadFails === true };
    const sb = {
      from(table: string) {
        const filters: [string, unknown][] = []; let patch: any = null;
        const q: any = {
          select: () => q, eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
          update: (v: any) => { patch = v; return q; },
          maybeSingle: async () => {
            if (table === "rails_customers") return { data: { id: "float-1" }, error: null };
            if (table === "rails_card_ledger") { const ref = filters.find(([k]) => k === "ref")?.[1]; return { data: typeof ref === "string" && unloads.has(ref) ? { id: "line" } : null, error: null }; }
            const row = rows.find((r) => filters.every(([k, v]) => r[k] === v));
            if (row && patch) Object.assign(row, patch);
            return { data: row ? { ...row } : null, error: null };
          },
        };
        return q;
      },
      rpc: async (name: string, a: any) => {
        if (name === "rails_card_balance") return { data: state.balance, error: null };
        if (name !== "rails_card_unload") return { data: null, error: { code: "x" } };
        if (state.unloadFails) return { data: null, error: { code: "57014" } };
        if (unloads.has(a.p_ref)) return { data: { taken: true, replayed: true }, error: null };
        if (state.balance < a.p_amount) return { data: { taken: false, reason: "insufficient_funds" }, error: null };
        unloads.set(a.p_ref, a.p_amount); state.balance -= a.p_amount;
        return { data: { taken: true, replayed: false }, error: null };
      },
    };
    const d: any = {
      db: async () => sb,
      json: (data: unknown, status = 200) => Response.json(data, { status }),
      err: (status: number, code: string, message?: string) => Response.json({ error: code, message }, { status }),
      body: async (req: Request, schema: any) => { const r = schema.safeParse(await req.json()); return r.success ? r.data : Response.json({ error: "invalid_body" }, { status: 400 }); },
      replay: async (_p: any, key: string) => rows.find((r) => r.idempotency_key === key) ?? null,
      record: async (_p: any, row: any) => { const saved = { ...row, id: `tx-${rows.length + 1}`, fee: fromUnits(row.fee, 2), partner_share: "0.00", platform_share: fromUnits(row.fee, 2) }; rows.push(saved); return { ...saved }; },
    };
    const ask = (amount: string, key = "withdraw-key-1") => withdrawFloatCard(new Request("https://x/", { method: "POST", body: JSON.stringify({ amount, idempotency_key: key }) }), { id: "p1", fee_schedule: {} as FeeSchedule }, { id: "card-1", customer_id: "holder-1", status: "active", funding: "float" }, d);
    return { rows, state, unloads, ask };
  }

  it("debits the card once and returns the amount less the fee to the float", async () => {
    const w = world(786.24);
    const r = await w.ask("786.24");
    expect(r.status).toBe(201);
    const out = await r.json();
    expect(out).toMatchObject({ withdrawn: "786.24", fee: "50.00", returned: "736.24", returned_to: "float" });
    expect(out.transaction.platform_share).toBeUndefined();
    expect(w.state.balance).toBeCloseTo(0, 2);
    expect(w.rows[0]).toMatchObject({ kind: "card_withdrawal", status: "successful", customer_id: "float-1", amount: "786.24", fee: "50.00" });
    // The same request again takes nothing more.
    const again = await w.ask("786.24");
    expect(again.status).toBe(200);
    expect((await again.json()).replayed).toBe(true);
    expect(w.unloads.size).toBe(1);
    expect(w.rows).toHaveLength(1);
  });
  it("keeps the float uncredited until real cash returns, without debiting the card twice", async () => {
    const w = world(1000);
    cashReturn.confirmed = false;
    try {
      expect((await w.ask("1000")).status).toBe(202);
      expect(w.rows[0].status).toBe("pending");
      expect(w.state.balance).toBe(0);
      cashReturn.confirmed = true;
      expect((await w.ask("1000")).status).toBe(200);
      expect(w.rows[0].status).toBe("successful");
      expect(w.unloads.size).toBe(1);
    } finally { cashReturn.confirmed = true; }
  });
  it("takes nothing when the card holds less than was asked", async () => {
    const w = world(100);
    const r = await w.ask("500");
    expect(r.status).toBe(402);
    expect(w.state.balance).toBe(100);
    expect(w.rows).toHaveLength(0);
  });
  it("keeps an unclear request open and finishes it on a repeat, never twice", async () => {
    const w = world(1000, { unloadFails: true });
    const first = await w.ask("400");
    expect(first.status).toBe(202);
    expect(w.rows[0]?.status).toBe("pending");
    w.state.unloadFails = false;
    const second = await w.ask("400");
    expect(second.status).toBe(200);
    expect(w.rows[0]).toMatchObject({ status: "successful", fee: "50.00" });
    expect(w.state.balance).toBe(600);
    await w.ask("400");
    expect(w.state.balance).toBe(600);
  });
  it("mends a request closed as refused when the card was in fact debited for it", async () => {
    const w = world(1000);
    w.rows.push({ id: "tx-9", kind: "card_withdrawal", idempotency_key: "withdraw-key-1", status: "failed", amount: "400.00", fee: "0.00", details: { card_id: "card-1", returned: "350.00" } });
    expect((await w.ask("400")).status).toBe(409);
    w.unloads.set("tx-9", 400);
    const r = await w.ask("400");
    expect(r.status).toBe(200);
    expect(w.rows[0]).toMatchObject({ status: "successful", fee: "50.00" });
  });
  it("refuses a key that belongs to another card's request", async () => {
    const w = world(1000);
    w.rows.push({ id: "tx-0", kind: "card_topup", idempotency_key: "withdraw-key-1", status: "successful", details: { card_id: "card-1" } });
    expect((await w.ask("400")).status).toBe(409);
    expect(w.state.balance).toBe(1000);
  });
});
