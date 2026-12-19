/** Partner-safe settlement projection; never forwards raw provider payloads. */
type Transaction = {
  id: string; customer_id: string | null; idempotency_key: string | null;
  kind: string; amount: string | number; currency: string; fee: string | number;
  provider_ref: string | null; created_at: string; transfer_id?: string;
};

export function rejectionReason(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "Provider rejected the transaction.";
  const fields = payload as Record<string, unknown>;
  const text = [fields["reason"], fields["message"], fields["responseMessage"], fields["statusMessage"]]
    .filter((v): v is string => typeof v === "string").join(" ").toLowerCase();
  if (/insufficient (funds|balance)/.test(text)) return "Insufficient funds.";
  if (/invalid (beneficiary|account)|account not found/.test(text)) return "Invalid beneficiary account.";
  if (/timeout|timed out/.test(text)) return "Provider timeout.";
  if (/bank unavailable|destination bank unavailable/.test(text)) return "Destination bank unavailable.";
  return "Provider rejected the transaction.";
}

export function transactionEvent(tx: Transaction, status: string, updatedAt: string, providerPayload: unknown) {
  return {
    type: `transaction.${status}`,
    data: {
      id: tx.id, customer_id: tx.customer_id, idempotency_key: tx.idempotency_key,
      kind: tx.kind, amount: String(tx.amount), currency: tx.currency, fee: String(tx.fee),
      status, provider_ref: tx.provider_ref, created_at: tx.created_at, updated_at: updatedAt,
      ...(tx.transfer_id ? { transfer_id: tx.transfer_id } : {}),
      ...(status === "failed" ? { reason: rejectionReason(providerPayload) } : {}),
    },
  };
}