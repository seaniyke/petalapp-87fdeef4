/**
 * Quarter's credit emails to a business owner: the receipt for a paid top-up and the low / used-up notices.
 * Each is one email per event (keys in credit-alert.ts, checked against Quarter's send record before sending),
 * and a failure here never fails the top-up or the charge it follows.
 */
import * as React from "react";
import { render } from "@react-email/components";
import { creditsForPurchase, creditsFromUsd, showCredits } from "@/lib/credit-units";
import { creditNoticeSubject, creditReceiptSubject, QuarterCreditNoticeEmail, QuarterCreditReceiptEmail } from "@/lib/email-templates/quarter-credit";
import { creditLevel, creditNoticeKey, creditReceiptKey, lagosDate, nairaText, noticeDue, noticeFigures, receiptReference, type CreditLevel } from "./credit-alert";
import { ownerAddress } from "./owner-email.server";

const creditUrl = () => `${(process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "")}/dashboard/credit`;

/** A failed send is left alone this long before it is tried again, so an outage never slows every charge that follows. */
const RETRY_AFTER_MS = 10 * 60_000;

/** True when this email needs no send now: Quarter's send record holds it as sent, or a failed attempt is only minutes old. */
export async function sent(sb: any, reference: string): Promise<boolean> {
  const { data, error } = await sb.from("quarter_email_messages").select("status, updated_at").eq("reference", reference).maybeSingle();
  if (error) throw new Error("send_record_unavailable");
  if (!data) return false;
  if (data.status !== "failed") return true;
  const at = Date.parse(String(data.updated_at ?? ""));
  return Number.isFinite(at) && Date.now() - at < RETRY_AFTER_MS;
}

export async function deliver(to: string, partnerId: string, reference: string, subject: string, element: React.ReactElement, kind: "billing" | "account" = "billing", attachments?: { filename: string; content: string }[]): Promise<boolean> {
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  const { sendQuarterEmail } = await import("./quarter-resend.server");
  const result = await sendQuarterEmail({ to, subject, html, text, reference, kind, partnerId, ...(attachments?.length ? { attachments } : {}) });
  if (!result.ok) console.warn("quarter email not sent", kind, result.code);
  return result.ok;
}

/** The receipt for one paid top-up (`rails_credit_topups` row with status "paid"). */
export async function emailCreditReceipt(sb: any, row: any): Promise<boolean> {
  try {
    if (row?.status !== "paid" || !row.id || !row.partner_id) return false;
    const reference = creditReceiptKey(String(row.id)), partnerId = String(row.partner_id);
    if (await sent(sb, reference)) return false;
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return false;
    const { data: balance, error } = await sb.rpc("rails_partner_credit_balance", { p_partner: partnerId });
    if (error) return false;
    const data = {
      businessName: owner.name, credits: showCredits(creditsForPurchase(Number(row.amount_usd ?? 0))), paid: nairaText(row.paid_amount ?? row.amount_ngn),
      balance: `${Number(balance) < 0 ? "-" : ""}${showCredits(creditsFromUsd(balance))}`, date: lagosDate(row.paid_at), reference: receiptReference(String(row.id)), url: creditUrl(),
    };
    return await deliver(owner.to, partnerId, reference, creditReceiptSubject(data), React.createElement(QuarterCreditReceiptEmail, data));
  } catch (e) { console.warn("quarter credit receipt failed", e instanceof Error ? e.message : "unknown"); return false; }
}

/** After credit was used: sends the low or used-up notice when the balance calls for one and this dip has not had it. */
export async function emailCreditNotice(sb: any, partnerId: string): Promise<CreditLevel | null> {
  try {
    const { data: balance, error } = await sb.rpc("rails_partner_credit_balance", { p_partner: partnerId });
    const level = error ? null : creditLevel(balance);
    if (!level) return null;
    const { data: added, error: readError } = await sb.from("rails_partner_credits").select("id").eq("partner_id", partnerId).gt("amount_usd", 0)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1);
    if (readError) return null;
    const dip = String(added?.[0]?.id ?? "start");
    const [low, out] = await Promise.all([sent(sb, creditNoticeKey("low", partnerId, dip)), sent(sb, creditNoticeKey("out", partnerId, dip))]);
    if (!noticeDue(level, { low, out })) return null;
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return null;
    // Another charge may have sent "used up" while this one was being prepared; "low" never follows it.
    if (level === "low" && await sent(sb, creditNoticeKey("out", partnerId, dip))) return null;
    const data = { businessName: owner.name, level, ...noticeFigures(balance), url: creditUrl() };
    const ok = await deliver(owner.to, partnerId, creditNoticeKey(level, partnerId, dip), creditNoticeSubject(data), React.createElement(QuarterCreditNoticeEmail, data));
    return ok ? level : null;
  } catch (e) { console.warn("quarter credit notice failed", e instanceof Error ? e.message : "unknown"); return null; }
}
