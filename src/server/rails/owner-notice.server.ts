/**
 * Quarter's account emails to a business owner: own address is live, a cash-out was sent, a key was created or
 * switched off, and the monthly statement. Each is one email per event (keys in owner-notice.ts, checked against
 * Quarter's send record before sending), and a failure here never fails or undoes the action it follows.
 */
import * as React from "react";
import { kindName } from "@/lib/quarter-earnings";
import { rewardsLowSubject, QuarterRewardsLowEmail, addressLiveSubject, cashOutFailedSubject, cashOutSubject, goLiveSubject, custardAccountSubject, QuarterCustardAccountEmail, productReadySubject, productStartedSubject, productStuckSubject, QuarterProductReadyEmail, QuarterProductStartedEmail, QuarterProductStuckEmail, keyChangeSubject, QuarterAddressLiveEmail, QuarterCashOutEmail, QuarterCashOutFailedEmail, QuarterGoLiveEmail, QuarterKeyEmail, QuarterStatementEmail, statementSubject } from "@/lib/email-templates/quarter-account";
import { lagosDate, nairaText, receiptReference } from "./credit-alert";
import { deliver, sent } from "./credit-email.server";
import { statementLine } from "./earnings";
import { rewardsLowKey, addressLiveKey, custardAccountKey, cashOutFailedKey, cashOutFailure, cashOutKey, goLiveKey, keyChangeKey, statementDue, statementFigures, statementKey, statementMonth } from "./owner-notice";
import { ownerAddress } from "./owner-email.server";
import { productChangeKey, productReadyKey, productStartedKey, productStuckKey } from "./product";
import { maskNumber } from "./partner-wallet";
import { within } from "./time-box";

const dashboard = (path: string) => `${(process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "")}/dashboard${path}`;
const quiet = (what: string, e: unknown) => console.warn(`quarter ${what} email failed`, e instanceof Error ? e.message : "unknown");

/** The business's own address has just started serving. */
export async function emailAddressLive(sb: any, partnerId: string, host: string): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the action this follows; the key stops a late send repeating.
  try {
    return await within((async () => {
      const reference = addressLiveKey(partnerId, host);
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      // A business with a built website has two addresses on its name: the website, and its app beside it.
      const { data: at } = await sb.from("rails_partners").select("site_host, web_host").eq("id", partnerId).maybeSingle();
      const appUrl = at?.web_host && at.site_host && at.web_host === host ? `https://${at.site_host}` : null;
      const data = { businessName: owner.name, host, url: `https://${host}`, appUrl };
      return await deliver(owner.to, partnerId, reference, addressLiveSubject(data), React.createElement(QuarterAddressLiveEmail, data), "account");
    })(), false);
  } catch (e) { quiet("address", e); return false; }
}

/** A business asked to go live. Quarter's own owner hears, once per business, however many times its owner taps the button. */
export async function emailGoLiveRequest(sb: any, partnerId: string, askedAt: string): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the ask it follows; the key stops a repeat sending twice.
  try {
    return await within((async () => {
      const reference = goLiveKey(partnerId);
      if (await sent(sb, reference)) return false;
      // The ask is for Quarter to act on, so it goes to Quarter's owner. The business's own address would only
      // tell the person who just tapped the button to approve themselves.
      const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
      const { data: business } = await sb.from("rails_partners").select("name").eq("id", partnerId).maybeSingle();
      const name = typeof business?.name === "string" && business.name.trim() ? business.name.trim() : "A business";
      const data = { businessName: name, askedAt: lagosDate(askedAt), url: dashboard("/businesses") };
      return await deliver(PARTNER_ALERT_RECIPIENT, partnerId, reference, goLiveSubject(data), React.createElement(QuarterGoLiveEmail, data), "account");
    })(), false);
  } catch (e) { quiet("go-live", e); return false; }
}

/** A new founder already has a Custard AI account, so Custard AI must link it. Quarter's own owner hears once per business. */
export async function emailCustardAccount(sb: any, partnerId: string): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the dashboard; the key stops a repeat sending twice.
  try {
    return await within((async () => {
      const reference = custardAccountKey(partnerId);
      if (await sent(sb, reference)) return false;
      const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, ownerEmail: owner.to, businessId: partnerId, url: dashboard("/businesses") };
      return await deliver(PARTNER_ALERT_RECIPIENT, partnerId, reference, custardAccountSubject(data), React.createElement(QuarterCustardAccountEmail, data), "account");
    })(), false);
  } catch (e) { quiet("custard account", e); return false; }
}

