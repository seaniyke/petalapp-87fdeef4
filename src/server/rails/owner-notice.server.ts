/**
 * Quarter's account emails to a business owner: own address is live, a cash-out was sent, a key was created or
 * switched off, and the monthly statement. Each is one email per event (keys in owner-notice.ts, checked against
 * Quarter's send record before sending), and a failure here never fails or undoes the action it follows.
 */
import * as React from "react";
import { kindName } from "@/lib/quarter-earnings";
import { addressLiveSubject, cashOutSubject, keyChangeSubject, QuarterAddressLiveEmail, QuarterCashOutEmail, QuarterKeyEmail, QuarterStatementEmail, statementSubject } from "@/lib/email-templates/quarter-account";
import { lagosDate, nairaText, receiptReference } from "./credit-alert";
import { deliver, sent } from "./credit-email.server";
import { statementLine } from "./earnings";
import { addressLiveKey, cashOutKey, keyChangeKey, statementDue, statementFigures, statementKey, statementMonth } from "./owner-notice";
import { ownerAddress } from "./owner-email.server";
import { maskNumber } from "./partner-wallet";

const dashboard = (path: string) => `${(process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "")}/dashboard${path}`;
const quiet = (what: string, e: unknown) => console.warn(`quarter ${what} email failed`, e instanceof Error ? e.message : "unknown");

/** The business's own address has just started serving. */
export async function emailAddressLive(sb: any, partnerId: string, host: string): Promise<boolean> {
  try {
    const reference = addressLiveKey(partnerId, host);
    if (await sent(sb, reference)) return false;
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return false;
    const data = { businessName: owner.name, host, url: `https://${host}` };
    return await deliver(owner.to, partnerId, reference, addressLiveSubject(data), React.createElement(QuarterAddressLiveEmail, data), "account");
  } catch (e) { quiet("address", e); return false; }
}

/** A cash-out the bank confirmed (`rails_partner_payouts` row with status "successful"). */
export async function emailCashOut(sb: any, row: any): Promise<boolean> {
  try {
    if (row?.status !== "successful" || !row.id || !row.partner_id) return false;
    const reference = cashOutKey(String(row.id)), partnerId = String(row.partner_id);
    if (await sent(sb, reference)) return false;
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return false;
    const data = {
      businessName: owner.name, amount: nairaText(row.amount), fee: nairaText(row.fee), account: maskNumber(String(row.account_number ?? "")) ?? "Your payout account",
      accountName: String(row.account_name ?? "your payout account"), date: lagosDate(row.updated_at), reference: receiptReference(String(row.id)), url: dashboard("/earnings"),
    };
    return await deliver(owner.to, partnerId, reference, cashOutSubject(data), React.createElement(QuarterCashOutEmail, data));
  } catch (e) { quiet("cash-out", e); return false; }
}

/** A key was created or switched off. Only the first characters of the key are ever shown. */
export async function emailKeyChange(sb: any, partnerId: string, change: "created" | "off", key: { id?: unknown; key_prefix?: unknown; mode?: unknown } | null): Promise<boolean> {
  try {
    if (!key?.id) return false;
    const reference = keyChangeKey(change, String(key.id));
    if (await sent(sb, reference)) return false;
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return false;
    const data = { businessName: owner.name, change, mode: key.mode === "live" ? "live" as const : "test" as const, prefix: String(key.key_prefix ?? "").slice(0, 12), date: lagosDate(new Date().toISOString()), url: dashboard("/developers") };
    return await deliver(owner.to, partnerId, reference, keyChangeSubject(data), React.createElement(QuarterKeyEmail, data), "account");
  } catch (e) { quiet("key", e); return false; }
}

/** Last month's statement for one business; nothing is sent when no payment went through. */
export async function emailStatement(sb: any, partnerId: string, now: Date): Promise<boolean> {
  try {
    const month = statementMonth(now), reference = statementKey(partnerId, month.key);
    if (await sent(sb, reference)) return false;
    const { data, error } = await sb.rpc("rails_partner_earnings", { p_partner: partnerId, p_from: month.from, p_to: month.to });
    if (error) return false;
    const figures = statementFigures((Array.isArray(data) ? data : []).map(statementLine), kindName);
    if (!figures) return false;
    const owner = await ownerAddress(sb, partnerId);
    if (!owner) return false;
    const email = { businessName: owner.name, month: month.label, ...figures, url: dashboard("/earnings") };
    return await deliver(owner.to, partnerId, reference, statementSubject(email), React.createElement(QuarterStatementEmail, email));
  } catch (e) { quiet("statement", e); return false; }
}

const MAX_HOSTS = 5, MAX_STATEMENTS = 200, HOST_DAYS = 3;
/**
 * The scheduled pass, for owners who are not looking at their dashboard: an own address still waiting (set in
 * the last few days) is asked about every five minutes, and in the first three days of a month the statements
 * for the month that ended go out, a few times an hour until each business has its own.
 */
export async function sweepOwnerNotices(sb: any, now = new Date()): Promise<{ addresses: number; statements: number }> {
  let addresses = 0, statements = 0;
  const minute = now.getUTCMinutes();
  if (minute % 5 === 0) {
    const { data } = await sb.from("rails_partners").select("id, site_host, site_host_status").not("site_host", "is", null).or("site_host_status.is.null,site_host_status.neq.active")
      .gte("updated_at", new Date(now.getTime() - HOST_DAYS * 86_400_000).toISOString()).order("updated_at", { ascending: false }).limit(MAX_HOSTS);
    const { siteHostCheck } = await import("./console.server");
    for (const p of data ?? []) {
      const r = await siteHostCheck(sb, p).catch(() => null);
      if (r && r.ok && r.step === "live") addresses++;
    }
  }
  if (statementDue(now) && minute < 3) {
    const { data } = await sb.from("rails_partners").select("id").eq("status", "active").order("id", { ascending: true }).limit(MAX_STATEMENTS);
    for (const p of data ?? []) if (await emailStatement(sb, String(p.id), now)) statements++;
  }
  return { addresses, statements };
}
