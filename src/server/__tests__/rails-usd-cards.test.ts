import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeFee, ruleFor, toUnits, fromUnits, usdToNgn, usdCustomerRate, isPlatformOnly, OPERATIONS, usdSpreadBps } from "../rails/economics";
import { ZERO_BALANCE, freezeAction, UsdCardInput, definiteRefusal, fromCents, fxBaseRate, mapleradCardPayload, mapleradEvent, secureCard, toCents, usdCardTransaction, verifySvix } from "../rails/usd-cards";

const card = { id: "rails-card-1", customer_id: "cust-1" };

describe("USD card fees (15 Dec 2026)", () => {
  it("charges $3 for a new card, kept entirely by the platform", () => {
    expect(fromUnits(computeFee("0", ruleFor("usd_card_issuance", null)), 2)).toBe("3.00");
    expect(ruleFor("usd_card_issuance", null).partner_pct).toBe(0);
  });
  it("charges 1.5% per load with a $0.50 minimum", () => {
    expect(fromUnits(computeFee("100.00", ruleFor("usd_card_topup", null)), 2)).toBe("1.50");
    expect(fromUnits(computeFee("10.00", ruleFor("usd_card_topup", null)), 2)).toBe("0.50");
    expect(ruleFor("usd_card_topup", null).partner_pct).toBe(0);
  });
  it("preserves zero-fee historical withdrawal accounting", () => {
    expect(computeFee("50.00", ruleFor("usd_card_withdrawal", null))).toBe(0n);
    expect(ruleFor("usd_card_withdrawal", null).partner_pct).toBe(0);
  });
  it("never shares USD card earnings with a partner, whatever the partner's own settings", () => {
    expect(OPERATIONS.filter((op) => isPlatformOnly(op))).toEqual(["card_purchase", "usd_card_issuance", "usd_card_topup", "usd_card_withdrawal", "usd_account_opening", "usd_deposit", "usd_conversion"]);
  });
  it("adds 3% to the provider rate on loads and takes 3% off on withdrawals", () => {
    expect([usdSpreadBps("buy"), usdSpreadBps("sell")]).toEqual([300, 300]);
    expect(usdCustomerRate("1500", "buy")).toBe("1545.0000");
    expect(usdCustomerRate("1500", "sell")).toBe("1455.0000");
    // $100 at a provider rate of ₦1,500: the customer pays ₦154,500 to load and gets ₦145,500 back.
    expect(fromUnits(usdToNgn(toUnits("100"), usdCustomerRate("1500", "buy")), 2)).toBe("154500.00");
    expect(fromUnits(usdToNgn(toUnits("100"), usdCustomerRate("1500", "sell"), "down"), 2)).toBe("145500.00");
  });
  it("reads naira per dollar from a provider quote in either direction", () => {
    expect(fxBaseRate({ source: { currency: "NGN", amount: 100000000 }, target: { currency: "USD", amount: 62500 }, rate: 0.000625 })).toBe("1600.0000");
    expect(fxBaseRate({ source: { currency: "USD", amount: 100000 }, target: { currency: "NGN", amount: 158000000 }, rate: 1580 })).toBe("1580.0000");
    expect(fxBaseRate({ source: { currency: "USD", amount: 100000 }, target: { currency: "NGN", amount: 158000000 } })).toBe("1580.0000");
    expect(fxBaseRate({ source: { currency: "USD", amount: 100 }, target: { currency: "KES", amount: 12900 }, rate: 129 })).toBeNull();
    expect(fxBaseRate({ source: { currency: "NGN" }, target: { currency: "USD" }, rate: 0 })).toBeNull();
    expect(fxBaseRate(undefined)).toBeNull();
  });
  it("converts dollars to naira at the set rate, up when collecting and down when paying back", () => {
    expect(fromUnits(usdToNgn(toUnits("25.00"), "1650"), 2)).toBe("41250.00");
    expect(fromUnits(usdToNgn(toUnits("0.01"), "1650.555"), 2)).toBe("16.51");
    expect(fromUnits(usdToNgn(toUnits("0.01"), "1650.555", "down"), 2)).toBe("16.50");
  });
});

