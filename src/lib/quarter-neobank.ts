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