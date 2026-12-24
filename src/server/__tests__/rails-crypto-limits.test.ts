import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ quidax: vi.fn() }));
vi.mock("../rails/providers.server", () => ({ quidax: h.quidax }));
import { compareCoins, cryptoLimitRefusal, usableMinimum } from "../rails/crypto-limits";
import { checkCryptoSend, checkSwapAmount } from "../rails/crypto-limits.server";
import { explainRefusal } from "../rails/insights";
const result = (data: any, status = 200) => ({ ok: status < 400, status, data });
beforeEach(() => h.quidax.mockReset());
describe("current exchange minima, not Ramp or spot order rules", () => {
  it("returns the actual minimum from a quote refusal, rounding upward, without confirming", async () => {
    h.quidax.mockResolvedValue(result({ message: "Unable to create quotation: Reason: The minimum swap amount is 0.8507278827765036 USDT. Increase the amount and try again." }, 400));
    expect(await checkSwapAmount("usdt", "ngn", "0.1")).toMatchObject({ status: 422, minimum: "0.850728", currency: "usdt" });
    expect(h.quidax.mock.calls).toHaveLength(1);
    expect(h.quidax.mock.calls[0]?.[1]).toBe("/users/me/swap_quotation");
  });
  it("accepts a real positive quote and refuses an unavailable or body-error quote", async () => {
    h.quidax.mockResolvedValue(result({ data: { id: "q1", from_currency: "USDT", to_currency: "NGN", from_amount: "2", to_amount: "2900" } }));
    expect(await checkSwapAmount("usdt", "ngn", "2")).toBeNull();
    h.quidax.mockResolvedValue(result({ status: "error", message: "private detail" }));
    expect(await checkSwapAmount("usdt", "ngn", "2")).toMatchObject({ status: 503, code: "crypto_limits_unavailable" });
  });
  it("checks the actual coins of a purchase before any charge", async () => {
    h.quidax.mockResolvedValue(result({ message: "Minimum USDT value should be above 1" }, 400));
    expect(await checkSwapAmount("ngn", "usdt", "0.5", "to")).toMatchObject({ minimum: "1", currency: "usdt" });
    expect(h.quidax.mock.calls[0]?.[2]).toEqual({ from_currency: "ngn", to_currency: "usdt", to_amount: "0.5" });
  });
  it("compares decimals exactly and never rounds a minimum downward", () => {
    expect(compareCoins("0.00000001", "0.0000000101")).toBe(-1);
    expect(usableMinimum("0.00001735138301")).toBe("0.00001736");
    expect(usableMinimum("1250")).toBe("1250");
    expect(cryptoLimitRefusal({ message: "private data", data: { message: "Transaction amount is below the minimum allowed amount of NGN 1250" } })).toMatchObject({ minimum: "1250", currency: "ngn" });
  });
});
describe("external sends have their own minimum, network and fee checks", () => {
  it("refuses unsupported coin precision before any provider call", async () => {
    expect(await checkCryptoSend("c1", "usdt", "1.1234567")).toMatchObject({ code: "crypto_amount_precision" });
    expect(h.quidax).not.toHaveBeenCalled();
  });
  const wallet = (coin: string, balance = "10", enabled = true) => ({ data: { currency: coin, balance, default_network: "erc20", networks: [{ id: "erc20", withdraws_enabled: enabled }] } });
  it("rejects a BTC send below its published send minimum, without sending anything", async () => {
    h.quidax.mockResolvedValue(result(wallet("btc")));
    expect(await checkCryptoSend("c1", "btc", "0.0001")).toMatchObject({ minimum: "0.00015", code: "crypto_below_minimum" });
    expect(h.quidax.mock.calls).toHaveLength(1);
  });
  it("rejects disabled networks before any send or fee call", async () => {
    h.quidax.mockResolvedValue(result(wallet("usdc", "10", false)));
    expect(await checkCryptoSend("c1", "usdc", "2")).toMatchObject({ code: "crypto_network_unavailable" });
    expect(h.quidax.mock.calls).toHaveLength(1);
  });
  it("uses live network minima ahead of the published baseline", async () => {
    const w = wallet("usdc"); Object.assign(w.data.networks[0]!, { minimum_withdrawal_amount: "3" });
    h.quidax.mockResolvedValue(result(w));
    expect(await checkCryptoSend("c1", "usdc", "2")).toMatchObject({ minimum: "3" });
  });
  it("requires enough for the amount plus the live network fee, and never borrows a swap minimum", async () => {
    h.quidax.mockResolvedValueOnce(result(wallet("usdt", "2"))).mockResolvedValueOnce(result({ data: { fee: "1", type: "flat" } }));
    expect(await checkCryptoSend("c1", "usdt", "2")).toMatchObject({ code: "crypto_amount_plus_fee" });
    h.quidax.mockResolvedValueOnce(result(wallet("usdt", "3"))).mockResolvedValueOnce(result({ data: { fee: "1", type: "flat" } }));
    expect(await checkCryptoSend("c1", "usdt", "2")).toBeNull();
    expect(h.quidax.mock.calls.every(([method]) => method === "GET")).toBe(true);
  });
  it("blocks a send if fee lookup cannot be verified instead of guessing zero", async () => {
    h.quidax.mockResolvedValueOnce(result(wallet("usdc"))).mockResolvedValueOnce(result({}, 503));
    expect(await checkCryptoSend("c1", "usdc", "2")).toMatchObject({ code: "crypto_limits_unavailable" });
  });
  it("customer screens preserve the explanation rather than miscalling a preflight error an uncertain payment", () => {
    expect(explainRefusal(503, { error: "crypto_limits_unavailable", message: "Nothing has been started." }, { level: null, ladder: [], canUpgrade: false })).toMatchObject({ body: "Nothing has been started.", nothingMoved: true });
  });
});