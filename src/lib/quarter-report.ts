/**
 * What the assistant on the partner dashboard is told when it asks for a report. The page shows the report and
 * these figures ride along with the answer. A customer's details are the business's own data and the owner chose
 * (17 Dec 2026) that the assistant hears everything shown on that customer's card. Card numbers, PINs, codes and
 * identity numbers are never part of it.
 */
import type { Figures } from "./guide-bridge";
import { PERIOD_LABEL, SERVICE_LABEL, inService, type Period, type Service } from "./quarter-earnings";

type Line = { kind: string; currency: string; count: number; volume: string; commission: string; earned: string };
const kobo = (v: string) => Math.round(Number(v) * 100);
const two = (n: number) => (n / 100).toFixed(2);

/** Naira totals for a period, narrowed to one service when asked. */
export function earningsFigures(lines: readonly Line[], period: Period, service: Service | null): Figures {
  const ngn = lines.filter((l) => l.currency === "ngn" && inService(l.kind, service));
  const sum = (pick: (l: Line) => string) => two(ngn.reduce((a, l) => a + kobo(pick(l)), 0));
  return {
    screen: "earnings", period: PERIOD_LABEL[period], ...(service ? { service: SERVICE_LABEL[service] } : {}), currency: "NGN",
    earned: sum((l) => l.earned), commission: sum((l) => l.commission), volume: sum((l) => l.volume), count: ngn.reduce((a, l) => a + l.count, 0),
  };
}

type Customer = { business?: { company_name?: string | null } | null; first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; level?: number | null; identity?: { status?: string }; created_at?: string; bank_account?: { account_number?: string } | null };
const LEVEL = ["Guest", "Starter", "Verified", "Full"];
/** One customer, as their card on the Customers screen shows them. */
export function customerFigures(c: Customer, detail: { balance: { available: string; currency: string } | null; cards: readonly unknown[] } | null): Figures {
  const name = c.business?.company_name || [c.first_name, c.last_name].filter(Boolean).join(" ");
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