describe("Maplerad mappers", () => {
  it("moves between dollars and cents exactly", () => {
    expect(toCents("25.5")).toBe(2550);
    expect(toCents("0.07")).toBe(7);
    expect(toCents("1234")).toBe(123400);
    expect(fromCents(2550)).toBe("25.50");
    expect(fromCents(-80)).toBe("0.80");
  });
  it("builds a company card request and refuses odd names", () => {
    const b = UsdCardInput.parse({ currency: "usd", idempotency_key: "agent-card-1", name: "Research Agent 7", amount: "25" });
    expect(mapleradCardPayload(b)).toEqual({ name: "RESEARCH AGENT 7", type: "VIRTUAL", brand: "VISA", amount: 2500, auto_approve: true, currency: "USD" });
    expect(UsdCardInput.safeParse({ currency: "USD", idempotency_key: "agent-card-1", name: "Agent #7", amount: "25" }).success).toBe(false);
    expect(UsdCardInput.safeParse({ currency: "USD", idempotency_key: "agent-card-1", name: "Agent", amount: "25.123" }).success).toBe(false);
  });
  it("treats only clear refusals as safe to refund", () => {
    expect(definiteRefusal({ status: 400, data: {} })).toBe(true);
    expect(definiteRefusal({ status: 403, data: {} })).toBe(true);
    expect(definiteRefusal({ status: 503, data: { message: "relay_not_configured" } })).toBe(true);
    expect(definiteRefusal({ status: 502, data: { message: "network error" } })).toBe(false);
    expect(definiteRefusal({ status: 500, data: {} })).toBe(false);
    expect(definiteRefusal({ status: 408, data: {} })).toBe(false);
    expect(definiteRefusal({ status: 429, data: {} })).toBe(false);
  });
  it("shows purchases without provider internals", () => {
    const out = usdCardTransaction({ event: "issuing.transaction", amount: 80, fee: 0, card_id: "m-1", card_acceptor_mcc: "5818", card_acceptor_mid: "3057DL", merchant: { city: "Lagos ", country: "NG", name: "GOOGLE" }, mode: "DEBIT", reference: "ref-1", status: "SUCCESS", type: "AUTHORIZATION", created_at: "2026-12-15" }, card);
    expect(out).toEqual({ id: "ref-1", card_id: "rails-card-1", customer_id: "cust-1", type: "authorization", direction: "debit", amount: "0.80", currency: "usd", purchase_amount: "0.80", fee: "0.00", vat: "0.00", merchant: { name: "GOOGLE", category: "5818", city: "Lagos", country: "NG" }, channel: null, reference: "ref-1", explanation: "$0.80 · Card fee $0.00 · Total $0.80.", created_at: "2026-12-15" });
    expect(JSON.stringify(out)).not.toContain("3057DL");
  });
  it("returns full card details only through the secure projection", () => {
    expect(secureCard({ name: "AGENT", card_number: "4651896757142455", cvv: "123", expiry: "08/27", balance: 5, address: { street: "1 Main", city: "SF", state: "CA", postal_code: "94105", country: "US" } }, "rails-card-1"))
      .toEqual({ card_id: "rails-card-1", name: "AGENT", number: "4651896757142455", cvv: "123", expiry: "08/27", billing_address: { street: "1 Main", city: "SF", state: "CA", postal_code: "94105", country: "US" } });
  });
  it("maps Maplerad alerts to partner events", () => {
    const created = mapleradEvent({ event: "issuing.created.successful", reference: "ref-9", card: { id: "m-1", name: "A", masked_pan: "536898******1914", issuer: "VISA", status: "ACTIVE" } });
    expect(created).toMatchObject({ kind: "created", reference: "ref-9", card: { provider_card_id: "m-1", masked_pan: "536898******1914", brand: "VISA", status: "active" } });
    expect(mapleradEvent({ eventId: "e", eventType: "issuing.created.failed", payload: { event: "issuing.created.failed", reference: "ref-9", reason: "Selfie does not match passport photo" } })).toEqual({ kind: "failed", reference: "ref-9" });
    const declined = mapleradEvent({ event: "issuing.transaction", type: "DECLINE", status: "FAILED", card_id: "m-1", amount: 500, description: "No sufficient funds", reference: "r" });
    expect(declined?.kind === "activity" && declined.build(card)).toMatchObject({ type: "card.transaction.declined", data: { amount: "5.00", reason: "Insufficient card balance.", explanation: "A payment of $5.00 was not approved. Insufficient card balance." } });
    const ok = mapleradEvent({ event: "issuing.transaction", type: "AUTHORIZATION", status: "SUCCESS", card_id: "m-1", amount: 500, mode: "DEBIT", reference: "r" });
    expect(ok?.kind === "activity" && ok.build(card).type).toBe("card.transaction.successful");
    expect(mapleradEvent({ event: "issuing.transaction", type: "FUNDING", status: "SUCCESS", card_id: "m-1", amount: 500 })).toBeNull();
    const ended = mapleradEvent({ event: "issuing.terminated", card_id: "m-1", amount: 120, reason: "Insufficient Funds" });
    expect(ended).toMatchObject({ kind: "activity", cardId: "m-1", status: "terminated" });
    const code = mapleradEvent({ event: "issuing.activation", card_id: "m-1", activation_code: "866026" });
    expect(code?.kind === "activity" && code.build(card).data["code"]).toBe("866026");
    expect(code?.kind === "activity" && JSON.stringify(code.stored(card))).not.toContain("866026");
  });
});

