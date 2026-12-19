import { describe, expect, it } from "vitest";
import { activityCursor, earnedOf, isoDate, statementLine, statementTotals } from "../rails/earnings";
import { activityCsv, inService, periodRange } from "@/lib/quarter-earnings";
import { customerFigures, earningsFigures, paymentsFigures } from "@/lib/quarter-report";
import { mailState, mailTotals, oneMailFigures } from "../rails/email-log";
import { EmailSenderInput, fromHeader, refusalReason } from "../rails/partner-email";
import { parseRequest, result } from "@/lib/guide-bridge";

describe("what a business earned on one payment", () => {
  it("counts its fee share only once the fee was collected from the customer", () => {
    // Monex, 4 Dec 2026: a ₦100 deposit recorded with a ₦0.40 share whose fee was never collected.
    expect(earnedOf({ currency: "ngn", partner_share: "0.40000000", details: { source: "webhook" } })).toEqual({ added: "0.00", commission: "0.00", earned: "0.00" });
    expect(earnedOf({ currency: "ngn", partner_share: "20", details: { fee_collection: "collected" } })).toEqual({ added: "20.00", commission: "0.00", earned: "20.00" });
  });
  it("earns nothing on a payment that is still on its way or failed, even if its fee was taken", () => {
    expect(earnedOf({ currency: "ngn", status: "pending", partner_share: "20", details: { fee_collection: "collected" } }).earned).toBe("0.00");
    expect(earnedOf({ currency: "ngn", status: "failed", partner_share: "20", details: { fee_collection: "collected", commission: { partner_share: "5", source: "provider_reported" } } }).earned).toBe("0.00");
    expect(earnedOf({ currency: "ngn", status: "successful", partner_share: "20", details: { fee_collection: "collected" } }).earned).toBe("20.00");
  });
  it("adds its share of airtime commission when it was collected or the provider reported it", () => {
    expect(earnedOf({ currency: "ngn", partner_share: "0", details: { fee_collection: "collected", commission: { partner_share: "1.50", source: "discount_collected" } } }).earned).toBe("1.50");
    expect(earnedOf({ currency: "ngn", partner_share: "0", details: { fee_collection: "none", commission: { partner_share: "1.50", source: "provider_reported" } } }).earned).toBe("1.50");
    expect(earnedOf({ currency: "ngn", partner_share: "0", details: { fee_collection: "none", commission: { partner_share: "1.50", source: "discount_collected" } } }).earned).toBe("0.00");
    // Monex's ₦100 airtime: the provider gave no discount, so there was nothing to share.
    expect(earnedOf({ currency: "ngn", partner_share: "0", details: { fee_collection: "none", commission: null } }).earned).toBe("0.00");
  });
});

describe("the statement", () => {
  const lines = [
    statementLine({ kind: "vas_airtime", currency: "ngn", tx_count: 3, volume: "300", fee_share: "0", commission_share: "4.5" }),
    statementLine({ kind: "vas_utility", currency: "ngn", tx_count: 2, volume: "10000", fee_share: "40", commission_share: "0" }),
  ];
  it("keeps the price a business added apart from commission, and adds them once", () => {
    expect(lines[0]).toMatchObject({ group: "vas_airtime:ngn", count: 3, partner_share: "0.00", commission: "4.50", earned: "4.50" });
    expect(statementTotals(lines)).toEqual([{ currency: "ngn", count: 5, volume: "10300.00", added: "40.00", commission: "4.50", earned: "44.50" }]);
  });
  it("accepts only real dates and well-formed page marks", () => {
    expect(isoDate("2026-12-01T00:00:00Z")).toBe("2026-12-01T00:00:00.000Z");
    expect(isoDate("yesterday")).toBeNull();
    expect(activityCursor("2026-12-04T21:42:30.191001+00:00|b3d46f86-ede8-44f6-9545-8f196fb07895")).toEqual({ at: "2026-12-04T21:42:30.191001+00:00", id: "b3d46f86-ede8-44f6-9545-8f196fb07895" });
    expect(activityCursor('2026-12-04T21:42:30Z",id.gt.0|x')).toBeNull();
  });
});

