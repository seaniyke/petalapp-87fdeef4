/**
 * Partner wallet — pure rules, no I/O. A partner's cash is its share of successful, collected fees (and bill
 * commission) minus its cash-outs; it leaves only to the partner's own registered bank account.
 */
import { z } from "zod";
import { computeFee, fromUnits, ruleFor, toUnits, type FeeSchedule } from "./economics";

export const PayoutInput = z.object({
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, "decimal string, e.g. \"5000.00\""),
  idempotency_key: z.string().min(8).max(100),
});
export const SettlementInput = z.object({ bank_code: z.string().regex(/^\d{3,10}$/), account_number: z.string().regex(/^\d{10}$/) });
export const PayoutResolution = z.object({ status: z.enum(["successful", "failed"]), note: z.string().max(300).optional() });

export const maskNumber = (n: string | null | undefined) => (n ? `${"*".repeat(Math.max(0, n.length - 4))}${n.slice(-4)}` : null);

/** Same holder: the bank's name for the account still reads as the name saved when it was registered. */
export function sameAccountName(saved: unknown, looked: unknown): boolean {
  const norm = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const a = norm(saved), b = norm(looked);
  return a.length > 0 && a === b;
}

/** What a cash-out of `amount` naira takes from the earnings: the amount plus the cash-out fee. */
export function payoutCost(amount: string, schedule: FeeSchedule | null | undefined) {
  const a = toUnits(amount), fee = computeFee(amount, ruleFor("partner_payout", schedule));
  return { amount: a, fee, total: a + fee };
}

type WalletRow = { currency: string; earned: unknown; paid_out: unknown; pending: unknown; available: unknown };
const money = (v: unknown, d: number) => fromUnits(toUnits(String(v ?? "0")), d);

/** Cash per currency. Only naira can be withdrawn; other currencies are shown as earned. */
export function publicCash(rows: WalletRow[] | null | undefined) {
  return (rows ?? []).map((r) => {
    const d = r.currency === "ngn" || r.currency === "usd" ? 2 : 8;
    return { currency: r.currency, earned: money(r.earned, d), paid_out: money(r.paid_out, d), pending: money(r.pending, d), available: money(r.available, d), withdrawable: r.currency === "ngn" };
  });
}

export function publicSettlement(p: { settlement_bank_code?: string | null; settlement_bank_name?: string | null; settlement_account_number?: string | null; settlement_account_name?: string | null }) {
  return p.settlement_account_number ? { bank_code: p.settlement_bank_code ?? null, bank_name: p.settlement_bank_name ?? null, account_number: maskNumber(p.settlement_account_number), account_name: p.settlement_account_name ?? null } : null;
}

export function publicPayout(r: any) {
  return { id: r.id, currency: r.currency, amount: money(r.amount, 2), fee: money(r.fee, 2), status: r.status, idempotency_key: r.idempotency_key, account_number: maskNumber(r.account_number), account_name: r.account_name ?? null, created_at: r.created_at, updated_at: r.updated_at };
}
