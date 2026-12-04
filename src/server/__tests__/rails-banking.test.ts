import { describe, expect, it } from "vitest";
import { publicBalance, publicStatementEntry } from "../rails/banking";

describe("Rails customer banking views", () => {
  it("available balance excludes held (lien) funds and hides identity numbers", () => {
    const b = publicBalance({ accountBalance: 4975, bookBalance: 4975, lienBalance: 1000, currencyCode: "NGN", accountNumber: "5018968664", bvn: "222", status: "Active" });
    expect(b.available_balance).toBe("3975.00");
    expect(b.ledger_balance).toBe("4975.00");
    expect(JSON.stringify(b)).not.toContain("222");
  });

  it("maps an inward transfer and its fee as credit then debit", () => {
    const credit = publicStatementEntry({ _id: "a", type: "Credit", transactionCategory: "Transfer", amount: 5000, runningBalance: 5000, account: { bvn: "222" } });
    const fee = publicStatementEntry({ _id: "b", type: "Debit", transactionCategory: "Fees", amount: 25, runningBalance: 4975 });
    expect([credit.direction, credit.amount, credit.balance_after]).toEqual(["credit", "5000.00", "5000.00"]);
    expect([fee.direction, fee.category, fee.balance_after]).toEqual(["debit", "fees", "4975.00"]);
    expect(JSON.stringify(credit)).not.toContain("222");
  });
});