describe("periods, in Lagos time", () => {
  const thu = Date.parse("2026-12-17T20:00:00Z"); // Thursday 21:00 in Lagos
  it("starts the day, week (Monday) and month at Lagos midnight", () => {
    expect(periodRange("today", thu)).toEqual({ from: "2026-12-16T23:00:00.000Z" });
    expect(periodRange("this_week", thu)).toEqual({ from: "2026-12-13T23:00:00.000Z" });
    expect(periodRange("last_week", thu)).toEqual({ from: "2026-12-06T23:00:00.000Z", to: "2026-12-13T23:00:00.000Z" });
    expect(periodRange("this_month", thu)).toEqual({ from: "2026-11-30T23:00:00.000Z" });
    expect(periodRange("last_month", thu)).toEqual({ from: "2026-10-31T23:00:00.000Z", to: "2026-11-30T23:00:00.000Z" });
    expect(periodRange("all", thu)).toEqual({});
  });
  it("puts 23:30 UTC on the last day of a month into the next month", () => {
    expect(periodRange("this_month", Date.parse("2026-11-30T23:30:00Z"))).toEqual({ from: "2026-11-30T23:00:00.000Z" });
  });
});

describe("the downloaded statement", () => {
  it("writes one line per payment and never lets a cell run as a formula", () => {
    const csv = activityCsv([{ id: "=cmd()", kind: "vas_airtime", currency: "ngn", amount: "100.00", status: "successful", earned: "1.50", created_at: "2026-12-04T20:52:36.501781+00:00" }]);
    expect(csv.split("\r\n")).toEqual(["Date (UTC),Service,Amount,Currency,Status,Fee,You earned,Customer,Your customer ID,Reference", "2026-12-04 20:52:36,Airtime,100.00,NGN,successful,,1.50,,,'=cmd()", ""]);
  });
  it("filters by service", () => {
    expect(inService("vas_airtime", "airtime")).toBe(true);
    expect(inService("bank_transfer", "airtime")).toBe(false);
    expect(inService("bank_transfer", null)).toBe(true);
  });
});

describe("what the assistant is told about a report", () => {
  it("adds up naira for the period, narrowed to a service when asked", () => {
    const lines = [{ kind: "vas_airtime", currency: "ngn", count: 3, volume: "300.00", commission: "4.50", earned: "4.50" }, { kind: "vas_utility", currency: "ngn", count: 2, volume: "10000.00", commission: "0.00", earned: "40.00" }, { kind: "usd_deposit", currency: "usd", count: 1, volume: "50.00", commission: "0.00", earned: "0.00" }];
    expect(earningsFigures(lines, "this_week", null)).toEqual({ screen: "earnings", period: "This week", currency: "NGN", earned: "44.50", commission: "4.50", volume: "10300.00", count: 5 });
    expect(earningsFigures(lines, "all", "airtime")).toMatchObject({ service: "Airtime", earned: "4.50", count: 3 });
  });
  it("carries what the customer's card shows, and the answer keeps it", () => {
    const f = customerFigures({ first_name: "Chijioke", last_name: "Ugwu", email: "c@example.com", phone: "+2348100000000", level: 1, identity: { status: "pending" }, created_at: "2026-12-02T13:51:44Z", bank_account: { account_number: "5018968664" } }, { balance: { available: "1250.50", currency: "ngn" }, cards: [{}] });
    expect(f).toEqual({ screen: "customers", matches: 1, customer_name: "Chijioke Ugwu", email: "c@example.com", phone: "+2348100000000", level: "Level 1, Starter", identity: "pending", joined: "2026-12-02", account_number: "5018968664", balance: "1250.50", currency: "NGN", cards: 1 });
    expect(result("partner_dashboard", { requestId: "ca_m3x9k2ab", tool: "partner_report" }, "shown", {}, f)).toMatchObject({ status: "completed", customer_name: "Chijioke Ugwu", balance: "1250.50", account_number: "5018968664" });
  });
  it("reads a report request and refuses a report that does not exist", () => {
    const ask = (parameters: unknown) => ({ type: "quarter:action", tool: "partner_report", request_id: "ca_m3x9k2ab", parameters });
    expect(parseRequest(ask({ report: "earnings", period: "This_Week", service: "airtime", download: true }), "partner_dashboard")).toMatchObject({ ok: true, request: { params: { report: "earnings", period: "this_week", service: "airtime", download: "yes" } } });
    expect(parseRequest(ask({ report: "customer", query: "Chijioke" }), "partner_dashboard")).toMatchObject({ ok: true, request: { params: { report: "customer", query: "Chijioke" } } });
    expect(parseRequest(ask({ report: "payroll" }), "partner_dashboard")).toMatchObject({ ok: false, reason: "invalid_request" });
    expect(parseRequest(ask({ report: "earnings" }), "customer_bank")).toMatchObject({ ok: false, reason: "wrong_surface" });
  });
});

