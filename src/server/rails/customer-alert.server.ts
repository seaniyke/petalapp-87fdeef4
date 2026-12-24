/**
 * Alerts to a business's own customers (rules in customer-alert.ts): one email when a payment goes through
 * or fails after it was accepted, a card is made, loaded, used or refused, an identity check is decided, or a
 * PIN is chosen or changed. Sent under the business's name, once per
 * event, and only as a courtesy: a failure or a slow mail service never fails or holds up the payment.
 */
import { DECLINE_QUIET_MINUTES, alertFor, alertKey, cardAlert, cardAlertKey, cardDeclinePrefix, cardPinAlert, cardPinAlertKey, identityAlert, identityAlertKey, mayAlert, pinAlert, pinAlertKey, reversalFor, reversalKey, type Alert } from "./customer-alert";
import { mailOrigin, sendCustomerMail } from "./customer-mail.server";
import { within } from "./time-box";

const PARTNER = "id, name, sender_name, reply_to_email, email_from, email_key, logo_url, customer_alerts_enabled";

async function alreadySent(sb: any, reference: string): Promise<boolean> {
  const { data, error } = await sb.from("rails_email_log").select("id").eq("reference", reference).eq("accepted", true).limit(1);
  // Without the record the email is not risked twice.
  return Boolean(error) || Boolean(data?.length);
}

async function send(sb: any, partner: any, customer: { email?: unknown; first_name?: unknown }, alert: Alert, reference: string): Promise<boolean> {
  const to = typeof customer.email === "string" ? customer.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !mayAlert(alert.kind, partner.customer_alerts_enabled)) return false;
  if (await alreadySent(sb, reference)) return false;
  const { kind, ...words } = alert;
  return sendCustomerMail(partner, { to, templateName: "customer-alert", kind, reference, templateData: { ...words, firstName: typeof customer.first_name === "string" && customer.first_name ? customer.first_name : null } }, await mailOrigin(), sb);
}

/** After a ledger row is written or settles: emails the customer when the row calls for an alert. */
export async function emailCustomerAlert(sb: any, tx: any): Promise<boolean> {
  try {
    // Decided on the row alone first, so most rows cost nothing.
    if (!alertFor(tx, "")) return false;
    return await within((async () => {
      const [{ data: partner }, { data: customer }] = await Promise.all([
        sb.from("rails_partners").select(PARTNER).eq("id", tx.partner_id).maybeSingle(),
        sb.from("rails_customers").select("id, email, first_name, pooled").eq("id", tx.customer_id).eq("partner_id", tx.partner_id).maybeSingle(),
      ]);
      // A pooled customer is the business's own company account, not a person to alert.
      if (!partner || !customer || customer.pooled) return false;
      const { senderName } = await import("./bank");
      const alert = alertFor(tx, senderName(partner.sender_name, partner.name));
      return alert ? send(sb, partner, customer, alert, alertKey(String(tx.id))) : false;
    })(), false);
  } catch (e) { console.warn("[customer-alert] not sent", e instanceof Error ? e.message : "unknown"); return false; }
}

/** After a PIN was saved: tells the customer, whatever the business's alert switch says. */
export async function emailPinChanged(sb: any, partnerId: string, customer: { id: string; email?: unknown; first_name?: unknown }, first: boolean): Promise<boolean> {
  try {
    return await within((async () => {
      const { data: partner } = await sb.from("rails_partners").select(PARTNER).eq("id", partnerId).maybeSingle();
      if (!partner) return false;
      const { senderName } = await import("./bank");
      const at = Date.now();
      return send(sb, partner, customer, pinAlert(first, senderName(partner.sender_name, partner.name), new Date(at).toISOString()), pinAlertKey(customer.id, at));
    })(), false);
  } catch (e) { console.warn("[customer-alert] PIN notice not sent", e instanceof Error ? e.message : "unknown"); return false; }
}

