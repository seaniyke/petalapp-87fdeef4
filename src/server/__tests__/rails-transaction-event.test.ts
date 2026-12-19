import { describe, expect, it } from "vitest";
import { rejectionReason, transactionEvent } from "../rails/transaction-event";

describe("Safe transaction event projection", () => {
  it.each([
    ["Insufficient balance", "Insufficient funds."],
    ["Invalid account", "Invalid beneficiary account."],
    ["NIP timed out", "Provider timeout."],
    ["Destination bank unavailable", "Destination bank unavailable."],
    ["Secret diagnostic string", "Provider rejected the transaction."],
  ])("projects %s without forwarding diagnostics", (message, expected) => {
    expect(rejectionReason({ responseMessage: message })).toBe(expected);
  });
  it("provides a safe fallback for missing rejection details", () => {
    expect(rejectionReason(null)).toBe("Provider rejected the transaction.");
  });
  it("keeps null correlation values and omits reason on success", () => {
    const event = transactionEvent({ id: "tx-1", customer_id: null, idempotency_key: null,
      kind: "bank_transfer", amount: "100.00", currency: "ngn", fee: "15.00",
      provider_ref: null, created_at: "2026-12-13T19:00:00Z" }, "successful", "2026-12-13T19:01:00Z", {});
    expect(event.data.customer_id).toBeNull();
    expect(event.data.idempotency_key).toBeNull();
    expect(event.data).not.toHaveProperty("reason");
  });
  it("serializes database numeric amounts as decimal strings", () => {
    const event = transactionEvent({ id: "tx-1", customer_id: null, idempotency_key: null,
      kind: "bank_transfer", amount: 100, currency: "ngn", fee: 15,
      provider_ref: null, created_at: "2026-12-13T19:00:00Z" }, "successful", "2026-12-13T19:01:00Z", {});
    expect(event.data.amount).toBe("100");
    expect(event.data.fee).toBe("15");
  });
  it("keeps a wallet transfer's correlation without copying private fields", () => {
    const tx = { id: "receipt-1", customer_id: "customer-1", idempotency_key: "wallet-request-1", kind: "wallet_receipt", amount: "1000.00", currency: "ngn", fee: "0.00", provider_ref: null, created_at: "2026-12-19T10:00:00Z", transfer_id: "sender-tx-1", account_number: "private-bank-account" };
    const event = transactionEvent(tx, "successful", "2026-12-19T10:01:00Z", {});
    expect(event.data.transfer_id).toBe("sender-tx-1");
    expect(JSON.stringify(event)).not.toContain("private-bank-account");
  });
});