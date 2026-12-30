/**
 * What the assistant on the partner dashboard is told when it asks for a report. The page shows the report and
 * these figures ride along with the answer. A customer's details are the business's own data and the owner chose
 * (17 Dec 2026) that the assistant hears everything shown on that customer's card. Card numbers, PINs, codes and
 * identity numbers are never part of it.
 */
import type { Figures } from "./guide-bridge";
import type { RewardsDesk } from "./quarter-rewards";
import { SERVICES, SERVICE_LABEL, inService, kindName, whenLabel, type ActivityRow, type Service, type When } from "./quarter-earnings";

type Line = { kind: string; currency: string; count: number; volume: string; commission: string; earned: string };
const kobo = (v: string) => Math.round(Number(v) * 100);
const two = (n: number) => (n / 100).toFixed(2);

/**
 * Naira totals for a period, narrowed to one service when asked. Every amount is in naira with two decimals, never
 * kobo. With `byService`, what each service earned rides along (in a breakdown, `cards` is what cards earned).
 */
export function earningsFigures(lines: readonly Line[], period: When, service: Service | null, byService = false): Figures {
  const all = lines.filter((l) => l.currency === "ngn"), ngn = all.filter((l) => inService(l.kind, service));
  const sum = (pick: (l: Line) => string) => two(ngn.reduce((a, l) => a + kobo(pick(l)), 0));
  const each = (Object.keys(SERVICES) as Service[]).map((s) => [s, all.filter((l) => inService(l.kind, s)).reduce((a, l) => a + kobo(l.earned), 0)] as const);
  const top = each.reduce<(typeof each)[number] | null>((best, e) => (e[1] > (best?.[1] ?? 0) ? e : best), null);
  return {
    screen: "earnings", period: whenLabel(period), ...(service ? { service: SERVICE_LABEL[service] } : {}), currency: "NGN",
    earned: sum((l) => l.earned), commission: sum((l) => l.commission), volume: sum((l) => l.volume), count: ngn.reduce((a, l) => a + l.count, 0),
    ...(byService && !service ? { breakdown: "service", ...Object.fromEntries(each.map(([s, v]) => [s, two(v)])), ...(top ? { top_service: SERVICE_LABEL[top[0]] } : {}) } : {}),
  };
}

/** One customer's payments in a period, newest first: how many, how much went through, and how the latest one ended. */
export function paymentsFigures(name: string, rows: readonly ActivityRow[], more: boolean, period: When): Figures {
  const done = rows.filter((r) => r.currency === "ngn" && r.status === "successful"), last = rows[0];
  return {
    screen: "customers", matches: 1, ...(name ? { customer_name: name } : {}), period: whenLabel(period), currency: "NGN",
    count: rows.length, volume: two(done.reduce((a, r) => a + kobo(r.amount), 0)), ...(more ? { more: "yes" } : {}),
    ...(last ? { last_payment: kindName(last.kind), last_status: last.status, ...(last.currency === "ngn" ? { last_amount: `${two(kobo(last.amount))} NGN` } : {}), last_at: `${last.created_at.slice(0, 16).replace("T", " ")} UTC` } : {}),
  };
}

export type Customer = { business?: { company_name?: string | null } | null; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; level?: number | null; identity?: { status?: string }; created_at?: string; bank_account?: { account_number?: string } | null };
const LEVEL = ["Guest", "Starter", "Verified", "Full"];
export const customerName = (c: Customer): string => c.business?.company_name || [c.first_name, c.last_name].filter(Boolean).join(" ");
/** One customer, as their card on the Customers screen shows them. */
export function customerFigures(c: Customer, detail: { balance: { available: string; currency: string } | null; cards: readonly unknown[] } | null): Figures {
  const name = customerName(c);
  return {
    screen: "customers", matches: 1,
    ...(name ? { customer_name: name } : {}), ...(c.email ? { email: c.email } : {}), ...(c.phone ? { phone: c.phone } : {}),
    ...(typeof c.level === "number" ? { level: `Level ${c.level}, ${LEVEL[c.level] ?? ""}`.replace(/, $/, "") } : {}),
    ...(c.identity?.status ? { identity: c.identity.status } : {}), ...(c.created_at ? { joined: c.created_at.slice(0, 10) } : {}),
    ...(c.bank_account?.account_number ? { account_number: c.bank_account.account_number } : {}),
    ...(detail?.balance ? { balance: detail.balance.available, currency: detail.balance.currency.toUpperCase() } : {}),
    ...(detail ? { cards: detail.cards.length } : {}),
  };
}

/** A business's rewards as its Rewards screen shows them: the pool, what was given, and which switches are on. Naira as text. */
export function rewardsFigures(d: Pick<RewardsDesk, "program" | "pool" | "stats" | "promos" | "low">): Figures {
  return {
    screen: "rewards", currency: "NGN", pool: d.pool.balance, given: d.pool.given, ...(d.low ? { pool_low: "yes" } : {}),
    cashback: d.program.cashback.on ? "on" : "off", cashback_given: d.stats.cashback,
    referrals: d.program.referral.on ? "on" : "off", referral_given: d.stats.referral, invited: d.stats.invited, joined: d.stats.joined,
    promo_given: d.stats.promo, promo_codes: d.promos.length,
  };
}