/** After a card's own PIN was changed: tells the customer, whatever the business's alert switch says. Never fails the change. */
export async function emailCardPinChanged(sb: any, card: { id?: unknown; partner_id?: unknown; customer_id?: unknown; masked_pan?: unknown }): Promise<boolean> {
  try {
    const at = Date.now(), digits = String(card.masked_pan ?? "").replace(/\D/g, "");
    return await tell(sb, card.partner_id, card.customer_id, (name) => cardPinAlert(name, digits.length >= 4 ? digits.slice(-4) : null, new Date(at).toISOString()), cardPinAlertKey(String(card.id), at));
  } catch (e) { console.warn("[customer-alert] card PIN notice not sent", e instanceof Error ? e.message : "unknown"); return false; }
}

/** Finds the business and the person, builds the alert under the business's name, and sends it once. */
async function tell(sb: any, partnerId: unknown, customerId: unknown, build: (businessName: string) => Alert | null, reference: string, quiet?: () => Promise<boolean>): Promise<boolean> {
  return within((async () => {
    if (!partnerId || !customerId) return false;
    const [{ data: partner }, { data: customer }] = await Promise.all([
      sb.from("rails_partners").select(PARTNER).eq("id", partnerId).maybeSingle(),
      sb.from("rails_customers").select("id, email, first_name, pooled").eq("id", customerId).eq("partner_id", partnerId).maybeSingle(),
    ]);
    // A pooled customer is the business's own company account, not a person to alert.
    if (!partner || !customer || customer.pooled) return false;
    const { senderName } = await import("./bank");
    const alert = build(senderName(partner.sender_name, partner.name));
    if (!alert || !mayAlert(alert.kind, partner.customer_alerts_enabled) || (quiet && await quiet())) return false;
    return send(sb, partner, customer, alert, reference);
  })(), false);
}

/** After a payment that was waiting has failed: tells the customer it did not go through, whatever the alert switch says. */
export async function emailCustomerReversal(sb: any, tx: any): Promise<boolean> {
  try {
    if (!reversalFor(tx, "")) return false;
    return await tell(sb, tx.partner_id, tx.customer_id, (name) => reversalFor(tx, name), reversalKey(String(tx.id)));
  } catch (e) { console.warn("[customer-alert] reversal not sent", e instanceof Error ? e.message : "unknown"); return false; }
}

/**
 * After a card event was accepted from the issuer: tells the cardholder about a payment, a refund or a refusal.
 * `eventId` is the issuer's own id for the event, so a re-sent event is one email; refusals on one card are
 * spaced out, since a shop that keeps retrying would otherwise fill an inbox.
 */
export async function emailCardActivity(sb: any, card: { id?: unknown; partner_id?: unknown; customer_id?: unknown; masked_pan?: unknown }, event: { type?: unknown; data?: Record<string, any> | null }, eventId: string): Promise<boolean> {
  try {
    if (!card?.id || !eventId || !cardAlert(event, "", null)) return false;
    const digits = String(card.masked_pan ?? "").replace(/\D/g, ""), ending = digits.length >= 4 ? digits.slice(-4) : null;
    const cardId = String(card.id), declined = event.type === "card.transaction.declined";
    const quiet = declined ? async () => {
      const since = new Date(Date.now() - DECLINE_QUIET_MINUTES * 60_000).toISOString();
      const { data, error } = await sb.from("rails_email_log").select("id").like("reference", `${cardDeclinePrefix(cardId)}%`).eq("accepted", true).gte("created_at", since).limit(1);
      return Boolean(error) || Boolean(data?.length);
    } : undefined;
    return await tell(sb, card.partner_id, card.customer_id, (name) => cardAlert(event, name, ending), cardAlertKey(cardId, declined, eventId), quiet);
  } catch (e) { console.warn("[customer-alert] card notice not sent", e instanceof Error ? e.message : "unknown"); return false; }
}

/** After an identity check was decided (`rails_verifications` row): tells the person whether it was confirmed. */
export async function emailIdentityOutcome(sb: any, row: any): Promise<boolean> {
  try {
    if (!row?.id || !identityAlert(row.status, row.reason, "", null)) return false;
    return await tell(sb, row.partner_id, row.customer_id, (name) => identityAlert(row.status, row.reason, name, row.decided_at ?? row.updated_at), identityAlertKey(String(row.id), String(row.status)));
  } catch (e) { console.warn("[customer-alert] identity notice not sent", e instanceof Error ? e.message : "unknown"); return false; }
}
