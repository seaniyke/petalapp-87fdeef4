/**
 * Digital Bank / Neobank pure rules: saved recipients ("Send again") and monthly spending breakdown.
 * No I/O — shared by the customer app, server actions, practice mode and tests.
 */
import { z } from "zod";
import type { HistoryLine } from "./bank-history";

export type Beneficiary = {
  id: string;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  last_sent_at: string;
};

export const BeneficiaryRemoveInput = z.object({ id: z.string().uuid() }).strict();

/** Whether someone's own words describe a digital bank / neobank. */
export const wantsNeobank = (text: string): boolean =>
  /\b(neo\s?bank|digital bank|banking app|financial app|everyday banking|personal banking|super\s?app)\b/i.test(text);

export type SpendCategory = "transfers" | "bills" | "cards" | "crypto" | "savings" | "other";
export const SPEND_LABELS: Record<SpendCategory, string> = {
  transfers: "Transfers",
  bills: "Bills & airtime",
  cards: "Card spending",
  crypto: "Crypto & abroad",
  savings: "Thrift & savings",
  other: "Other",
};

/** Categorize one outgoing payment from its type and description. Pure and deterministic. */
export function categorizeLine(line: Pick<HistoryLine, "narration" | "type">): SpendCategory {
  const hay = `${line.type ?? ""} ${line.narration}`.toLowerCase();
  if (/\b(airtime|data|tv|dstv|gotv|startimes|electric|power|meter|utility|bill|mtn|airtel|glo|9mobile)\b/.test(hay)) return "bills";
  if (/\b(card|pos|atm|virtual card|naira card|dollar card|mastercard|verve|visa)\b/.test(hay)) return "cards";
  if (/\b(crypto|usdt|usdc|btc|eth|swap|abroad|remit|dollar)\b/.test(hay)) return "crypto";
  if (/\b(thrift|ajo|esusu|akawo|group|saving|vault|lockbox)\b/.test(hay)) return "savings";
  // A transfer's own description is "To <name>": it counts as a transfer whether or not its type was kept.
  if (/\b(transfer|sent to|nip|payout|bank)\b/.test(hay) || /^\s*to\s+\S/i.test(line.narration)) return "transfers";
  return "other";
}

/** YYYY-MM in Africa/Lagos (UTC+1), or null for missing/invalid dates. */
export function lagosMonthKey(iso: string | null): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t + 3_600_000).toISOString().slice(0, 7) : null;
}

export type CategorySlice = { key: SpendCategory; label: string; amount: number; count: number; pct: number };
export type SpendingSummary = {
  monthKey: string;
  monthLabel: string;
  moneyIn: number;
  moneyOut: number;
  net: number;
  count: number;
  categories: CategorySlice[];
};

const cents = (n: number) => Math.round(n * 100) / 100;

