/**
 * The record of emails sent to a business's customers, and the read-only report built from it. Only this
 * business's own rows are ever read, and neither a code nor an email's text is stored or returned.
 */
import type { Figures } from "@/lib/guide-bridge";
import { mailState, mailTotals, oneMailFigures, type MailRow, type MailState } from "./email-log";

type Entry = { partner_id: string; recipient: string; kind: "sign_in" | "pin" | "sign_up" | "money_in" | "money_out" | "bill" | "card" | "pin_changed" | "card_spend" | "card_declined" | "money_back" | "dollar" | "crypto" | "identity"; sender: "own" | "quarter"; accepted: boolean; provider_id: string | null; reference: string };
/** Notes one email. A failure to note it never stops the email itself. */
export async function logEmail(sb: any, e: Entry): Promise<void> {
  try {
    const { error } = await sb.from("rails_email_log").insert({ ...e, recipient: e.recipient.trim().toLowerCase() });
    if (error) console.warn("[email-log] not noted", error.code ?? "");
  } catch { console.warn("[email-log] not noted"); }
}

/** What Quarter's own sender last recorded for each of these emails. Null when its record could not be read. */
async function quarterStates(sb: any, ids: readonly string[]): Promise<Map<string, string> | null> {
  const last = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("email_send_log").select("message_id, status, created_at").in("message_id", ids.slice(i, i + 200)).order("created_at", { ascending: true }).limit(2000);
    // Without the record nothing may be called sent, so the whole report is unavailable.
    if (error) return null;
    // A status that settled (sent, bounced, held back) is the answer; "pending" only stands when nothing followed it.
    for (const r of (data ?? []) as { message_id: string; status: string }[]) if (r.status !== "pending" || !last.has(r.message_id)) last.set(r.message_id, r.status);
  }
  return last;
}

/** What Resend last recorded for one email in the business's own account. Null when it cannot be read. */
async function resendState(sb: any, partnerId: string, id: string): Promise<string | null> {
  const { data } = await sb.from("rails_partners").select("email_key").eq("id", partnerId).maybeSingle();
  if (typeof data?.email_key !== "string") return null;
  const { decryptSecret } = await import("@/server/secrets/crypto.server");
  const key = decryptSecret(data.email_key);
  if (!key) return null;
  const res = await fetch(`https://api.resend.com/emails/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${key}` } }).catch(() => null);
  if (!res?.ok) return null;
  try { const b = (await res.json()) as { last_event?: unknown }; return typeof b.last_event === "string" ? b.last_event : null; } catch { return null; }
}

const MAX = 1000;
type Ask = { query?: string | undefined; from?: string | undefined; to?: string | undefined; period: string };
/** The email report for one business: the latest email to one address, or the totals for a period. */
export async function emailReport(sb: any, partner: { id: string; email_from?: string | null }, ask: Ask): Promise<{ ok: true; figures: Figures; customer_id: string | null } | { ok: false }> {
  const cols = "kind, sender, accepted, provider_id, created_at";
  if (ask.query) {
    const email = ask.query.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: true, customer_id: null, figures: { screen: "email", matches: 0, note: "Ask with the customer's email address." } };
    const [{ data, error }, who] = await Promise.all([
      sb.from("rails_email_log").select(cols).eq("partner_id", partner.id).eq("recipient", email).order("created_at", { ascending: false }).limit(1),
      sb.from("rails_customers").select("id").eq("partner_id", partner.id).ilike("email", email.replace(/[\\%_]/g, "\\$&")).limit(1),
    ]);
    if (error) return { ok: false };
    const row = ((data ?? [])[0] ?? null) as MailRow | null;
    const customer_id = typeof who.data?.[0]?.id === "string" ? (who.data[0].id as string) : null;
    if (!row) return { ok: true, customer_id, figures: oneMailFigures(email, null, null) };
    let known: string | null = null;
    if (row.accepted && row.provider_id) {
      if (row.sender === "own") known = await resendState(sb, partner.id, row.provider_id);
      else { const read = await quarterStates(sb, [row.provider_id]); if (!read) return { ok: false }; known = read.get(row.provider_id) ?? null; }
    }
    return { ok: true, customer_id, figures: oneMailFigures(email, row, mailState(row, known)) };
  }
  let q = sb.from("rails_email_log").select(cols).eq("partner_id", partner.id).order("created_at", { ascending: false }).limit(MAX + 1);
  if (ask.from) q = q.gte("created_at", ask.from);
  if (ask.to) q = q.lt("created_at", ask.to);
  const { data, error } = await q;
  if (error) return { ok: false };
  const rows = ((data ?? []) as MailRow[]).slice(0, MAX);
  // Across a period only Quarter's sender is asked again; an email through the business's own account counts as it was accepted.
  const known = await quarterStates(sb, rows.filter((r) => r.sender === "quarter" && r.accepted && r.provider_id).map((r) => r.provider_id as string));
  if (!known) return { ok: false };
  const states: MailState[] = rows.map((r) => mailState(r, r.sender === "quarter" && r.provider_id ? known.get(r.provider_id) ?? null : null));
  return { ok: true, customer_id: null, figures: mailTotals(states, ask.period, partner.email_from ? "own" : "quarter", (data ?? []).length > MAX) };
}
