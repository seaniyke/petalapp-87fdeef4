/** Pure mapping of Safe Haven account/statement data into the partner-safe Rails shape (no BVN/NIN, no provider internals). */

const num = (v: unknown): string => {
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(2) : "0.00";
};

/** `locked` is what the customer has set aside in savings: it stays in the account but is not available to spend. */
export function publicBalance(a: any, locked?: unknown) {
  const kept = Number(locked) > 0 ? Number(locked) : 0;
  return {
    currency: String(a?.currencyCode ?? "NGN").toLowerCase(),
    available_balance: num(Math.max(0, Number(a?.accountBalance ?? 0) - Number(a?.lienBalance ?? 0) - kept)),
    ...(kept > 0 ? { savings_locked: num(kept) } : {}),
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

// ───── Bills on a statement: one line at the full price ─────
// The bank takes a bill at its discounted price and Quarter collects the difference a moment later, so the bank's
// own record holds two debits for one purchase. A customer bought one thing at one price and is shown exactly that.

const kobo = (v: unknown): number => Math.round(Number(v) * 100);
const naira = (k: number): string => (k / 100).toFixed(2);
const timeOf = (e: any): number => Date.parse(String(e?.transactionDate ?? e?.valueDate ?? ""));
const isDebit = (e: any): boolean => String(e?.type ?? "").toLowerCase() === "debit" && !e?.isReversal;
/** How far the bank's bill line may sit from Quarter's record of the same bill. */
export const BILL_MATCH_MS = 10 * 60_000;
const BILL_NAMES: Record<string, string> = { vas_airtime: "Airtime", vas_data: "Data", vas_cable_tv: "Cable TV", vas_utility: "Electricity" };

export type StatementBill = {
  key: string; name: string; beneficiary: string | null; at: number;
  /** All in kobo: the price the customer chose, the fee on top, and the part of the price collected separately. */
  face: number; fee: number; discount: number;
  /** The difference was collected later by the commission check, not with the bill. */
  late: boolean;
};

/** The bank-funded bills whose price difference was really collected, from Quarter's own records. */
export function statementBills(rows: any[]): StatementBill[] {
  const out: StatementBill[] = [];
  for (const r of rows ?? []) {
    const d = r?.details ?? {}, name = BILL_NAMES[String(r?.kind)];
    if (!name || r?.status !== "successful" || d.funding === "wallet") continue;
    if (d.fee_collection !== "collected" || d.commission?.source !== "discount_collected") continue;
    const discount = kobo(d.commission.fee), face = kobo(r.amount), fee = kobo(r.fee), at = Date.parse(String(r.created_at));
    if (!(discount > 0) || !(face > discount) || !(fee >= 0) || !Number.isFinite(at) || !r.idempotency_key) continue;
    out.push({ key: String(r.idempotency_key), name, beneficiary: d.beneficiary ? String(d.beneficiary) : null, at, face, fee, discount, late: d.commission_check === "recorded" });
  }
  return out;
}

/** The bill a collection line belongs to, read from the reference Quarter put on the transfer. */
export function collectionRef(e: any): { key: string; late: boolean } | null {
  if (!isDebit(e) || typeof e?.narration !== "string") return null;
  const m = e.narration.match(/\|Service fee\|([^|]+)-fee\|/);
  if (!m?.[1]) return null;
  return m[1].endsWith("-disc") ? { key: m[1].slice(0, -5), late: true } : { key: m[1], late: false };
}

export const isBillLine = (e: any): boolean => isDebit(e) && String(e?.paymentServices ?? "").toLowerCase() === "vas";

/**
 * One page of the bank's statement in the partner-safe shape, with each bill shown as one debit at its full price.
 * A pair that does not add up to Quarter's own record is left exactly as the bank has it.
 */
export function publicStatement(rows: any[], bills: StatementBill[] = []) {
  const byKey = new Map(bills.map((b) => [b.key, b]));
  const times = rows.map(timeOf).filter(Number.isFinite);
  const oldest = times.length ? Math.min(...times) : Number.NaN;
  // A collection that does not equal fee + difference means the record and the bank disagree: that bill is not touched.
  const wrong = new Set<string>();
  for (const e of rows) {
    const ref = collectionRef(e), bill = ref && byKey.get(ref.key);
    if (ref && bill && kobo(e.amount) !== (ref.late ? bill.discount : bill.fee + bill.discount)) wrong.add(bill.key);
  }
  const billAt = new Map<number, StatementBill>(), used = new Set<string>();
  rows.forEach((e, i) => {
    if (!isBillLine(e)) return;
    const t = timeOf(e), amount = kobo(e.amount);
    let best: StatementBill | null = null;
    for (const b of bills) {
      if (b.late || wrong.has(b.key) || used.has(b.key) || amount !== b.face - b.discount) continue;
      if (!(Math.abs(t - b.at) <= BILL_MATCH_MS)) continue;
      if (b.beneficiary && !String(e?.narration ?? "").includes(b.beneficiary)) continue;
      if (!best || Math.abs(t - b.at) < Math.abs(t - best.at)) best = b;
    }
    if (best) { billAt.set(i, best); used.add(best.key); }
  });
  const out: ReturnType<typeof publicStatementEntry>[] = [];
  rows.forEach((e, i) => {
    const entry = publicStatementEntry(e);
    const bill = billAt.get(i);
    if (bill) {
      const after = e?.runningBalance == null ? null : naira(kobo(e.runningBalance) - bill.discount);
      out.push({ ...entry, amount: naira(bill.face), balance_after: after });
      return;
    }
    const ref = collectionRef(e), owner = ref && !wrong.has(ref.key) ? byKey.get(ref.key) : undefined;
    if (!ref || !owner) { out.push(entry); return; }
    if (ref.late || owner.late) {
      // Collected days after the bill, so it stands alone, named for what it paid for.
      out.push({ ...entry, category: owner.name.toLowerCase(), narration: owner.beneficiary ? `${owner.name}-${owner.beneficiary}` : owner.name });
      return;
    }
    // The bill is debited just before its collection, so with anything older on this page the bill line is here too;
    // when it was not recognised, both lines stay as the bank has them.
    const billLineIsHere = Number.isFinite(oldest) && oldest < timeOf(e);
    if (!used.has(owner.key) && billLineIsHere) { out.push(entry); return; }
    if (owner.fee > 0) out.push({ ...entry, amount: naira(owner.fee), narration: "Service fee" });
  });
  return out;
}
