/**
 * Alerts to a business's own customers (rules in customer-alert.ts): one email when a naira payment goes
 * through, a card is made or loaded, or a PIN is chosen or changed. Sent under the business's name, once per
 * event, and only as a courtesy: a failure or a slow mail service never fails or holds up the payment.
 */
import { alertFor, alertKey, mayAlert, pinAlert, pinAlertKey, type Alert } from "./customer-alert";
import { mailOrigin, sendCustomerMail } from "./customer-mail.server";

const PARTNER = "id, name, sender_name, reply_to_email, email_from, email_key, customer_alerts_enabled";
/** The longest a payment's answer may wait for its alert. */
const WAIT_MS = 6000;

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

const within = <T,>(work: Promise<T>, fallback: T): Promise<T> => Promise.race([work, new Promise<T>((done) => setTimeout(() => done(fallback), WAIT_MS))]);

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
