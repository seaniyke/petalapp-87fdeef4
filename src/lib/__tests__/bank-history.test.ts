import { describe, expect, it } from "vitest";
import { filterLines, receiptFacts, receiptText, type HistoryLine } from "../bank-history";

const lines: HistoryLine[] = [
  { direction: "credit", amount: "5000.00", narration: "From Ada Okafor", at: "2026-12-16T10:00:00Z", type: "Money in", reference: "REF-AAA-1" },
  { direction: "debit", amount: "1250.50", narration: "To Chidi Eze", at: "2026-12-17T10:00:00Z", type: "Money out", reference: "REF-BBB-2" },
  { direction: "debit", amount: "500.00", narration: "Airtime-08031234567", at: null, type: "Airtime" },
];

describe("searching a customer's payment history", () => {
  it("shows money in or money out only", () => {
    expect(filterLines(lines, "in", "")).toHaveLength(1);
    expect(filterLines(lines, "out", "")).toHaveLength(2);
    expect(filterLines(lines, "all", "  ")).toHaveLength(3);
  });
  it("finds a payment by name, amount as typed, reference or type, and needs every word", () => {
    expect(filterLines(lines, "all", "chidi")).toEqual([lines[1]]);
    expect(filterLines(lines, "all", "₦5,000")).toEqual([lines[0]]);
    expect(filterLines(lines, "all", "1250.50")).toEqual([lines[1]]);
    expect(filterLines(lines, "all", "ref-bbb")).toEqual([lines[1]]);
    expect(filterLines(lines, "all", "airtime")).toEqual([lines[2]]);
    expect(filterLines(lines, "all", "ada chidi")).toEqual([]);
    expect(filterLines(lines, "in", "chidi")).toEqual([]);
  });
});

describe("what a receipt says", () => {
  it("carries the business, the signed amount, the result and the payment's own details", () => {
    const f = receiptFacts(lines[1]!, "Monex");
    expect(f).toMatchObject({ business: "Monex", amount: "−₦1,250.50", credit: false, status: "Completed" });
    expect(f.rows).toEqual([["Description", "To Chidi Eze"], ["Date and time", "17 Dec 2026, 11:00"], ["Type", "Money out"], ["Reference", "REF-BBB-2"]]);
    expect(receiptText(f)).toContain("Reference: REF-BBB-2");
  });
  it("never shows the balance, and leaves out a reference or time it was not given", () => {
    const f = receiptFacts({ ...lines[2]!, balance_after: "99999.00" }, null);
    expect(JSON.stringify(f)).not.toContain("99999");
    expect(f.rows.map((r) => r[0])).toEqual(["Description", "Type"]);
    expect(receiptFacts({ ...lines[0]!, reversal: true }, "Monex").status).toBe("Reversed");
  });
});
