import { beforeEach, describe, expect, it, vi } from "vitest";
import { toUnits } from "../rails/economics";
import { commissionStep } from "../rails/vas-commission";
import { cryptoAnswer, feeSeen, isClaimed, mayLookUp, waitingOn } from "../rails/pre-send";
import { adminSends, reconcileSend, replaySend, startCryptoSend, startSwap, sweepSends, type SendDeps } from "../rails/pre-send.server";

const P = { id: "p1" }, C = { id: "c1", quidax_user_id: "u1" };
const AT = Date.parse("2026-12-26T08:00:00Z");

/** A stand-in for the ledger with the unique request key and the conditional writes the real one has. */
function ledger() {
  const rows: any[] = [];
  const down = { update: false };
  const field = (r: any, k: string) => (k.includes("->>") ? r[k.split("->>")[0]!]?.[k.split("->>")[1]!] : r[k]);
  const sb = {
    from() {
      const filters: [string, unknown][] = []; let mode = "select", values: any;
      const run = () => {
        if (mode === "update" && down.update) return { data: null, error: { message: "offline" } };
        const hits = rows.filter((r) => filters.every(([k, v]) => field(r, k) === v));
        if (mode === "update") hits.forEach((r) => Object.assign(r, structuredClone(values)));
        if (mode === "delete") hits.forEach((r) => rows.splice(rows.indexOf(r), 1));
        return { data: hits.map((r) => structuredClone(r)), error: null };
      };
      const q: any = {
        select: () => q, eq: (k: string, v: unknown) => { filters.push([k, v]); return q; }, gte: () => q, order: () => q, limit: () => q,
        update: (v: any) => { mode = "update"; values = v; return q; }, delete: () => { mode = "delete"; return q; },
        maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null }; },
        then: (yes: any, no: any) => Promise.resolve(run()).then(yes, no),
      };
      return q;
    },
  };
  return { rows, sb, down };
}

function setup(now = AT) {
  const l = ledger();
  const quidax = vi.fn(), collectFee = vi.fn(async () => "collected"), alert = vi.fn(async () => {}), bills = vi.fn(async () => [] as any[]);
  const clock = { now };
  const d: SendDeps = {
    sb: l.sb, json: (data, status = 200) => Response.json(data, { status }),
    record: async (p, row) => {
      if (l.rows.some((r) => r.partner_id === p.id && r.idempotency_key === row.idempotency_key)) throw new Error("duplicate key");
      const tx = { id: `00000000-0000-4000-8000-${String(l.rows.length + 1).padStart(12, "0")}`, partner_id: p.id, ...row, fee: (Number(row.fee) / 1e8).toFixed(2), partner_share: "0.00", platform_share: (Number(row.fee) / 1e8).toFixed(2), created_at: new Date(clock.now).toISOString() };
      l.rows.push(tx);
      return structuredClone(tx);
    },
    existing: async (p, key) => structuredClone(l.rows.find((r) => r.partner_id === p.id && r.idempotency_key === key) ?? null),
    quidax, bills, collectFee, alert,
    priceSwap: async (_p, s) => ({ net: toUnits(String(s.received_amount)) - toUnits("15"), spread: toUnits("10"), flatFee: 0n, partnerFee: toUnits("5"), bps: 50, usdt: "0" }),
    shares: (_p, row) => ({ fee: (Number(row.fee + (row.partner_fee ?? 0n)) / 1e8).toFixed(2), partner_share: (Number(row.partner_fee ?? 0n) / 1e8).toFixed(2), platform_share: (Number(row.fee) / 1e8).toFixed(2) }),
    status: (s) => (/success|done|confirmed|completed/i.test(String(s)) ? "successful" : /fail|reject/i.test(String(s)) ? "failed" : "pending"),
    refusal: (r) => Response.json({ error: "provider_error", provider_status: r.status }, { status: 502 }),
    now: () => clock.now,
  };
  return { ...l, d, quidax, collectFee, alert, bills, clock };
}
const send = { currency: "USDT", amount: "25", address: "TXabc", network: "trc20", idempotency_key: "send-key-0001" };
const body = async (r: Response) => r.json() as Promise<any>;
const later = (s: ReturnType<typeof setup>, seconds: number) => { s.clock.now += seconds * 1000; };