describe("a business's own email sender", () => {
  it("accepts an address and a Resend key, and nothing shaped otherwise", () => {
    expect(EmailSenderInput.safeParse({ from: " Hello@Monex.ng ", key: "re_abcdefghijklmnop1234" }).data).toEqual({ from: "hello@monex.ng", key: "re_abcdefghijklmnop1234" });
    expect(EmailSenderInput.safeParse({ from: "hello@monex.ng" }).success).toBe(true);
    expect(EmailSenderInput.safeParse({ from: "hello@monex.ng", key: "sk_live_123" }).success).toBe(false);
    expect(EmailSenderInput.safeParse({ from: "Monex <a@b.co>, x@y.co" }).success).toBe(false);
  });
  it("builds a sender line that cannot carry a second address, and explains a refusal without quoting it", () => {
    expect(fromHeader("Monex <evil@x.co>", "hello@monex.ng")).toBe("Monex evilx.co <hello@monex.ng>");
    expect(refusalReason(403, { message: "The monex.ng domain is not verified." })).toContain("not verified that address's domain");
    expect(refusalReason(401, { message: "API key is invalid" })).toContain("did not accept that key");
  });
});

describe("what Custard AI asked for on 17 Dec: months, services, one customer's payments, email", () => {
  const ask = (parameters: unknown) => parseRequest({ type: "quarter:action", tool: "partner_report", request_id: "xa_m3x9k2ab", from: "executive", parameters }, "partner_dashboard");
  it("reads a named month from its first day to the next month's, Lagos time", () => {
    expect(periodRange("2026-11")).toEqual({ from: "2026-10-31T23:00:00.000Z", to: "2026-11-30T23:00:00.000Z" });
    expect(ask({ report: "earnings", month: "2026-11", breakdown: "service" })).toMatchObject({ ok: true, request: { params: { report: "earnings", month: "2026-11", breakdown: "service" } } });
    expect(ask({ report: "earnings", month: "2026-13" }).ok).toBe(false);
    expect(ask({ report: "email", query: "joe@example.com" })).toMatchObject({ ok: true });
  });
  it("tells what each service earned, in naira, and which earned most", () => {
    const lines = [
      { kind: "vas_airtime", currency: "ngn", count: 3, volume: "300.00", commission: "4.50", earned: "4.50" },
      { kind: "bank_transfer", currency: "ngn", count: 2, volume: "10000.00", commission: "0.00", earned: "40.00" },
    ];
    expect(earningsFigures(lines, "2026-11", null, true)).toMatchObject({ period: "November 2026", currency: "NGN", earned: "44.50", breakdown: "service", airtime: "4.50", transfers: "40.00", tv: "0.00", top_service: "Transfers" });
    expect(earningsFigures(lines, "this_week", null)).not.toHaveProperty("airtime");
  });
  it("sums only one customer's payments that went through, and says how the latest ended", () => {
    const row = (status: string, amount: string, at: string) => ({ id: at, kind: "bank_transfer", currency: "ngn", amount, status, earned: "0.00", created_at: at });
    expect(paymentsFigures("Chijioke Ugwu", [row("failed", "500", "2026-12-17T10:05:00Z"), row("successful", "100.00", "2026-12-04T09:00:00Z")], false, "this_month"))
      .toEqual({ screen: "customers", matches: 1, customer_name: "Chijioke Ugwu", period: "This month", currency: "NGN", count: 2, volume: "100.00", last_payment: "Transfer", last_status: "failed", last_amount: "500.00 NGN", last_at: "2026-12-17 10:05 UTC" });
  });
  it("never calls an email sent when the sender held it back", () => {
    // 17 Dec 2026: nine codes were queued and then held back because emails were switched off.
    expect(mailState({ sender: "quarter", accepted: true }, "dlq")).toBe("failed");
    expect(mailState({ sender: "quarter", accepted: true }, "pending")).toBe("waiting");
    expect(mailState({ sender: "quarter", accepted: false }, null)).toBe("failed");
    expect(mailState({ sender: "own", accepted: true }, "delivered")).toBe("delivered");
    expect(mailTotals(["sent", "delivered", "failed", "bounced"], "This month", "quarter", false)).toMatchObject({ count: 4, sent: 2, failed: 1, bounced: 1, delivery_rate: "50%" });
    const one = oneMailFigures("joe@example.com", { kind: "sign_in", sender: "quarter", accepted: true, provider_id: "m1", created_at: "2026-12-17T16:58:38.75Z" }, "failed");
    expect(one).toEqual({ screen: "email", matches: 1, email: "joe@example.com", last_email: "sign-in code", email_status: "failed", sent_at: "2026-12-17 16:58 UTC", sender: "quarter" });
    // Every field survives the list of figures allowed to leave the page.
    expect(result("partner_dashboard", { requestId: "ca_m3x9k2ab", tool: "partner_report" }, "shown", {}, one)).toMatchObject({ status: "completed", email_status: "failed", last_email: "sign-in code" });
  });
});
