/** Pure mapping of Safe Haven account/statement data into the partner-safe Rails shape (no BVN/NIN, no provider internals). */

const num = (v: unknown): string => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : "0.00";
};

export function publicBalance(a: any) {
  return {
    currency: String(a?.currencyCode ?? "NGN").toLowerCase(),
    available_balance: num(Number(a?.accountBalance ?? 0) - Number(a?.lienBalance ?? 0)),
    ledger_balance: num(a?.bookBalance ?? a?.accountBalance),
    account_number: a?.accountNumber ?? null,
    account_name: a?.accountName ?? null,
    bank: "Safe Haven MFB",
    status: String(a?.status ?? "unknown").toLowerCase(),
    can_debit: a?.canDebit !== false,
    can_credit: a?.canCredit !== false,
  };
}

export function publicStatementEntry(e: any) {
  const credit = String(e?.type ?? "").toLowerCase() === "credit";
  return {
    id: String(e?._id ?? e?.paymentReference ?? ""),
    reference: e?.paymentReference ?? null,
    direction: credit ? "credit" : "debit",
    category: String(e?.transactionCategory ?? e?.paymentServices ?? "other").toLowerCase(),
    amount: num(e?.amount),
    balance_after: e?.runningBalance == null ? null : num(e.runningBalance),
    narration: typeof e?.narration === "string" ? e.narration : "",
    is_reversal: Boolean(e?.isReversal),
    channel: e?.providerChannel ?? null,
    at: e?.transactionDate ?? e?.valueDate ?? null,
  };
}