describe("what a provider's answer to a send means", () => {
  it("calls a send refused only on a plain refusal", () => {
    expect(cryptoAnswer({ ok: true, status: 200, data: { data: { id: "w1" } } })).toBe("sent");
    expect(cryptoAnswer({ ok: true, status: 200, data: { status: "error" } })).toBe("refused");
    expect(cryptoAnswer({ ok: false, status: 422, data: {} })).toBe("refused");
    expect(cryptoAnswer({ ok: false, status: 503, data: {}, unsent: true })).toBe("refused");
    for (const status of [408, 409, 429, 500, 502, 503, 504]) expect(cryptoAnswer({ ok: false, status, data: {} })).toBe("unclear");
  });
  it("leaves a reservation alone while its own request may still be running, and gives it to the owner after 30 minutes", () => {
    const tx = { status: "pending", details: { send: "claimed" }, created_at: new Date(AT).toISOString() };
    expect(isClaimed(tx)).toBe(true);
    expect(mayLookUp(tx, AT + 44_000)).toBe(false);
    expect(mayLookUp(tx, AT + 45_000)).toBe(true);
    expect(waitingOn(tx, AT + 29 * 60_000)).toBe("confirmation");
    expect(waitingOn(tx, AT + 30 * 60_000)).toBe("owner");
  });
  it("counts a fee as collected only when the provider shows it", () => {
    expect(feeSeen([], "k-fee", 0n)).toBe("none");
    expect(feeSeen([{ reference: "k-fee", status: "done" }], "k-fee", 5n)).toBe("collected");
    expect(feeSeen([{ reference: "k-fee", status: "failed" }], "k-fee", 5n)).toBe("owed");
    expect(feeSeen([], "k-fee", 5n)).toBe("owed");
  });
});

describe("crypto sent out is reserved before the provider is asked", () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => { s = setup(); });

  it("writes the pending row first, then sends once and records the answer", async () => {
    s.quidax.mockImplementation(async () => {
      expect(s.rows[0]).toMatchObject({ status: "pending", kind: "crypto_withdrawal", details: { send: "claimed" } });
      return { ok: true, status: 200, data: { data: { id: "w1", status: "done" } } };
    });
    const res = await startCryptoSend(P, C, send, toUnits("1"), s.d);
    expect(res.status).toBe(201);
    expect((await body(res)).transaction).toMatchObject({ status: "successful", provider_ref: "w1", details: { send: "answered", fee_collection: "collected" } });
    expect(s.collectFee).toHaveBeenCalledWith("u1", "usdt", toUnits("1"), "send-key-0001-fee");
    expect(s.alert).toHaveBeenCalledTimes(1);
  });
  it("two overlapping requests with one key reach the provider once", async () => {
    let release!: (v: any) => void;
    s.quidax.mockImplementation(() => new Promise((r) => { release = r; }));
    const first = startCryptoSend(P, C, send, 0n, s.d);
    await Promise.resolve(); await Promise.resolve();
    const second = await startCryptoSend(P, C, send, 0n, s.d);
    expect(second.status).toBe(202);
    expect((await body(second)).replayed).toBe(true);
    release({ ok: true, status: 200, data: { data: { id: "w1", status: "done" } } });
    expect((await first).status).toBe(201);
    expect(s.quidax).toHaveBeenCalledTimes(1);
    expect(s.rows).toHaveLength(1);
  });
  it("an unclear answer is held as pending, and the retry looks it up instead of sending again", async () => {
    s.quidax.mockResolvedValueOnce({ ok: false, status: 502, data: {} });
    expect((await startCryptoSend(P, C, send, toUnits("1"), s.d)).status).toBe(202);
    expect(s.collectFee).not.toHaveBeenCalled();
    later(s, 60);
    s.quidax.mockResolvedValueOnce({ ok: true, status: 200, data: { data: [{ reference: "send-key-0001", id: "w9", status: "done" }] } });
    const retry = await replaySend(P, send.idempotency_key, "crypto_withdrawal", C.id, s.d, C);
    expect(retry!.status).toBe(200);
    expect((await body(retry!)).transaction).toMatchObject({ status: "successful", provider_ref: "w9", details: { send: "answered", fee_collection: "owed" } });
    expect(s.quidax.mock.calls.map((c) => c[0])).toEqual(["POST", "GET"]);
    expect(s.collectFee).not.toHaveBeenCalled();
  });
  it("a send that went through but could not be written is found again, with its fee, and never repeated", async () => {
    s.quidax.mockResolvedValueOnce({ ok: true, status: 200, data: { data: { id: "w1", status: "done" } } });
    s.down.update = true;
    const res = await startCryptoSend(P, C, send, toUnits("1"), s.d);
    expect(res.status).toBe(202);
    expect(s.rows[0]).toMatchObject({ status: "pending", details: { send: "claimed" } });
    s.down.update = false; later(s, 60);
    s.quidax.mockResolvedValueOnce({ ok: true, status: 200, data: { data: [{ reference: "send-key-0001", id: "w1", status: "done" }, { reference: "send-key-0001-fee", id: "w2", status: "done" }] } });
    const retry = await replaySend(P, send.idempotency_key, "crypto_withdrawal", C.id, s.d, C);
    expect((await body(retry!)).transaction).toMatchObject({ status: "successful", details: { fee_collection: "collected" } });
    expect(s.quidax.mock.calls.filter((c) => c[0] === "POST")).toHaveLength(1);
    expect(s.collectFee).toHaveBeenCalledTimes(1);
  });
  it("a plain refusal leaves nothing behind, so the same key can be used again", async () => {
    s.quidax.mockResolvedValueOnce({ ok: false, status: 422, data: { message: "Insufficient balance" } });
    expect((await startCryptoSend(P, C, send, 0n, s.d)).status).toBe(502);
    expect(s.rows).toHaveLength(0);
    s.quidax.mockResolvedValueOnce({ ok: true, status: 200, data: { data: { id: "w1", status: "pending" } } });
    expect((await startCryptoSend(P, C, send, 0n, s.d)).status).toBe(201);
    expect(s.rows[0]).toMatchObject({ status: "pending", provider_ref: "w1", details: { send: "answered" } });
  });
  it("a payment the provider does not show stays pending and is never called failed by itself", async () => {
    s.quidax.mockResolvedValueOnce({ ok: false, status: 504, data: {} });
    await startCryptoSend(P, C, send, 0n, s.d);
    later(s, 31 * 60);
    s.quidax.mockResolvedValue({ ok: true, status: 200, data: { data: [] } });
    const retry = await replaySend(P, send.idempotency_key, "crypto_withdrawal", C.id, s.d, C);
    expect(retry!.status).toBe(202);
    expect(s.rows[0]).toMatchObject({ status: "pending", details: { send: "claimed", waiting_on: "owner", send_looks: 1 } });
  });
  it("refuses a key that was used for a different payment or customer", async () => {
    s.quidax.mockResolvedValueOnce({ ok: false, status: 502, data: {} });
    await startCryptoSend(P, C, send, 0n, s.d);
    expect((await replaySend(P, send.idempotency_key, "conversion", C.id, s.d))!.status).toBe(409);
    expect((await replaySend(P, send.idempotency_key, "crypto_withdrawal", "c2", s.d))!.status).toBe(409);
    expect(await replaySend(P, "another-key-01", "crypto_withdrawal", C.id, s.d)).toBeNull();
  });
});

