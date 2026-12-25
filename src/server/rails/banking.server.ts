/**
 * Reads Quarter's own records of the bills behind one page of a customer's bank statement, so the page can show
 * each bill as one debit (banking.ts `publicStatement`). A failed read returns nothing and the page shows what the bank has.
 */
import { BILL_MATCH_MS, collectionRef, isBillLine, statementBills, type StatementBill } from "./banking";
import { VAS_KINDS } from "./vas-commission";

const COLUMNS = "idempotency_key,kind,amount,fee,status,created_at,details";

export async function billsForStatement(sb: any, partnerId: string, customerId: string, rows: any[]): Promise<StatementBill[]> {
  try {
    const refs = rows.map(collectionRef).filter((r): r is { key: string; late: boolean } => r !== null);
    const lines = rows.filter((e) => isBillLine(e) || collectionRef(e));
    if (!lines.length) return [];
    const times = lines.map((e) => Date.parse(String(e?.transactionDate ?? e?.valueDate ?? ""))).filter(Number.isFinite);
    const found: any[] = [];
    const base = () => sb.from("rails_transactions").select(COLUMNS).eq("partner_id", partnerId).eq("customer_id", customerId).in("kind", [...VAS_KINDS]).eq("status", "successful");
    if (times.length) {
      const { data, error } = await base().gte("created_at", new Date(Math.min(...times) - BILL_MATCH_MS).toISOString()).lte("created_at", new Date(Math.max(...times) + BILL_MATCH_MS).toISOString()).limit(300);
      if (error) return [];
      found.push(...(data ?? []));
    }
    const have = new Set(found.map((r) => String(r.idempotency_key)));
    const missing = [...new Set(refs.map((r) => r.key))].filter((k) => !have.has(k));
    if (missing.length) {
      const { data, error } = await base().in("idempotency_key", missing);
      if (error) return [];
      found.push(...(data ?? []));
    }
    return statementBills(found);
  } catch { return []; }
}