/** A business's product has started building. Its owner hears once, and is promised the email that follows when it is ready. */
export async function emailProductStarted(sb: any, partnerId: string): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the build it follows; the key stops a second tap sending twice.
  try {
    return await within((async () => {
      const reference = productStartedKey(partnerId);
      if (await sent(sb, reference)) return true;
      // Never promise a build that is already finished: the ready email has said so.
      if (await sent(sb, productReadyKey(partnerId))) return true;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, dashboard: dashboard("") };
      return await deliver(owner.to, partnerId, reference, productStartedSubject(data), React.createElement(QuarterProductStartedEmail, data), "account");
    })(), false);
  } catch (e) { quiet("product started", e); return false; }
}

/** A business's built product is online. Its owner hears once; true when they have been told, now or before. */
export async function emailProductReady(sb: any, partnerId: string, url: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = productReadyKey(partnerId);
      if (await sent(sb, reference)) return true;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, url, dashboard: dashboard("") };
      return await deliver(owner.to, partnerId, reference, productReadySubject(data), React.createElement(QuarterProductReadyEmail, data), "account");
    })(), false);
  } catch (e) { quiet("product ready", e); return false; }
}

/** How a change the owner asked for ended: online, or not made with the website as it was. Once per change. */
export async function emailProductChange(sb: any, partnerId: string, changeId: string, words: string, made: boolean, reason: string | null): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = productChangeKey(changeId);
      if (await sent(sb, reference)) return true;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const { productChangeSubject, QuarterProductChangeEmail } = await import("@/lib/email-templates/quarter-account");
      const data = { businessName: owner.name, words, made, reason, dashboard: dashboard("") };
      return await deliver(owner.to, partnerId, reference, productChangeSubject(data), React.createElement(QuarterProductChangeEmail, data), "account");
    })(), false);
  } catch (e) { quiet("product change", e); return false; }
}

/** A build stopped after every try. Quarter's own owner hears, once per business; the business's owner is not alarmed. */
export async function emailProductStuck(sb: any, partnerId: string, reason: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = productStuckKey(partnerId);
      if (await sent(sb, reference)) return false;
      const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
      const { data: business } = await sb.from("rails_partners").select("name").eq("id", partnerId).maybeSingle();
      const data = { businessName: typeof business?.name === "string" && business.name.trim() ? business.name.trim() : "A business", businessId: partnerId, reason: reason.replace(/_/g, " "), url: dashboard("/businesses") };
      return await deliver(PARTNER_ALERT_RECIPIENT, partnerId, reference, productStuckSubject(data), React.createElement(QuarterProductStuckEmail, data), "account");
    })(), false);
  } catch (e) { quiet("product stuck", e); return false; }
}

/** A cash-out the bank confirmed (`rails_partner_payouts` row with status "successful"). */
export async function emailCashOut(sb: any, row: any): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the action this follows; the key stops a late send repeating.
  try {
    return await within((async () => {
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
    })(), false);
  } catch (e) { quiet("cash-out", e); return false; }
}

/** A cash-out that ended without being sent (`rails_partner_payouts` row with status "failed"): the hold is released, so the earnings are available again. */
export async function emailCashOutFailed(sb: any, row: any): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the action this follows; the key stops a late send repeating.
  try {
    return await within((async () => {
      if (row?.status !== "failed" || !row.id || !row.partner_id) return false;
      const reference = cashOutFailedKey(String(row.id)), partnerId = String(row.partner_id);
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = {
        businessName: owner.name, amount: nairaText(row.amount), account: maskNumber(String(row.account_number ?? "")) ?? "Your payout account",
        accountName: String(row.account_name ?? "your payout account"), date: lagosDate(row.updated_at), reference: receiptReference(String(row.id)), url: dashboard("/earnings"), ...cashOutFailure(row.details),
      };
      return await deliver(owner.to, partnerId, reference, cashOutFailedSubject(data), React.createElement(QuarterCashOutFailedEmail, data), "account");
    })(), false);
  } catch (e) { quiet("failed cash-out", e); return false; }
}

/** The rewards pool ran low: rewards are skipped when it cannot cover them, so the owner is told once per dip. */
export async function emailRewardsLow(sb: any, partnerId: string, balance: number, dip: string): Promise<boolean> {
  try {
    return await within((async () => {
      const reference = rewardsLowKey(partnerId, dip);
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, balance: nairaText(Math.max(0, balance)), url: dashboard("/rewards") };
      return await deliver(owner.to, partnerId, reference, rewardsLowSubject(data), React.createElement(QuarterRewardsLowEmail, data), "account");
    })(), false);
  } catch (e) { quiet("rewards pool", e); return false; }
}