describe("a swap is reserved before the quote is confirmed", () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => { s = setup(); });
  const swap = { id: "s1", status: "confirmed", from_currency: "usdt", from_amount: "10", to_currency: "ngn", received_amount: "15000", swap_quotation: { id: "q1" } };

  it("confirms once and writes what was really received", async () => {
    s.quidax.mockResolvedValueOnce({ ok: true, status: 200, data: { data: swap } });
    const res = await startSwap(P, C, "q1", "swap-key-0001", s.d);
    expect(res.status).toBe(201);
    expect((await body(res)).transaction).toMatchObject({ kind: "conversion", status: "successful", currency: "ngn", amount: "14985.00", fee: "15.00", partner_share: "5.00", provider_ref: "s1", details: { send: "answered", quote_id: "q1", fee_collection: "collected", from_amount: "10" } });
    expect(s.collectFee).toHaveBeenCalledWith("u1", "ngn", toUnits("15"), "swap-key-0001-fee");
  });
  it("a retry after an unanswered confirm finds the swap by its quote and never confirms again", async () => {
    s.quidax.mockResolvedValueOnce({ ok: false, status: 502, data: {} });
    expect((await startSwap(P, C, "q1", "swap-key-0001", s.d)).status).toBe(202);
    later(s, 60);
    s.quidax.mockImplementation(async (_m: string, path: string) => path.includes("swap_transactions") ? { ok: true, status: 200, data: { data: [{ ...swap, status: "completed" }] } } : { ok: true, status: 200, data: { data: [] } });
    const retry = await startSwap(P, C, "q1", "swap-key-0001", s.d);
    expect(retry.status).toBe(200);
    expect((await body(retry)).transaction).toMatchObject({ status: "successful", currency: "ngn", amount: "14985.00", details: { fee_collection: "owed" } });
    expect(s.quidax.mock.calls.filter((c) => c[0] === "POST")).toHaveLength(1);
    expect(s.collectFee).not.toHaveBeenCalled();
  });
  it("a refused confirm leaves no row", async () => {
    s.quidax.mockResolvedValueOnce({ ok: false, status: 400, data: { message: "Quotation expired" } });
    expect((await startSwap(P, C, "q1", "swap-key-0001", s.d)).status).toBe(502);
    expect(s.rows).toHaveLength(0);
  });
});

