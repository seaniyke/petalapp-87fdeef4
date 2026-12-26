/** Partner-safe settlement projection; never forwards raw provider payloads. */
type Transaction = {
  id: string; customer_id: string | null; idempotency_key: string | null;
  kind: string; amount: string | number; currency: string; fee: string | number;
  provider_ref: string | null; created_at: string; transfer_id?: string; crypto?: unknown;
};

const TEXT = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v : null);
/**
 * The crypto facts a business is told with a deposit or a sale: only these named fields, each of a known shape.
 * Null when the line carries none.
 */
export function cryptoFacts(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const f = v as Record<string, unknown>, out: Record<string, unknown> = {};
  for (const [k, max] of [["coin", 10], ["network", 20], ["txid", 120], ["coins", 30], ["rate", 30], ["checkout_id", 36], ["deposit_id", 36], ["auto_convert", 5]] as const) { const t = TEXT(f[k], max); if (t !== null) out[k] = t; }
  const k = f["checkout"];
  if (k && typeof k === "object" && !Array.isArray(k)) {
    const c = k as Record<string, unknown>, id = TEXT(c["id"], 36), status = TEXT(c["status"], 20);
    if (id && status) out["checkout"] = { id, status, reference: TEXT(c["reference"], 120), amount: TEXT(c["amount"], 30), received: TEXT(c["received"], 30), metadata: c["metadata"] && typeof c["metadata"] === "object" && !Array.isArray(c["metadata"]) ? c["metadata"] : {} };
  }
  return Object.keys(out).length ? out : null;
}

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

/**
 * What an alert from a provider may do to a payment's saved result: only a payment still on its way is moved,
 * and only to a final result. A late or repeated alert never reopens a finished payment or swaps its result.
 */
export function alertMove(current: unknown, incoming: unknown): "move" | "keep" {
  return current === "pending" && (incoming === "successful" || incoming === "failed") ? "move" : "keep";
}

/** Money that arrived without our asking (a deposit), as a business is told: the same named fields as always. */
export function depositEvent(line: Record<string, unknown>, status: string) {
  return {
    type: `deposit.${status}`,
    data: {
      id: line["id"], customer_id: line["customer_id"] ?? null, kind: line["kind"], amount: String(line["amount"] ?? "0"),
      currency: line["currency"], fee: String(line["fee"] ?? "0"), status,
    },
  };
}

export function transactionEvent(tx: Transaction, status: string, updatedAt: string, providerPayload: unknown) {
  const crypto = cryptoFacts(tx.crypto);
  return {
    type: `transaction.${status}`,
    data: {
      id: tx.id, customer_id: tx.customer_id, idempotency_key: tx.idempotency_key,
      kind: tx.kind, amount: String(tx.amount), currency: tx.currency, fee: String(tx.fee),
      status, provider_ref: tx.provider_ref, created_at: tx.created_at, updated_at: updatedAt,
      ...(tx.transfer_id ? { transfer_id: tx.transfer_id } : {}),
      ...(crypto ? { crypto } : {}),
      ...(status === "failed" ? { reason: rejectionReason(providerPayload) } : {}),
    },
  };
}