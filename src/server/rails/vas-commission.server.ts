/**
 * Fills in the commission on bills that were paid before the provider said what it really debited (see vas-commission.ts).
 * Run from the watchdog tick. Every bill is claimed once before any money is asked for, and a collection whose answer is
 * unclear is left as owed for the owner, never asked for again.
 */
import { vasCommissionSplit, type Operation } from "./economics";
import { COMMISSION_WINDOW_DAYS, VAS_KINDS, commissionStep, nextLookMs } from "./vas-commission";

export type CommissionDeps = {
  /** Safe Haven's own bill records, newest first, one page at a time. */
  records: (page: number) => Promise<any[] | null>;
  /** Takes `amount` from a customer's bank account into Quarter's; "collected" only on the bank's yes. */
  collect: (fromAccount: string, amount: bigint, ref: string) => Promise<string>;
  now?: () => number;
};

export async function reconcileVasCommissions(sb: any, d: CommissionDeps, limit = 20): Promise<{ checked: number; recorded: number; owed: number } | null> {
  const now = d.now?.() ?? Date.now();
  const since = new Date(now - COMMISSION_WINDOW_DAYS * 86_400_000).toISOString();
  const { data: rows, error } = await sb.from("rails_transactions")
    .select("id, partner_id, customer_id, kind, amount, idempotency_key, details")
    .in("kind", VAS_KINDS as unknown as string[]).eq("status", "successful").gte("created_at", since)
    .is("details->>commission", null).is("details->>commission_check", null)
    // A bill the bank had not answered for is looked at again later, so waiting bills never crowd out new ones.
    .or(`details->>commission_next_at.is.null,details->>commission_next_at.lt.${new Date(now).toISOString()}`)
    .order("created_at", { ascending: true }).limit(limit);
  if (error) return null;
  if (!rows?.length) return { checked: 0, recorded: 0, owed: 0 };

  // The provider's records are matched on our own reference; a few pages cover a week of bills.
  const wanted = new Set<string>(rows.map((r: any) => String(r.idempotency_key)));
  const found = new Map<string, unknown>();
  for (let page = 0; page < 4 && found.size < wanted.size; page++) {
    const list = await d.records(page);
    // The bank did not answer at all: nothing is concluded and no look is counted.
    if (list === null && page === 0) return null;
    if (!list?.length) break;
    for (const t of list) if (wanted.has(String(t?.externalReference)) && t?.debitedAmount != null) found.set(String(t.externalReference), t.debitedAmount);
  }
  const { platformSchedule } = await import("./pricing.server");
  const platform = await platformSchedule(sb);
  const ids = [...new Set(rows.map((r: any) => r.customer_id).filter(Boolean))];
  const { data: customers } = ids.length ? await sb.from("rails_customers").select("id, safehaven_account_number").in("id", ids) : { data: [] };
  const accountOf = new Map<string, string | null>((customers ?? []).map((c: any) => [c.id, c.safehaven_account_number ?? null]));

  /** Writes a bill's details only while nobody else has settled or claimed it past `from`. */
  const write = async (row: any, from: string | null, details: Record<string, unknown>): Promise<boolean> => {
    let q = sb.from("rails_transactions").update({ details }).eq("id", row.id);
    q = from === null ? q.is("details->>commission_check", null) : q.eq("details->>commission_check", from);
    const { data, error: failed } = await q.select("id");
    return !failed && Array.isArray(data) && data.length === 1;
  };
  let recorded = 0, owed = 0;
  for (const row of rows) {
    const details = { ...(row.details ?? {}) };
    const plan = commissionStep(row, found.get(String(row.idempotency_key)));
    if (plan.step === "wait") {
      // Kept open for the whole window; only the time of the next look moves out.
      const tries = Number(details["commission_tries"] ?? 0) + 1;
      await write(row, null, { ...details, commission_tries: tries, commission_next_at: new Date(now + nextLookMs(tries)).toISOString() });
      continue;
    }
    if (plan.step === "none") { await write(row, null, { ...details, commission_check: "none" }); continue; }
    const commission = { ...vasCommissionSplit(row.kind as Operation, plan.discount, 2, platform), source: "discount_collected" };
    if (plan.step === "owed") { if (await write(row, null, { ...details, commission_check: "owed", commission_owed: commission.fee })) owed += 1; continue; }
    if (plan.step === "record") {
      if (await write(row, null, { ...details, commission, commission_check: "recorded" })) recorded += 1;
      continue;
    }
    const account = accountOf.get(row.customer_id) ?? null;
    // Claimed first, so two ticks can never both ask the bank for the same money.
    if (!(await write(row, null, { ...details, commission_check: "collecting" }))) continue;
    const got = account ? await d.collect(account, plan.discount, `${row.idempotency_key}-disc`).catch(() => "owed") : "owed";
    if (got === "collected") {
      if (await write(row, "collecting", { ...details, commission, fee_collection: "collected", commission_check: "recorded" })) recorded += 1;
    } else {
      // Unclear or refused: kept for the owner with the amount, and never asked for again by itself.
      await write(row, "collecting", { ...details, commission_check: "owed", commission_owed: commission.fee });
      owed += 1;
    }
  }
  return { checked: rows.length, recorded, owed };
}
