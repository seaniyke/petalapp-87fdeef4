/**
 * Pooled customers: a partner's company customer whose naira sits in the platform's own bank account
 * and is tracked only by the Rails ledger (verified collections in, card loads out). Pure rules.
 */
import { fromUnits, toUnits } from "./economics";

export const isPooled = (c: { pooled?: unknown } | null | undefined): boolean => c?.pooled === true;

/**
 * What a partner may do with its pooled customer besides collections and its USD cards: read the
 * customer, read the ledger balance, list cards and request a card. Every route that would move or
 * reveal money in the platform's bank account (transfers, bills, statements, naira cards) is refused.
 */
export function pooledRouteAllowed(method: string, seg: readonly string[]): boolean {
  if (seg[0] !== "customers" || !seg[1]) return false;
  if (seg.length === 2) return method === "GET";
  if (seg.length !== 3) return false;
  if (seg[2] === "balance") return method === "GET";
  if (seg[2] === "cards") return method === "GET" || method === "POST";
  return false;
}

/** The database's balance figure as ledger units; null when it is missing or malformed. */
export function pooledBalanceUnits(v: unknown): bigint | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  try { return toUnits(s); } catch { return null; }
}

/** Same shape as a bank balance, from the ledger; never the platform account's own balance or name. */
export function publicPooledBalance(units: bigint) {
  const shown = fromUnits(units > 0n ? units : 0n, 2);
  return { currency: "ngn", available_balance: shown, ledger_balance: shown, account_number: null, account_name: null, bank: "Safe Haven MFB", status: "active", can_debit: false, can_credit: true, funding: "pooled" as const };
}
