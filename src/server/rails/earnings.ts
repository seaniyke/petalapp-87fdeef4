/**
 * What a business has earned, by the one rule its cash-out balance uses (`rails_partner_wallet` in the database):
 * its share of a fee counts once that fee was really collected from the customer, and its share of a provider's
 * commission counts once collected or once the provider reported it. Statements, activity lines and the balance
 * all follow this, so they can never disagree.
 */
import { decimalsFor, fromUnits, toUnits } from "./economics";

const MONEY = /^\d+(\.\d+)?$/;
const units = (v: unknown) => (MONEY.test(String(v ?? "")) ? toUnits(String(v)) : 0n);

/** One payment's earnings for the business: the price it added, its commission share, and the two together. */
export function earnedOf(row: { currency?: unknown; partner_share?: unknown; status?: unknown; details?: any }) {
  const d = decimalsFor(String(row.currency ?? "ngn"));
  // Only a payment that went through earns; one still on its way or failed earns nothing, as in the balance.
  if (row.status !== undefined && row.status !== "successful") return { added: fromUnits(0n, d), commission: fromUnits(0n, d), earned: fromUnits(0n, d) };
  const collected = row.details?.fee_collection === "collected";
  const c = row.details?.commission;
  const added = collected ? units(row.partner_share) : 0n;
  const commission = c && MONEY.test(String(c.partner_share ?? "")) && (collected || c.source === "provider_reported") ? units(c.partner_share) : 0n;
  return { added: fromUnits(added, d), commission: fromUnits(commission, d), earned: fromUnits(added + commission, d) };
}

/** A line of the statement, from one row of `rails_partner_earnings`. */
export function statementLine(r: any) {
  const currency = String(r.currency ?? "ngn"), d = decimalsFor(currency);
  const added = units(r.fee_share), commission = units(r.commission_share);
  return {
    group: `${r.kind}:${currency}`, kind: String(r.kind), currency, count: Number(r.tx_count ?? 0), volume: fromUnits(units(r.volume), d),
    /** The business's share of collected fees (kept under its old name for existing integrations). */
    partner_share: fromUnits(added, d), commission: fromUnits(commission, d), earned: fromUnits(added + commission, d),
  };
}

/** Totals per currency across statement lines. */
export function statementTotals(lines: ReturnType<typeof statementLine>[]) {
  const acc = new Map<string, { count: number; volume: bigint; added: bigint; commission: bigint }>();
  for (const l of lines) {
    const a = acc.get(l.currency) ?? { count: 0, volume: 0n, added: 0n, commission: 0n };
    a.count += l.count; a.volume += toUnits(l.volume); a.added += toUnits(l.partner_share); a.commission += toUnits(l.commission);
    acc.set(l.currency, a);
  }
  return [...acc.entries()].map(([currency, a]) => {
    const d = decimalsFor(currency);
    return { currency, count: a.count, volume: fromUnits(a.volume, d), added: fromUnits(a.added, d), commission: fromUnits(a.commission, d), earned: fromUnits(a.added + a.commission, d) };
  });
}

/**
 * A line of the owner's totals, from one row of `rails_admin_statement`: settled payments only, with what the
 * business has earned by the same rule as its balance, and payments still on their way kept apart under `pending`.
 */
export function adminStatementLine(r: any) {
  const currency = String(r.currency ?? "ngn"), d = decimalsFor(currency), m = (v: unknown) => fromUnits(units(v), d);
  const added = units(r.partner_fee_share), commission = units(r.partner_commission);
  return {
    group: `${r.partner_id}:${currency}`, currency, count: Number(r.tx_count ?? 0), fee: m(r.fee), platform_share: m(r.platform_share),
    /** Earned by the business: its share of collected fees plus its commission. */
    partner_share: fromUnits(added + commission, d), partner_added: fromUnits(added, d), partner_commission: fromUnits(commission, d),
    /** Its share of fees on settled payments that were not yet collected from the customer: not earned yet. */
    partner_not_collected: m(r.partner_not_collected),
    pending: { count: Number(r.pending_count ?? 0), fee: m(r.pending_fee), partner_share: m(r.pending_partner_share), platform_share: m(r.pending_platform_share) },
  };
}

/** A date sent by a caller, as the database wants it; null when it is not a date. */
export function isoDate(v: string | null): string | null {
  if (!v || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
const CURSOR = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d))\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
/** Where the next page of activity starts: the time and id of the last line shown. */
export function activityCursor(v: string | null): { at: string; id: string } | null {
  const m = v ? CURSOR.exec(v) : null;
  return m ? { at: m[1]!, id: m[2]! } : null;
}