/** Monthly inflow, outflow and category breakdown for the current Lagos month. */
export function summarizeSpending(lines: readonly HistoryLine[], nowMs: number): SpendingSummary {
  const lagosNow = new Date(nowMs + 3_600_000);
  const monthKey = lagosNow.toISOString().slice(0, 7);
  const monthLabel = new Date(nowMs).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "Africa/Lagos" });
  let moneyIn = 0;
  let moneyOut = 0;
  let count = 0;
  const buckets: Record<SpendCategory, { amount: number; count: number }> = {
    transfers: { amount: 0, count: 0 },
    bills: { amount: 0, count: 0 },
    cards: { amount: 0, count: 0 },
    crypto: { amount: 0, count: 0 },
    savings: { amount: 0, count: 0 },
    other: { amount: 0, count: 0 },
  };

  for (const l of lines) {
    if (lagosMonthKey(l.at) !== monthKey) continue;
    const amt = Number(l.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    count += 1;
    if (l.direction === "credit") {
      moneyIn += amt;
    } else {
      moneyOut += amt;
      const cat = categorizeLine(l);
      buckets[cat].amount += amt;
      buckets[cat].count += 1;
    }
  }

  moneyIn = cents(moneyIn);
  moneyOut = cents(moneyOut);
  const categories: CategorySlice[] = (Object.keys(buckets) as SpendCategory[])
    .filter((k) => buckets[k].count > 0)
    .map((k) => ({
      key: k,
      label: SPEND_LABELS[k],
      amount: cents(buckets[k].amount),
      count: buckets[k].count,
      pct: moneyOut > 0 ? Math.max(1, Math.round((buckets[k].amount / moneyOut) * 100)) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return { monthKey, monthLabel, moneyIn, moneyOut, net: cents(moneyIn - moneyOut), count, categories };
}

/** Statement lines a year in review reads at most. Beyond this the answer says it is not the whole year. */
export const YEAR_LINES = 500;
export type YearReview = {
  ok: true; year: number; /** False when the year had more payments than were read: the figures then cover the latest ones only. */ complete: boolean;
  payments: number; money_in: string; money_out: string;
  months: Array<{ month: string; money_in: string; money_out: string }>;
  busiest_month: string | null;
  top: { label: string; amount: string; count: number } | null;
  biggest: { amount: string; narration: string; at: string | null } | null;
};
/** The Lagos year a review is for: this year, or the one before when asked. */
export function reviewYear(lastYear: boolean, nowMs: number): number {
  return new Date(nowMs + 3_600_000).getUTCFullYear() - (lastYear ? 1 : 0);
}
/** One year of a customer's own payments in a few figures. Only what is in `lines` is counted; nothing is estimated. */
export function yearReview(lines: readonly HistoryLine[], year: number, complete: boolean): YearReview {
  const months = new Map<string, { in: number; out: number; n: number }>();
  const spent = new Map<SpendCategory, { amount: number; count: number }>();
  let moneyIn = 0, moneyOut = 0, payments = 0, biggest: YearReview["biggest"] = null, most = 0;
  for (const l of lines) {
    const key = lagosMonthKey(l.at), amt = Number(l.amount);
    if (!key || !key.startsWith(`${year}-`) || !Number.isFinite(amt) || amt <= 0) continue;
    payments += 1;
    const m = months.get(key) ?? { in: 0, out: 0, n: 0 };
    m.n += 1;
    if (l.direction === "credit") { moneyIn += amt; m.in += amt; }
    else {
      moneyOut += amt; m.out += amt;
      const cat = categorizeLine(l), c = spent.get(cat) ?? { amount: 0, count: 0 };
      spent.set(cat, { amount: c.amount + amt, count: c.count + 1 });
      if (amt > most) { most = amt; biggest = { amount: amt.toFixed(2), narration: l.narration.slice(0, 80), at: l.at }; }
    }
    months.set(key, m);
  }
  const ordered = [...months.entries()].sort((x, y) => x[0].localeCompare(y[0]));
  const busiest = ordered.reduce<[string, number] | null>((best, [k, v]) => (!best || v.n > best[1] ? [k, v.n] : best), null);
  const top = [...spent.entries()].sort((x, y) => y[1].amount - x[1].amount)[0];
  return {
    ok: true, year, complete, payments, money_in: cents(moneyIn).toFixed(2), money_out: cents(moneyOut).toFixed(2),
    months: ordered.map(([month, v]) => ({ month, money_in: cents(v.in).toFixed(2), money_out: cents(v.out).toFixed(2) })),
    busiest_month: busiest ? busiest[0] : null,
    top: top ? { label: SPEND_LABELS[top[0]], amount: cents(top[1].amount).toFixed(2), count: top[1].count } : null,
    biggest,
  };
}

/** Initials for a recipient avatar, e.g. "Chidi Eze" -> "CE". */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.length === 1 ? parts[0]!.slice(0, 2).toUpperCase() : `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

/** Starter saved recipients in practice mode so owners can try one-tap repeat transfers immediately. */
export function practiceBeneficiaries(now: string): Beneficiary[] {
  return [
    { id: "00000000-0000-4000-8000-000000000001", bank_code: "000013", bank_name: "GTBank", account_number: "0123456789", account_name: "Chidi Eze", last_sent_at: now },
    { id: "00000000-0000-4000-8000-000000000002", bank_code: "000014", bank_name: "Access Bank", account_number: "0987654321", account_name: "Bisi Adeyemi", last_sent_at: now },
  ];
}