async function svixSign(secret: string, id: string, ts: string, body: string) {
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(atob(secret.slice(6)), (c) => c.charCodeAt(0)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}.${ts}.${body}`)));
  return `v1,${btoa(String.fromCharCode(...sig))}`;
}
const SECRET = `whsec_${btoa("maplerad-test-signing-secret")}`;

describe("Maplerad webhook signature", () => {
  it("accepts a correct signature and refuses a changed body, old timestamp or wrong secret", async () => {
    const now = 1_800_000_000_000, ts = String(now / 1000), body = '{"event":"issuing.charge"}';
    const signature = await svixSign(SECRET, "msg_1", ts, body);
    expect(await verifySvix(SECRET, { id: "msg_1", timestamp: ts, signature: `v1,AAAA ${signature}` }, body, now)).toBe(true);
    expect(await verifySvix(SECRET, { id: "msg_1", timestamp: ts, signature }, body + " ", now)).toBe(false);
    expect(await verifySvix(SECRET, { id: "msg_1", timestamp: ts, signature }, body, now + 10 * 60_000)).toBe(false);
    expect(await verifySvix(`whsec_${btoa("another-secret")}`, { id: "msg_1", timestamp: ts, signature }, body, now)).toBe(false);
    expect(await verifySvix("", { id: "msg_1", timestamp: ts, signature }, body, now)).toBe(false);
    expect(await verifySvix(SECRET, { id: null, timestamp: ts, signature }, body, now)).toBe(false);
  });
});

// ───── money flow ─────
const state = vi.hoisted(() => ({ tables: {} as Record<string, Record<string, any>[]>, maplerad: vi.fn(), fx: vi.fn(), transfers: [] as { from: string; to: string; amount: string; ref: string }[], transferResult: "confirmed" as "confirmed" | "failed" | "uncertain", forwarded: [] as any[], balanceDown: false, txUpdateDown: false }));
vi.mock("../rails/providers.server", () => ({ maplerad: (...a: unknown[]) => (a[1] === "/fx/quote" ? state.fx(...a) : state.maplerad(...a)), mapleradConfigured: () => true }));

function fakeDb() {
  return {
    // Mirrors the database's rails_pooled_balance: verified collections minus every charge that has not failed.
    async rpc(_name: string, args: { p_customer: string }) {
      if (state.balanceDown) return { data: null, error: { message: "down" } };
      const total = (state.tables["rails_transactions"] ?? []).filter((r) => r["customer_id"] === args.p_customer).reduce((sum, r) =>
        r["kind"] === "virtual_account" ? (r["details"]?.source === "verified_collection" && r["status"] === "successful" ? sum + Number(r["amount"]) - (_name === "rails_wallet_balance" ? Number(r["fee"]) : 0) : sum)
          : r["status"] !== "failed" ? sum - Number(r["amount"]) - Number(r["fee"]) : sum, 0);
      return { data: total.toFixed(2), error: null };
    },
    from(table: string) {
      const rows = (state.tables[table] ??= []);
      const filters: [string, unknown][] = [];
      let op: "select" | "insert" | "update" = "select";
      let values: Record<string, any> = {};
      const run = () => {
        if (op === "insert") {
          if (table === "rails_cards" && rows.some((r) => r["partner_id"] === values["partner_id"] && r["idempotency_key"] === values["idempotency_key"])) return { data: null, error: { code: "23505" } };
          const row = { id: `${table}-${rows.length + 1}`, ...values }; rows.push(row); return { data: row, error: null };
        }
        if (op === "update" && table === "rails_transactions" && state.txUpdateDown && values["status"] === "failed") return { data: null, error: { message: "down" } };
        const hit = rows.find((r) => filters.every(([k, v]) => (k === "payload->>reference" ? r["payload"]?.reference : r[k]) === v));
        if (op === "update" && hit) Object.assign(hit, values);
        return { data: hit ?? null, error: null };
      };
      const q: any = {
        select: () => q, insert: (v: Record<string, any>) => { op = "insert"; values = v; return q; }, update: (v: Record<string, any>) => { op = "update"; values = v; return q; },
        eq: (k: string, v: unknown) => { filters.push([k, v]); return q; }, maybeSingle: async () => run(), single: async () => run(),
        then: (yes: (v: unknown) => unknown, no?: (r: unknown) => unknown) => Promise.resolve(run()).then(yes, no),
      };
      return q;
    },
  };
}

import { handleMapleradWebhook, issueUsdCard, resetUsdFxCache, usdCardRoute, usdFx, usdQuote, type UsdCardDeps } from "../rails/usd-cards.server";

const partner = { id: "p1", fee_schedule: {} };
const customer = { id: "cust-1", safehaven_account_id: "acct-id", safehaven_account_number: "5010000001" };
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
  resolveBank: async () => null, sendBank: async () => "failed", banks: async () => null,
  forward: async (_id, event) => { state.forwarded.push(event); return true; },
  claimEvent: async (provider, event_id, event_type, payload) => {
    const rows = (state.tables["rails_webhook_events"] ??= []);
    const existing = rows.find((r) => r["provider"] === provider && r["event_id"] === event_id);
    if (existing) return existing["processed_at"] ? Response.json({ ok: true, duplicate: true }) : null;
    rows.push({ provider, event_id, event_type, payload }); return null;
  },
};
const req = (body: unknown, method = "POST") => new Request("https://api.example/x", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const issue = (key = "agent-card-0001") => issueUsdCard(req({ currency: "USD", idempotency_key: key, name: "Agent One", amount: "20.00" }), partner, customer, deps);

beforeEach(() => {
  state.tables = { system_settings: [{ key: "rails_usd_ngn_rate", value: { rate: "1500" } }], rails_customers: [customer] };
  state.transfers = []; state.transferResult = "confirmed"; state.forwarded = []; state.balanceDown = false; state.txUpdateDown = false;
  state.maplerad = vi.fn(async () => ({ ok: true, status: 200, data: { status: true, data: { Reference: "ml-ref-1" } } }));
  // Provider rates: ₦1,600 per dollar to buy dollars, ₦1,580 when selling them back. The owner's fallback is ₦1,500.
  state.fx = vi.fn(async (_m: string, _p: string, b: { source_currency: string }) => ({ ok: true, status: 200, data: { status: true, data: b.source_currency === "NGN"
    ? { reference: "q1", source: { currency: "NGN", amount: 100000000 }, target: { currency: "USD", amount: 62500 }, rate: 0.000625 }
    : { reference: "q2", source: { currency: "USD", amount: 100000 }, target: { currency: "NGN", amount: 158000000 }, rate: 1580 } } }));
  resetUsdFxCache();
  process.env["SAFEHAVEN_REVENUE_ACCOUNT"] = "0110000009";
  process.env["MAPLERAD_WEBHOOK_SECRET"] = SECRET;
  delete process.env["USD_CARD_SETTLEMENT_ACCOUNT"];
});

describe("issuing a USD card", () => {
  it("charges the customer in naira for the load plus $3 and 1.5%, once", async () => {
    const res = await issue();
    expect(res.status).toBe(202);
    // $20 load + $3 card + $0.50 load fee (1.5% is below the minimum) = $23.50 × ₦1,648 (provider ₦1,600 + 3%)
    expect(state.transfers).toEqual([{ from: "5010000001", to: "0110000009", amount: "38728.00", ref: "agent-card-0001-load" }]);
    expect(await res.json()).toMatchObject({ card: { status: "pending", currency: "USD", name: "AGENT ONE" }, rate: "1648.0000", ngn: { amount: "32960.00", fee: "5768.00", total: "38728.00" } });
    // The ledger keeps the dollars' cost (20 × 1,600) apart from what the platform earned: ₦5,768 fees + ₦960 exchange margin.
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ amount: "32000.00", fee: "6728.00", details: { fx: { source: "live", spread_bps: 300, margin: "960.00" } } });
    expect(state.maplerad).toHaveBeenCalledWith("POST", "/issuing/business", expect.objectContaining({ amount: 2000, currency: "USD" }));
    expect((await (await issue()).json()).replayed).toBe(true);
    expect(state.transfers).toHaveLength(1);
    expect(state.maplerad).toHaveBeenCalledTimes(1);
  });
  it("falls back to the owner's rate, with the same 3%, when the provider gives no rate", async () => {
    state.fx = vi.fn(async () => ({ ok: false, status: 502, data: {} }));
    await issue();
    // $23.50 × ₦1,545 (fallback ₦1,500 + 3%)
    expect(state.transfers[0]?.amount).toBe("36307.50");
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ details: { fx: { source: "fallback" } } });
  });
  it("asks the provider for a rate at most once in five minutes", async () => {
    const db = await deps.db();
    await usdFx(db, "buy"); await usdFx(db, "buy"); await usdFx(db, "sell");
    expect(state.fx).toHaveBeenCalledTimes(2);
  });
  it("quotes loads without offering withdrawals or requesting reverse FX", async () => {
    const res = await usdQuote(new Request("https://api.example/cards/usd/quote?amount=100.00"), partner, deps);
    expect(await res.json()).toEqual({ rate: "1648.0000", usd: { amount: "100.00", fee: "1.50" }, ngn: { amount: "164800.00", fee: "2472.00", total: "167272.00" }, withdrawals_supported: false, withdrawal_rate: null });
    expect(state.fx).toHaveBeenCalledTimes(1);
    expect(state.fx).toHaveBeenCalledWith("POST", "/fx/quote", expect.objectContaining({ source_currency: "NGN" }));
  });
  it("refuses before charging when no rate is set", async () => {
    state.fx = vi.fn(async () => ({ ok: false, status: 502, data: {} }));
    state.tables["system_settings"] = [];
    expect((await issue()).status).toBe(503);
    expect(state.transfers).toHaveLength(0);
    expect(state.maplerad).not.toHaveBeenCalled();
  });
  it("never asks for a card when the naira could not be taken", async () => {
    state.transferResult = "failed";
    expect((await issue()).status).toBe(502);
    expect(state.maplerad).not.toHaveBeenCalled();
    expect(state.tables["rails_cards"]?.[0]?.["status"]).toBe("failed");
  });
  it("waits, without asking for a card, when the bank has not confirmed the payment", async () => {
    state.transferResult = "uncertain";
    expect((await issue()).status).toBe(202);
    expect(state.maplerad).not.toHaveBeenCalled();
    expect(state.tables["rails_cards"]?.[0]?.["status"]).toBe("pending");
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "pending", details: { debit: "unconfirmed", reconcile: true } });
  });
  it("keeps the refund on record as owed when the bank does not confirm it", async () => {
    state.maplerad = vi.fn(async () => { state.transferResult = "uncertain"; return { ok: false, status: 400, data: {} }; });
    expect((await (await issue()).json()).refund).toBe("owed");
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "failed", details: { refund: "owed", refund_amount: "38728.00" } });
  });
  it("uses a provider answer that arrived before the card request finished", async () => {
    await hook({ event: "issuing.created.successful", reference: "ml-ref-1", card: { id: "ml-card-1", masked_pan: "536898******1914", issuer: "VISA", status: "ACTIVE" } }, "msg_early");
    expect(state.forwarded).toHaveLength(0);
    expect((await (await issue()).json()).card.status).toBe("active");
    expect(state.forwarded).toHaveLength(1);
    expect(state.tables["rails_transactions"]?.[0]?.["status"]).toBe("successful");
    expect(state.tables["rails_webhook_events"]?.[0]?.["processed_at"]).toBeTruthy();
  });
  it("keeps an early answer open for re-sending when the partner did not accept the alert", async () => {
    await hook({ event: "issuing.created.successful", reference: "ml-ref-1", card: { id: "ml-card-1", masked_pan: "536898******1914", issuer: "VISA", status: "ACTIVE" } }, "msg_early");
    const down = { ...deps, forward: async () => false };
    await issueUsdCard(req({ currency: "USD", idempotency_key: "agent-card-0002", name: "Agent Two", amount: "20.00" }), partner, customer, down);
    expect(state.tables["rails_cards"]?.[0]?.["status"]).toBe("active");
    expect(state.tables["rails_webhook_events"]?.[0]?.["processed_at"]).toBeFalsy();
  });
  it("gives the naira back when the provider clearly refuses", async () => {
    state.maplerad = vi.fn(async () => ({ ok: false, status: 400, data: { message: "bad" } }));
    const res = await issue();
    expect(res.status).toBe(422);
    expect((await res.json()).refund).toBe("refunded");
    expect(state.transfers[1]).toEqual({ from: "0110000009", to: "5010000001", amount: "38728.00", ref: "agent-card-0001-refund" });
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "failed", fee: 0 });
  });
  it("neither refunds nor repeats when the provider gives no clear answer", async () => {
    state.maplerad = vi.fn(async () => ({ ok: false, status: 502, data: { message: "network error" } }));
    expect((await issue()).status).toBe(202);
    expect(state.transfers).toHaveLength(1);
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ status: "pending", details: { reconcile: true } });
  });
});

async function hook(body: unknown, id = "msg_1") {
  const raw = JSON.stringify(body), ts = String(Math.floor(Date.now() / 1000));
  return handleMapleradWebhook(new Request("https://api.example/hook", { method: "POST", headers: { "svix-id": id, "svix-timestamp": ts, "svix-signature": await svixSign(SECRET, id, ts, raw) }, body: raw }), raw, deps);
}

describe("Maplerad alerts", () => {
  it("refuses an unsigned alert", async () => {
    const res = await handleMapleradWebhook(new Request("https://api.example/hook", { method: "POST", body: "{}" }), "{}", deps);
    expect(res.status).toBe(401);
  });
  it("activates the card and tells the partner once", async () => {
    await issue();
    const created = { event: "issuing.created.successful", reference: "ml-ref-1", card: { id: "ml-card-1", masked_pan: "536898******1914", issuer: "VISA", status: "ACTIVE" } };
    expect(await (await hook(created)).json()).toEqual({ ok: true, delivered: true });
    expect(await (await hook(created)).json()).toEqual({ ok: true, duplicate: true });
    expect(state.tables["rails_cards"]?.[0]).toMatchObject({ status: "active", provider_card_id: "ml-card-1", masked_pan: "536898******1914" });
    expect(state.tables["rails_transactions"]?.[0]?.["status"]).toBe("successful");
    expect(state.forwarded).toHaveLength(1);
    expect(state.forwarded[0]).toMatchObject({ type: "card.created", data: { id: "rails_cards-1", status: "active" } });
    expect(JSON.stringify(state.forwarded[0])).not.toContain("ml-card-1");
  });
  it("refunds the naira once when the card could not be created", async () => {
    await issue();
    const failed = { eventId: "e1", eventType: "issuing.created.failed", payload: { event: "issuing.created.failed", reference: "ml-ref-1", reason: "internal detail" } };
    await hook(failed, "msg_a");
    await hook(failed, "msg_b"); // a second, differently numbered copy must not refund again
    expect(state.transfers.filter((t) => t.ref.endsWith("-refund"))).toEqual([{ from: "0110000009", to: "5010000001", amount: "38728.00", ref: "agent-card-0001-refund" }]);
    expect(state.forwarded[0]).toMatchObject({ type: "card.failed", data: { status: "failed", refund: "refunded" } });
    expect(JSON.stringify(state.forwarded)).not.toContain("internal detail");
  });
  it("drops a failure alert that contradicts a card already active", async () => {
    await issue();
    await hook({ event: "issuing.created.successful", reference: "ml-ref-1", card: { id: "ml-card-1", masked_pan: "536898******1914", issuer: "VISA", status: "ACTIVE" } }, "msg_ok");
    expect(await (await hook({ event: "issuing.created.failed", reference: "ml-ref-1" }, "msg_bad")).json()).toEqual({ ok: true, ignored: true });
    expect(state.forwarded.map((e) => e.type)).toEqual(["card.created"]);
    expect(state.transfers.filter((t) => t.ref.endsWith("-refund"))).toHaveLength(0);
    expect(state.tables["rails_cards"]?.[0]?.["status"]).toBe("active");
  });
  it("ignores cards this service did not issue", async () => {
    expect(await (await hook({ event: "issuing.transaction", type: "AUTHORIZATION", status: "SUCCESS", card_id: "someone-else", amount: 100 })).json()).toEqual({ ok: true, ignored: true });
    expect(state.forwarded).toHaveLength(0);
  });
});

describe("spend-only USD cards", () => {
  const active = { id: "c1", partner_id: "p1", customer_id: "cust-1", provider: "maplerad", provider_card_id: "ml-card-1", status: "active", currency: "USD" };
  const call = (path: string[], body?: unknown, method = "POST") => usdCardRoute(body === undefined ? new Request("https://api.example/x", { method }) : req(body, method), method, ["cards", "c1", ...path], partner, active, deps);

  it("charges load + 1.5% in naira and loads the card in cents", async () => {
    state.maplerad = vi.fn(async () => ({ ok: true, status: 200, data: { status: true, data: { id: "fund-1" } } }));
    const res = await call(["topup"], { amount: "100.00", idempotency_key: "load-000001" });
    expect(res.status).toBe(201);
    expect(state.transfers).toEqual([{ from: "5010000001", to: "0110000009", amount: "167272.00", ref: "load-000001-load" }]);
    expect(state.tables["rails_transactions"]?.[0]).toMatchObject({ amount: "160000.00", fee: "7272.00" });
    expect(state.maplerad).toHaveBeenCalledWith("POST", "/issuing/ml-card-1/fund", { amount: 10000 });
    expect((await (await call(["topup"], { amount: "100.00", idempotency_key: "load-000001" })).json()).replayed).toBe(true);
    expect(state.transfers).toHaveLength(1);
  });
  it("refunds a load the provider clearly refused, and leaves an unclear one pending", async () => {
    state.maplerad = vi.fn(async () => ({ ok: false, status: 422, data: {} }));
    expect((await call(["topup"], { amount: "10.00", idempotency_key: "load-000002" })).status).toBe(422);
    expect(state.transfers.map((t) => t.ref)).toEqual(["load-000002-load", "load-000002-refund"]);
    state.maplerad = vi.fn(async () => ({ ok: false, status: 500, data: {} }));
    expect((await call(["topup"], { amount: "10.00", idempotency_key: "load-000003" })).status).toBe(202);
    expect(state.transfers.map((t) => t.ref)).toEqual(["load-000002-load", "load-000002-refund", "load-000003-load"]);
  });
  it("refuses every withdrawal without touching balances, providers or the ledger", async () => {
    const db = vi.fn(deps.db);
    const guarded = { ...deps, db };
    for (const body of [{ amount: "5.00", idempotency_key: "sweep-00001" }, {}, { amount: "all" }]) {
      const res = await usdCardRoute(req(body), "POST", ["cards", "c1", "withdraw"], partner, active, guarded);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "withdrawals_not_supported" });
    }
    expect(db).not.toHaveBeenCalled();
    expect(state.maplerad).not.toHaveBeenCalled();
    expect(state.fx).not.toHaveBeenCalled();
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]).toBeUndefined();
  });
  it("will not close a card that still holds money", async () => {
    state.maplerad = vi.fn(async () => ({ ok: true, status: 200, data: { status: true, data: { balance: 250, status: "ACTIVE" } } }));
    const res = await call([], { status: "terminated" }, "PATCH");
    expect(res.status).toBe(409);
    expect((await res.json()).message).toContain("freeze it for later use");
    expect(state.maplerad).toHaveBeenCalledTimes(1);
  });
  it("logs every read of the full card details and refuses inactive cards", async () => {
    state.maplerad = vi.fn(async () => ({ ok: true, status: 200, data: { data: { card_number: "4651896757142455", cvv: "123", expiry: "08/27" } } }));
    expect((await (await call(["secure"], undefined, "GET")).json()).number).toBe("4651896757142455");
    expect(state.tables["rails_card_access_log"]).toEqual([expect.objectContaining({ card_id: "c1", partner_id: "p1" })]);
    expect(JSON.stringify(state.tables)).not.toContain("4651896757142455");
    const frozen = await usdCardRoute(new Request("https://api.example/x"), "GET", ["cards", "c1", "secure"], partner, { ...active, status: "inactive" }, deps);
    expect(frozen.status).toBe(409);
  });
});

describe("a company customer funded from the platform's own account (pooled)", () => {
  const company = { id: "cust-pool", pooled: true, safehaven_account_id: null, safehaven_account_number: null };
  const collected = (amount: string) => (state.tables["rails_transactions"] ??= []).push({ id: `col-${amount}`, customer_id: company.id, kind: "virtual_account", status: "successful", amount, fee: "0.00", details: { source: "verified_collection" } });
  const issuePooled = (key: string, deps2 = deps) => issueUsdCard(req({ currency: "USD", idempotency_key: key, name: "Agent One", amount: "20.00" }), partner, company, deps2);
  // The bank balance must never be consulted for a pooled customer: it is the platform's whole account.
  const strict: UsdCardDeps = { ...deps, hasFunds: async () => { throw new Error("bank balance read for a pooled customer"); } };
  beforeEach(() => { state.tables["rails_customers"] = [company]; });

  it("pays for a card from collected money without moving anything at the bank", async () => {
    collected("40000.00");
    const res = await issuePooled("pool-card-0001", strict);
    expect(res.status).toBe(202);
    expect(state.transfers).toHaveLength(0);
    expect(state.maplerad).toHaveBeenCalledTimes(1);
    // ₦40,000 collected − ₦38,728 for the card = ₦1,272 left, so a second card is refused before anything is requested.
    const second = await issuePooled("pool-card-0002", strict);
    expect(second.status).toBe(402);
    expect((await second.json()).error).toBe("insufficient_funds");
    expect(state.maplerad).toHaveBeenCalledTimes(1);
  });
  it("cannot spend the platform's own money: nothing collected means nothing to spend", async () => {
    expect((await issuePooled("pool-card-0003", strict)).status).toBe(402);
    expect(state.maplerad).not.toHaveBeenCalled();
    expect(state.tables["rails_cards"] ?? []).toHaveLength(0);
  });
  it("ignores money that reached the account without a verified collection", async () => {
    (state.tables["rails_transactions"] ??= []).push({ id: "dep", customer_id: company.id, kind: "bank_deposit", status: "successful", amount: "0.00", fee: "0.00", details: { source: "webhook" } }, { id: "va", customer_id: company.id, kind: "virtual_account", status: "successful", amount: "90000.00", fee: "0.00", details: {} });
    expect((await issuePooled("pool-card-0004", strict)).status).toBe(402);
  });
  it("stops a load that another request overtook after the first check", async () => {
    collected("40000.00");
    // Another load lands between the first balance check and this request's hold.
    const racing: UsdCardDeps = { ...strict, record: async (p, row) => { const tx = await deps.record(p, row); state.tables["rails_transactions"]?.push({ id: "other", customer_id: company.id, kind: "usd_card_topup", status: "pending", amount: "30000.00", fee: "0.00", details: {} }); return tx; } };
    const res = await issuePooled("pool-card-0005", racing);
    expect(res.status).toBe(402);
    expect(state.maplerad).not.toHaveBeenCalled();
    expect(state.tables["rails_transactions"]?.find((r) => r["idempotency_key"] === "card-pool-card-0005")).toMatchObject({ status: "failed" });
    expect(state.tables["rails_cards"]?.[0]?.["status"]).toBe("failed");
  });
  it("refuses when the balance cannot be read", async () => {
    collected("40000.00");
    state.balanceDown = true;
    expect((await issuePooled("pool-card-0006", strict)).status).toBe(402);
    expect(state.maplerad).not.toHaveBeenCalled();
  });
  it("returns the money to the balance, with no bank transfer, when the provider refuses", async () => {
    collected("40000.00");
    state.maplerad = vi.fn(async () => ({ ok: false, status: 400, data: { message: "bad" } }));
    expect((await (await issuePooled("pool-card-0007", strict)).json()).refund).toBe("refunded");
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]?.find((r) => r["idempotency_key"] === "card-pool-card-0007")).toMatchObject({ status: "failed", details: { refund: "refunded", refund_to: "balance" } });
    // The full ₦40,000 is spendable again.
    state.maplerad = vi.fn(async () => ({ ok: true, status: 200, data: { status: true, data: { Reference: "ml-ref-9" } } }));
    expect((await issuePooled("pool-card-0008", strict)).status).toBe(202);
  });
  it("says the money is still owed, not returned, when the release could not be saved", async () => {
    collected("40000.00");
    state.maplerad = vi.fn(async () => ({ ok: false, status: 400, data: { message: "bad" } }));
    state.txUpdateDown = true;
    expect((await (await issuePooled("pool-card-0009", strict)).json()).refund).toBe("owed");
    expect(state.tables["rails_transactions"]?.find((r) => r["idempotency_key"] === "card-pool-card-0009")?.["status"]).toBe("pending");
  });
  it("loads an existing card from collected money only", async () => {
    const card = { id: "c1", partner_id: "p1", customer_id: company.id, provider: "maplerad", provider_card_id: "ml-card-1", status: "active", idempotency_key: "k" };
    const topup = (key: string) => usdCardRoute(req({ amount: "10.00", idempotency_key: key }), "POST", ["cards", "c1", "topup"], partner, card, strict);
    expect((await topup("pool-topup-0001")).status).toBe(402);
    collected("20000.00");
    state.maplerad = vi.fn(async () => ({ ok: true, status: 200, data: { status: true, data: { id: "fund-1" } } }));
    expect((await topup("pool-topup-0002")).status).toBe(201);
    expect(state.transfers).toHaveLength(0);
    expect(state.maplerad).toHaveBeenCalledWith("POST", "/issuing/ml-card-1/fund", { amount: 1000 });
  });
});
describe("an unverified customer's spend-only dollar card", () => {
  const wallet = { id: "wallet-customer", pooled: false, safehaven_account_id: null, safehaven_account_number: null };
  const strict: UsdCardDeps = { ...deps, hasFunds: async () => { throw new Error("must never read Hashit's bank balance"); } };
  const seed = () => { state.tables["rails_customers"] = [wallet]; state.tables["rails_transactions"] = [{ id: "wallet-load", customer_id: wallet.id, kind: "virtual_account", status: "successful", amount: "50000.00", fee: "100.00", details: { funding: "wallet", source: "verified_collection" } }]; };
  it("issues from the customer's collected wallet money with no bank transfer", async () => {
    seed();
    const res = await issueUsdCard(req({ currency: "USD", idempotency_key: "wallet-card-0001", name: "Ada Card", amount: "20.00" }), partner, wallet, strict);
    expect(res.status).toBe(202);
    expect(state.maplerad).toHaveBeenCalledTimes(1);
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]?.[1]).toMatchObject({ details: { funding: "wallet" } });
  });
  it("returns a definite card refusal to the wallet, never paying cash back", async () => {
    seed();
    state.maplerad.mockResolvedValue({ ok: false, status: 400, data: {} });
    const res = await issueUsdCard(req({ currency: "USD", idempotency_key: "wallet-card-0002", name: "Ada Card", amount: "20.00" }), partner, wallet, strict);
    expect((await res.json()).refund).toBe("refunded");
    expect(state.transfers).toHaveLength(0);
    expect(state.tables["rails_transactions"]?.[1]).toMatchObject({ status: "failed", details: { refund_to: "balance" } });
  });
  it("retries an unsaved wallet refund instead of acknowledging it as processed", async () => {
    seed();
    await issueUsdCard(req({ currency: "USD", idempotency_key: "wallet-card-0003", name: "Ada Card", amount: "20.00" }), partner, wallet, strict);
    state.txUpdateDown = true;
    const failure = { event: "issuing.created.failed", reference: "ml-ref-1" };
    expect((await hook(failure, "refund-retry")).status).toBe(503);
    expect(state.tables["rails_transactions"]?.[1]?.["status"]).toBe("pending");
    expect(state.tables["rails_webhook_events"]?.[0]?.["processed_at"]).toBeUndefined();
    state.txUpdateDown = false;
    expect((await hook(failure, "refund-retry")).status).toBe(200);
    expect(state.tables["rails_transactions"]?.[1]).toMatchObject({ status: "failed", details: { refund_to: "balance" } });
    expect(state.transfers).toHaveLength(0);
  });
});

describe("empty USD cards are frozen until they are loaded", () => {
  const base = { id: "c1", partner_id: "p1", customer_id: "cust-1", provider: "maplerad", provider_card_id: "ml-card-1", currency: "USD" };
  const active = { ...base, status: "active", frozen_reason: null };
  const empty = { ...base, status: "inactive", frozen_reason: ZERO_BALANCE };
  const paused = { ...base, status: "inactive", frozen_reason: null };
  const ok = (data: unknown = {}) => ({ ok: true, status: 200, data: { status: true, data } });
  const calls = () => state.maplerad.mock.calls.map((c) => `${c[0]} ${c[1]}`);
  const route = (card: Record<string, unknown>, path: string[], body?: unknown, method = "POST") => {
    state.tables["rails_cards"] = [{ ...card }];
    return usdCardRoute(body === undefined ? new Request("https://api.example/x", { method }) : req(body, method), method, ["cards", "c1", ...path], partner, state.tables["rails_cards"][0], deps);
  };

  it("freezes an active card with nothing on it, releases one Rails froze once it holds money, and leaves a partner's freeze alone", () => {
    expect(freezeAction(active, 0)).toBe("freeze");
    expect(freezeAction(active, 1)).toBeNull();
    expect(freezeAction(empty, 500)).toBe("unfreeze");
    expect(freezeAction(empty, 0)).toBeNull();
    expect(freezeAction(paused, 500)).toBeNull();
    // An answer without a balance is never read as empty.
    expect(freezeAction(active, null)).toBeNull();
  });
  it("freezes the card when a purchase leaves it empty and tells the partner why", async () => {
    state.tables["rails_cards"] = [{ ...active }];
    state.maplerad = vi.fn(async (m: string) => (m === "GET" ? ok({ balance: 0, status: "ACTIVE" }) : ok()));
    await hook({ event: "issuing.transaction", type: "AUTHORIZATION", status: "SUCCESS", card_id: "ml-card-1", amount: 2000, mode: "DEBIT", reference: "r1" });
    expect(calls()).toEqual(["GET /issuing/ml-card-1", "PATCH /issuing/ml-card-1/freeze"]);
    expect(state.tables["rails_cards"]?.[0]).toMatchObject({ status: "inactive", frozen_reason: "zero_balance" });
    expect(state.forwarded.map((e) => e.type)).toEqual(["card.transaction.successful", "card.updated"]);
    expect(state.forwarded[1].data).toMatchObject({ card_id: "c1", status: "inactive", reason: "zero_balance" });
  });
  it("leaves a card with money on it alone", async () => {
    state.tables["rails_cards"] = [{ ...active }];
    state.maplerad = vi.fn(async () => ok({ balance: 1, status: "ACTIVE" }));
    await hook({ event: "issuing.transaction", type: "AUTHORIZATION", status: "SUCCESS", card_id: "ml-card-1", amount: 2000, mode: "DEBIT", reference: "r1" });
    expect(calls()).toEqual(["GET /issuing/ml-card-1"]);
    expect(state.tables["rails_cards"]?.[0]?.["status"]).toBe("active");
  });
  it("releases the card before loading it, because a frozen card cannot be loaded", async () => {
    state.maplerad = vi.fn(async () => ok({ id: "fund-1" }));
    const res = await route(empty, ["topup"], { amount: "10.00", idempotency_key: "wake-000001" });
    expect(res.status).toBe(201);
    // The card is read once more afterwards, only to report what it now holds.
    expect(calls()).toEqual(["PATCH /issuing/ml-card-1/unfreeze", "POST /issuing/ml-card-1/fund", "GET /issuing/ml-card-1"]);
    expect((await res.json()).card).toMatchObject({ status: "active", frozen_reason: null });
    expect(state.tables["rails_cards"]?.[0]).toMatchObject({ status: "active", frozen_reason: null });
  });
  it("will not load a card the partner froze", async () => {
    const res = await route(paused, ["topup"], { amount: "10.00", idempotency_key: "wake-000002" });
    expect(res.status).toBe(409);
    expect(state.transfers).toHaveLength(0);
    expect(state.maplerad).not.toHaveBeenCalled();
  });
  it("freezes the card again and gives the naira back when the load is refused", async () => {
    state.maplerad = vi.fn(async (_m: string, path: string) => (path.endsWith("/fund") ? { ok: false, status: 422, data: {} } : ok()));
    const res = await route(empty, ["topup"], { amount: "10.00", idempotency_key: "wake-000003" });
    expect(res.status).toBe(422);
    expect(calls()).toEqual(["PATCH /issuing/ml-card-1/unfreeze", "POST /issuing/ml-card-1/fund", "PATCH /issuing/ml-card-1/freeze"]);
    expect(state.tables["rails_cards"]?.[0]).toMatchObject({ status: "inactive", frozen_reason: "zero_balance" });
    expect(state.transfers.map((t) => t.ref)).toEqual(["wake-000003-load", "wake-000003-refund"]);
  });
  it("gives the naira back without loading when the card cannot be released", async () => {
    state.maplerad = vi.fn(async () => ({ ok: false, status: 400, data: {} }));
    const res = await route(empty, ["topup"], { amount: "10.00", idempotency_key: "wake-000004" });
    expect(res.status).toBe(422);
    expect(calls()).toEqual(["PATCH /issuing/ml-card-1/unfreeze"]);
    expect(state.transfers.map((t) => t.ref)).toEqual(["wake-000004-load", "wake-000004-refund"]);
  });
  it("refuses to switch an empty card back on without a load", async () => {
    state.maplerad = vi.fn(async () => ok({ balance: 0, status: "DISABLED" }));
    for (const card of [empty, paused]) {
      const res = await route(card, [], { status: "active" }, "PATCH");
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe("card_needs_funding");
      // The refusal changes nothing: a partner's own freeze is never relabelled as an automatic one.
      expect(state.tables["rails_cards"]?.[0]).toMatchObject({ status: "inactive", frozen_reason: card.frozen_reason });
    }
    expect(calls().some((c) => c.includes("unfreeze"))).toBe(false);
  });
  it("makes the freeze the partner's own when the partner pauses an empty card, so a load no longer releases it", async () => {
    const res = await route(empty, [], { status: "inactive" }, "PATCH");
    expect((await res.json()).card).toMatchObject({ status: "inactive", frozen_reason: null });
    // Nothing is asked of the provider except the card's balance.
    expect(calls().filter((c) => !c.startsWith("GET "))).toEqual([]);
    const load = await usdCardRoute(req({ amount: "10.00", idempotency_key: "wake-000009" }), "POST", ["cards", "c1", "topup"], partner, state.tables["rails_cards"]![0], deps);
    expect(load.status).toBe(409);
    expect(state.transfers).toHaveLength(0);
  });
  it("checks the card when the release got no clear answer: loads it if released, refunds if still frozen, holds if unknown", async () => {
    const unclear = (status: string | null) => vi.fn(async (m: string, path: string) => path.endsWith("/unfreeze") ? { ok: false, status: 502, data: {} } : m === "GET" ? (status ? ok({ status, balance: 0 }) : { ok: false, status: 502, data: {} }) : ok({ id: "fund-1" }));
    state.maplerad = unclear("ACTIVE");
    expect((await route(empty, ["topup"], { amount: "10.00", idempotency_key: "wake-000005" })).status).toBe(201);
    expect(calls()).toEqual(["PATCH /issuing/ml-card-1/unfreeze", "GET /issuing/ml-card-1", "POST /issuing/ml-card-1/fund", "GET /issuing/ml-card-1"]);
    state.maplerad = unclear("DISABLED");
    expect((await route(empty, ["topup"], { amount: "10.00", idempotency_key: "wake-000006" })).status).toBe(422);
    expect(state.transfers.map((t) => t.ref).slice(-2)).toEqual(["wake-000006-load", "wake-000006-refund"]);
    state.maplerad = unclear(null);
    const held = await route(empty, ["topup"], { amount: "10.00", idempotency_key: "wake-000007" });
    expect(held.status).toBe(202);
    expect((await held.json()).transaction).toMatchObject({ status: "pending", details: { card_release: "unconfirmed", reconcile: true } });
    expect(calls().some((c) => c.endsWith("/fund"))).toBe(false);
    expect(state.transfers.some((t) => t.ref === "wake-000007-refund")).toBe(false);
  });
  it("freezes an empty card found on a read", async () => {
    state.maplerad = vi.fn(async (m: string) => (m === "GET" ? ok({ balance: 0, status: "ACTIVE" }) : ok()));
    const res = await route(active, [], undefined, "GET");
    expect(await res.json()).toMatchObject({ card: { status: "inactive", frozen_reason: "zero_balance" }, balance: "0.00" });
    expect(calls()).toEqual(["GET /issuing/ml-card-1", "PATCH /issuing/ml-card-1/freeze"]);
  });
});
