import { describe, expect, it } from "vitest";
import { alertMove, depositEvent, rejectionReason, transactionEvent } from "../rails/transaction-event";
import { priceConversion, quoteTerms, readQuoteTerms } from "../rails/economics";
import { adminStatementLine, earnedOf } from "../rails/earnings";

describe("a provider's alert and a payment's saved result", () => {
  it("moves only a payment still on its way, and only to a final result", () => {
    expect(alertMove("pending", "successful")).toBe("move");
    expect(alertMove("pending", "failed")).toBe("move");
    expect(alertMove("pending", "pending")).toBe("keep");
  });
  it("never reopens a finished payment or swaps its result on a late alert", () => {
    expect(alertMove("successful", "pending")).toBe("keep");
    expect(alertMove("failed", "pending")).toBe("keep");
    expect(alertMove("successful", "failed")).toBe("keep");
    expect(alertMove("failed", "successful")).toBe("keep");
  });
});

describe("kept alerts", () => {
  it("keeps a deposit's own name and fields, and nothing else from the ledger row", () => {
    const row = { id: "tx-1", partner_id: "p-1", customer_id: "c-1", kind: "bank_deposit", amount: 5000, currency: "ngn", fee: "0.00", platform_share: "9.99", details: { source: "webhook" }, provider_ref: "secret-ref" };
    const e = depositEvent(row, "successful");
    expect(e).toEqual({ type: "deposit.successful", data: { id: "tx-1", customer_id: "c-1", kind: "bank_deposit", amount: "5000", currency: "ngn", fee: "0.00", status: "successful" } });
  });
  it("a reason saved with a failed payment survives the kept copy; anything else stays generic", () => {
    for (const reason of ["Insufficient funds.", "Invalid beneficiary account.", "Provider timeout.", "Destination bank unavailable."]) {
      const line = { id: "t", customer_id: null, idempotency_key: null, kind: "bank_transfer", amount: "1", currency: "ngn", fee: "0", provider_ref: null, created_at: "x", reason };
      expect(transactionEvent(line, "failed", "y", line).data.reason).toBe(reason);
    }
    expect(rejectionReason({ reason: "db password is hunter2" })).toBe("Provider rejected the transaction.");
  });
});

describe("a swap quote's fees", () => {
  const rule = { spread_bps: 200, usdt_fee: "0.50" };
  it("are read back exactly as kept, so the confirmation prices like the quote", () => {
    const kept = JSON.parse(JSON.stringify(quoteTerms(rule, 75_000_000n, 50, 0n, "0.00")));
    const back = readQuoteTerms(kept)!;
    const quoted = priceConversion("150000", "usdt", rule, 75_000_000n, 50, 0n);
    const settled = priceConversion("150000", "usdt", back.rule, back.flat, back.ownBps, back.ownFlat);
    expect(settled).toEqual(quoted);
    expect(settled.flatFee).toBe(75_000_000n);
  });
  it("a damaged record is never half-used", () => {
    expect(readQuoteTerms(null)).toBeNull();
    expect(readQuoteTerms({ spread_bps: 200, flat: "abc", own_bps: 0, own_flat: "0" })).toBeNull();
    expect(readQuoteTerms({ spread_bps: 200, flat: "1", own_bps: -1, own_flat: "0" })).toBeNull();
    expect(readQuoteTerms({ flat: "1", own_bps: 0, own_flat: "0" })).toBeNull();
  });
});

describe("the owner's totals", () => {
  it("show what a business earned apart from what is not collected or still on its way", () => {
    const l = adminStatementLine({ partner_id: "p", currency: "ngn", tx_count: 3, fee: 150, platform_share: 90, partner_fee_share: 40, partner_commission: 1.5, partner_not_collected: 20, pending_count: 2, pending_fee: 50, pending_partner_share: 10, pending_platform_share: 40 });
    expect(l).toMatchObject({ group: "p:ngn", count: 3, fee: "150.00", platform_share: "90.00", partner_share: "41.50", partner_added: "40.00", partner_commission: "1.50", partner_not_collected: "20.00" });
    expect(l.pending).toEqual({ count: 2, fee: "50.00", partner_share: "10.00", platform_share: "40.00" });
  });
  it("follow the rule a single payment is shown with", () => {
    expect(earnedOf({ currency: "ngn", partner_share: "10", status: "successful", details: { fee_collection: "owed" } }).earned).toBe("0.00");
    expect(earnedOf({ currency: "ngn", partner_share: "10", status: "pending", details: { fee_collection: "collected" } }).earned).toBe("0.00");
    expect(earnedOf({ currency: "ngn", partner_share: "10", status: "successful", details: { fee_collection: "collected", commission: { partner_share: "1.50", source: "provider_reported" } } }).earned).toBe("11.50");
  });
});
