import { describe, expect, it } from "vitest";
import { publicBalance, publicStatement, publicStatementEntry, statementBills } from "../rails/banking";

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

  // Monex, 25 Dec 2026: a ₦100 airtime purchase must show as one ₦100 debit, never ₦97 + ₦3.
  describe("a bill is one debit at the full price", () => {
    const KEY = "39f0622c-4ac2-4db6-89dc-ad33a38c48ea";
    const ledger = (over: Record<string, unknown> = {}, details: Record<string, unknown> = {}) => ({
      idempotency_key: KEY, kind: "vas_airtime", amount: "100.00000000", fee: "0.00000000", status: "successful", created_at: "2026-12-23T13:51:01.038Z",
      details: { beneficiary: "09053291980", fee_collection: "collected", commission: { fee: "3.00", partner_share: "1.50", platform_share: "1.50", source: "discount_collected" }, ...details }, ...over,
    });
    const collection = (amount = 3, ref = `${KEY}-fee`) => ({ _id: "c", type: "Debit", paymentServices: "Transfer", transactionCategory: "Transfer", narration: `Internal Fund Transfer|Service fee|${ref}|HASHIT APP LIMITED`, amount, runningBalance: 1900, transactionDate: "2026-12-23T13:51:00.779Z" });
    const airtime = (amount = 97) => ({ _id: "v", type: "Debit", paymentServices: "Vas", transactionCategory: "Airtime", narration: "Airtime-09053291980|090286", amount, runningBalance: 1903, transactionDate: "2026-12-23T13:50:56.841Z" });
    const deposit = { _id: "d", type: "Credit", paymentServices: "Transfer", transactionCategory: "Transfer", narration: "Deposit", amount: 2000, runningBalance: 2000, transactionDate: "2026-12-23T13:42:22.844Z" };

    it("shows ₦100 airtime as a single ₦100 debit with the right balance", () => {
      const out = publicStatement([collection(), airtime(), deposit], statementBills([ledger()]));
      expect(out.map((e) => [e.direction, e.category, e.amount, e.balance_after])).toEqual([["debit", "airtime", "100.00", "1900.00"], ["credit", "transfer", "2000.00", "2000.00"]]);
      expect(JSON.stringify(out)).not.toContain("Service fee");
    });

    it("keeps a real fee as its own line and folds only the price difference", () => {
      const bill = ledger({ kind: "vas_cable_tv", amount: "5000", fee: "50" }, { beneficiary: "7012345678", commission: { fee: "75.00", source: "discount_collected" } });
      const tv = { ...airtime(4925), transactionCategory: "Cable TV", narration: "CableTV-7012345678|x", runningBalance: 5075 };
      const out = publicStatement([{ ...collection(125), runningBalance: 4950 }, tv], statementBills([bill]));
      expect(out.map((e) => [e.amount, e.narration, e.balance_after])).toEqual([["50.00", "Service fee", "4950.00"], ["5000.00", "CableTV-7012345678|x", "5000.00"]]);
    });

    it("folds each half when the pair falls on two pages", () => {
      const bills = statementBills([ledger()]);
      expect(publicStatement([collection()], bills)).toEqual([]);
      expect(publicStatement([airtime(), deposit], bills).map((e) => e.amount)).toEqual(["100.00", "2000.00"]);
    });

    it("leaves the bank's lines alone when they do not add up to Quarter's record", () => {
      const bills = statementBills([ledger()]);
      expect(publicStatement([collection(5), airtime(), deposit], bills).map((e) => e.amount)).toEqual(["5.00", "97.00", "2000.00"]);
      expect(publicStatement([collection(), airtime(95), deposit], bills).map((e) => e.amount)).toEqual(["3.00", "95.00", "2000.00"]);
    });

    it("changes nothing without a collected difference on record", () => {
      const untouched = [["3.00"], ["97.00"], ["2000.00"]];
      for (const row of [ledger({}, { fee_collection: "owed" }), ledger({}, { funding: "wallet" }), ledger({ status: "pending" }), ledger({}, { commission: { fee: "3.00", source: "provider_reported" } }), ledger({ kind: "bank_transfer" })])
        expect(publicStatement([collection(), airtime(), deposit], statementBills([row])).map((e) => [e.amount])).toEqual(untouched);
      expect(publicStatement([collection(), airtime(), deposit]).map((e) => [e.amount])).toEqual(untouched);
    });

    it("does not fold a bill bought at another time or for another number", () => {
      const bills = statementBills([ledger()]);
      const old = { ...airtime(), transactionDate: "2026-12-23T12:00:00.000Z" }, other = { ...airtime(), narration: "Airtime-08030000000|x" };
      expect(publicStatement([old, deposit], bills)[0]?.amount).toBe("97.00");
      expect(publicStatement([other, deposit], bills)[0]?.amount).toBe("97.00");
    });

    it("names a difference collected days later for the bill it belongs to", () => {
      const late = statementBills([ledger({}, { commission_check: "recorded" })]);
      const out = publicStatement([{ ...collection(3, `${KEY}-disc-fee`), transactionDate: "2026-12-25T09:00:00.000Z" }, airtime()], late);
      expect(out.map((e) => [e.category, e.amount, e.narration])).toEqual([["airtime", "3.00", "Airtime-09053291980"], ["airtime", "97.00", "Airtime-09053291980|090286"]]);
    });

    it("leaves other service fees, such as a card fee, as they are", () => {
      const card = collection(1000, "card-monex-card-1-fee");
      expect(publicStatement([card], statementBills([ledger()]))[0]?.amount).toBe("1000.00");
    });
  });
});