describe("a bill whose request was cut off", () => {
  const bill = (details: any = {}, fee = "50.00") => ({ id: "00000000-0000-4000-8000-000000000001", partner_id: "p1", customer_id: "c1", kind: "vas_cable_tv", currency: "ngn", amount: "9000.00", fee, partner_share: "0.00", platform_share: fee, status: "pending", idempotency_key: "bill-key-0001", details: { send: "claimed", ...details }, created_at: new Date(AT - 120_000).toISOString() });

  it("is completed from the bank's own record, and its fee is left owed instead of being taken a second time", async () => {
    const s = setup(); s.rows.push(bill());
    s.bills.mockResolvedValueOnce([{ externalReference: "bill-key-0001", status: "successful", _id: "vas-1", debitedAmount: 9000 }]);
    const tx = await reconcileSend(P, structuredClone(s.rows[0]), s.d);
    expect(tx).toMatchObject({ status: "successful", provider_ref: "vas-1", fee: "50.00", details: { send: "answered", fee_collection: "owed", commission: null } });
    expect(s.alert).toHaveBeenCalledTimes(1);
  });
  it("a free bill found again is still left owed, so its price difference is never taken twice", async () => {
    const s = setup(); s.rows.push({ ...bill({}, "0.00"), kind: "vas_airtime", amount: "100.00" });
    s.bills.mockResolvedValueOnce([{ externalReference: "bill-key-0001", status: "successful", debitedAmount: 97 }]);
    const tx = await reconcileSend(P, structuredClone(s.rows[0]), s.d);
    expect(tx.details).toMatchObject({ fee_collection: "owed", commission: null });
    expect(commissionStep(tx, 97).step).toBe("owed");
  });
  it("is failed only when the bank's record says it failed, and then charges nothing", async () => {
    const s = setup(); s.rows.push(bill({ funding: "wallet" }));
    s.bills.mockResolvedValueOnce([{ externalReference: "bill-key-0001", status: "failed" }]);
    expect(await reconcileSend(P, structuredClone(s.rows[0]), s.d)).toMatchObject({ status: "failed", fee: 0, details: { send: "answered", reason: "provider_refused" } });
  });
  it("stays pending when the bank shows nothing or does not answer", async () => {
    const s = setup(); s.rows.push(bill());
    s.bills.mockResolvedValue([]);
    expect(await reconcileSend(P, structuredClone(s.rows[0]), s.d)).toMatchObject({ status: "pending", details: { send: "claimed", waiting_on: "confirmation" } });
    s.bills.mockRejectedValue(new Error("offline"));
    expect((await reconcileSend(P, structuredClone(s.rows[0]), s.d)).status).toBe("pending");
  });
  it("is picked up by the watchdog, which skips a reservation whose request may still be running", async () => {
    const s = setup(); s.rows.push(bill(), { ...bill(), id: "00000000-0000-4000-8000-000000000002", idempotency_key: "bill-key-0002", created_at: new Date(AT - 5_000).toISOString() });
    s.bills.mockResolvedValue([{ externalReference: "bill-key-0001", status: "successful" }, { externalReference: "bill-key-0002", status: "successful" }]);
    expect(await sweepSends(s.d, async () => P)).toEqual({ checked: 2, settled: 1 });
    expect(s.rows.map((r) => r.status)).toEqual(["successful", "pending"]);
  });
  it("the owner may only say that nothing was sent", async () => {
    const s = setup(); s.rows.push(bill());
    const patch = (status: string) => adminSends(new Request("https://usequarter.com/x", { method: "PATCH", body: JSON.stringify({ status }) }), "PATCH", ["admin", "sends", s.rows[0].id], s.d);
    expect((await patch("successful")).status).toBe(422);
    expect((await patch("failed")).status).toBe(200);
    expect(s.rows[0]).toMatchObject({ status: "failed", fee: 0, details: { send: "answered", settled_by: "owner" } });
    expect((await patch("failed")).status).toBe(409);
  });
});
