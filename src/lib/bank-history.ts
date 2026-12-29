/** A customer's payment history and receipts: paging size, search and the words a receipt carries. Pure. */

/** How many payments one page of history holds. */
export const HISTORY_PAGE = 30;
export type HistoryKind = "all" | "in" | "out";
export type HistoryLine = { direction: "credit" | "debit"; amount: string; narration: string; at: string | null; type?: string; reference?: string; balance_after?: string; reversal?: true };

const plain = (v: string) => v.toLowerCase().replace(/[₦,]/g, "").replace(/\s+/g, " ").trim();

/** The payments that match: money in or out, and every word typed (a name, an amount, a reference, a type). */
export function filterLines<T extends HistoryLine>(lines: T[], kind: HistoryKind, query: string): T[] {
  const words = plain(query).split(" ").filter(Boolean);
  return lines.filter((l) => {
    if (kind === "in" && l.direction !== "credit") return false;
    if (kind === "out" && l.direction !== "debit") return false;
    if (!words.length) return true;
    const whole = String(Number(l.amount));
    const hay = plain(`${l.narration} ${l.type ?? ""} ${l.reference ?? ""} ${l.amount} ${whole}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Date and time as a customer in Nigeria reads it; empty when the bank gave none. */
export const lagosMoment = (iso: string | null) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "";
};
const naira = (v: string | number) => `₦${Number(v).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export type ReceiptFacts = { business: string; amount: string; credit: boolean; status: string; rows: [string, string][] };
/** What a receipt says about one payment. It never adds anything the payment's own details screen does not show. */
export function receiptFacts(line: HistoryLine, business: string | null): ReceiptFacts {
  const credit = line.direction === "credit", when = lagosMoment(line.at);
  return {
    business: business?.trim() || "Receipt", amount: `${credit ? "+" : "−"}${naira(line.amount)}`, credit,
    status: line.reversal ? "Reversed" : credit ? "Received" : "Completed",
    rows: [
      ["Description", line.narration], ...(when ? [["Date and time", when] as [string, string]] : []), ["Type", line.type ?? (credit ? "Money in" : "Money out")],
      ...(line.reference ? [["Reference", line.reference] as [string, string]] : []),
    ],
  };
}
/** The same receipt as plain words, for a share sheet that takes no picture. */
export function receiptText(f: ReceiptFacts): string {
  return [`${f.business} receipt`, `${f.amount} · ${f.status}`, ...f.rows.map(([k, v]) => `${k}: ${v}`)].join("\n");
}