/** A key was created or switched off. Only the first characters of the key are ever shown. */
export async function emailKeyChange(sb: any, partnerId: string, change: "created" | "off", key: { id?: unknown; key_prefix?: unknown; mode?: unknown } | null): Promise<boolean> {
  // Time-boxed: a slow mail service never holds up the action this follows; the key stops a late send repeating.
  try {
    return await within((async () => {
      if (!key?.id) return false;
      const reference = keyChangeKey(change, String(key.id));
      if (await sent(sb, reference)) return false;
      const owner = await ownerAddress(sb, partnerId);
      if (!owner) return false;
      const data = { businessName: owner.name, change, mode: key.mode === "live" ? "live" as const : "test" as const, prefix: String(key.key_prefix ?? "").slice(0, 12), date: lagosDate(new Date().toISOString()), url: dashboard("/developers") };
      return await deliver(owner.to, partnerId, reference, keyChangeSubject(data), React.createElement(QuarterKeyEmail, data), "account");
    })(), false);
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

const MAX_HOSTS = 5, HOST_DAYS = 3, PAGE = 200, STATEMENT_MS = 15_000;
/**
 * The scheduled pass, for owners who are not looking at their dashboard: an own address still waiting (set in
 * the last few days) is asked about every five minutes, and in the first three days of a month the statements
 * for the month that ended go out, a few times an hour until each business has its own.
 */
export async function sweepOwnerNotices(sb: any, now = new Date()): Promise<{ addresses: number; statements: number }> {
  let addresses = 0, statements = 0;
  await (await import("./float-notice.server")).sweepFloatNotices(sb, now);
  await (await import("./trial.server")).sweepTrialNotices(sb, now);
  const minute = now.getUTCMinutes();
  // Domain names chosen while going live: connected, or registered once paid for, without anyone watching.
  await (await import("./domain-order.server")).sweepDomainOrders(sb, now).catch(() => { console.warn("quarter domain orders unavailable"); });
  if (minute % 5 === 0) {
    const { data } = await sb.from("rails_partners").select("id, site_host, site_host_status, web_host, web_host_status").not("site_host", "is", null).or("site_host_status.is.null,site_host_status.neq.active,and(web_host.not.is.null,web_host_status.is.null),and(web_host.not.is.null,web_host_status.neq.active)")
      .gte("updated_at", new Date(now.getTime() - HOST_DAYS * 86_400_000).toISOString()).order("updated_at", { ascending: false }).limit(MAX_HOSTS);
    const { siteHostCheck } = await import("./console.server");
    for (const p of data ?? []) {
      const r = await siteHostCheck(sb, p).catch(() => null);
      if (r && r.ok && r.step === "live" && (r.web_step === null || r.web_step === "live")) addresses++;
    }
  }
  if (statementDue(now) && minute < 3) {
    // Businesses that already have this month's statement are skipped; the rest are paged through from a
    // start that moves each hour, for a few seconds a tick, so no business is left out however many there are.
    const month = statementMonth(now), done = new Set<string>(), until = Date.now() + STATEMENT_MS;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await sb.from("quarter_email_messages").select("partner_id").like("reference", `quarter-statement-%-${month.key}`).neq("status", "failed").order("id", { ascending: true }).range(from, from + PAGE - 1);
      if (error) return { addresses, statements };
      for (const r of data ?? []) if (r.partner_id) done.add(String(r.partner_id));
      if ((data?.length ?? 0) < PAGE) break;
    }
    const { count } = await sb.from("rails_partners").select("id", { count: "exact", head: true }).eq("status", "active");
    const total = count ?? 0, pages = Math.ceil(total / PAGE);
    const first = pages ? Math.floor(now.getTime() / 3_600_000) % pages : 0;
    for (let n = 0; n < pages && Date.now() < until; n++) {
      const at = ((first + n) % pages) * PAGE;
      const { data } = await sb.from("rails_partners").select("id").eq("status", "active").order("id", { ascending: true }).range(at, at + PAGE - 1);
      for (const p of data ?? []) {
        if (Date.now() >= until) break;
        if (!done.has(String(p.id)) && await emailStatement(sb, String(p.id), now)) statements++;
      }
    }
  }
  return { addresses, statements };
}
