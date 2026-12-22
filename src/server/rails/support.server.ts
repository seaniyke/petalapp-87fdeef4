/**
 * Conversations between a business's customers and its own team. The customer side is three partner routes
 * (read, write, mark read) that a business's app and the bank's own screen both use; the team side is the
 * dashboard inbox, written here because a reply carries which staff member sent it. Every message goes through
 * the database's `rails_support_post`, which opens the conversation, refuses a repeat and limits a customer's pace.
 */
import * as React from "react";
import { customerWaitingSubject, QuarterCustomerWaitingEmail } from "@/lib/email-templates/quarter-team";
import { INBOX_PAGE, StaffReplyInput, SupportMessageInput, THREAD_MESSAGES, customerLabel, postRefusal, publicMessage, publicThread, safePreview, supportEvent, teamMessage, type InboxFilter } from "./support";
import { within } from "./time-box";

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
const THREAD = "id, partner_id, customer_id, status, waiting, customer_unread, handed_over, preview, last_message_at, closed_at, created_at";
const MESSAGE = "id, sender, staff_name, body, created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Posted = { ok: true; repeat: boolean; thread_id: string; message_id: string; created_at: string; opened: boolean; newly_waiting: boolean } | { ok: false; code: string };
async function post(sb: any, partnerId: string, customerId: string, sender: "customer" | "assistant" | "staff", body: string, key: string | null, staff?: { id: string; name: string }): Promise<Posted> {
  const { data, error } = await sb.rpc("rails_support_post", { p_partner: partnerId, p_customer: customerId, p_sender: sender, p_body: body, p_key: key, p_staff: staff?.id ?? null, p_staff_name: staff?.name ?? null });
  if (error || !data || typeof data !== "object") return { ok: false, code: "not_saved" };
  return data.ok === true
    ? { ok: true, repeat: data.repeat === true, thread_id: String(data.thread_id), message_id: String(data.message_id), created_at: String(data.created_at), opened: data.opened === true, newly_waiting: data.newly_waiting === true }
    : { ok: false, code: String(data.code ?? "not_saved") };
}

/** The newest messages of one conversation, oldest first. */
async function messagesOf(sb: any, threadId: string): Promise<any[]> {
  const { data } = await sb.from("rails_support_messages").select(MESSAGE).eq("thread_id", threadId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(THREAD_MESSAGES);
  return (data ?? []).reverse();
}

/** A customer's conversation: the open one, else the last one that was closed, so an answer is never lost from view. */
async function customerThread(sb: any, partnerId: string, customerId: string) {
  const { data } = await sb.from("rails_support_threads").select(THREAD).eq("partner_id", partnerId).eq("customer_id", customerId).order("last_message_at", { ascending: false }).limit(5);
  const rows = data ?? [];
  return rows.find((t: any) => t.status === "open") ?? rows[0] ?? null;
}

/** The team is told once when a customer starts waiting; the message itself stays in the dashboard. */
async function tellTeam(sb: any, partnerId: string, customer: any, threadId: string, messageId: string): Promise<void> {
  await within((async () => {
    const [{ teamAddresses }, { deliver, sent }, { data: p }] = await Promise.all([
      import("./team.server"), import("./credit-email.server"), sb.from("rails_partners").select("name").eq("id", partnerId).maybeSingle(),
    ]);
    const to = await teamAddresses(sb, partnerId);
    const origin = (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
    const d = { businessName: String(p?.name ?? "your business"), customer: customerLabel(customer), url: `${origin}/dashboard/inbox?partner=${partnerId}&open=${threadId}` };
    await Promise.all(to.map(async (address, i) => {
      const reference = `quarter-support-waiting-${messageId}-${i}`;
      if (await sent(sb, reference)) return;
      await deliver(address, partnerId, reference, customerWaitingSubject(d), React.createElement(QuarterCustomerWaitingEmail, d), "account");
    }));
  })(), undefined, 3500);
}

type Deps = { json: (data: unknown, status?: number) => Response; err: (status: number, code: string, message?: string) => Response; body: <T>(req: Request, schema: import("zod").ZodType<T>) => Promise<T | Response> };
/**
 * The customer side, on the partner's own routes:
 * GET /customers/:id/support, POST /customers/:id/support/messages, POST /customers/:id/support/read.
 */
export async function handleSupport(req: Request, m: string, seg: string[], p: { id: string }, c: any, d: Deps, sb: any): Promise<Response | null> {
  if (seg.length === 3 && m === "GET") {
    const t = await customerThread(sb, p.id, c.id);
    return d.json({ thread: t ? publicThread(t) : null, messages: t ? (await messagesOf(sb, t.id)).map(publicMessage) : [] });
  }
  if (seg.length === 4 && seg[3] === "read" && m === "POST") {
    const { error } = await sb.from("rails_support_threads").update({ customer_unread: false }).eq("partner_id", p.id).eq("customer_id", c.id).eq("customer_unread", true);
    return error ? d.err(503, "not_saved") : d.json({ ok: true });
  }
  if (seg.length === 4 && seg[3] === "messages" && m === "POST") {
    const b = await d.body(req, SupportMessageInput);
    if (b instanceof Response) return b;
    const from = b.from ?? "customer";
    const r = await post(sb, p.id, c.id, from, b.body, b.idempotency_key ?? null);
    if (!r.ok) { const no = postRefusal(r.code); return d.err(no.status, no.code, no.message); }
    if (r.newly_waiting && !r.repeat) await tellTeam(sb, p.id, c, r.thread_id, r.message_id);
    return d.json({ thread_id: r.thread_id, message: { id: r.message_id, from, body: b.body, created_at: r.created_at } }, r.repeat ? 200 : 201);
  }
  return null;
}

// ───── The team's inbox ─────

/** How many customers are waiting for an answer. Null when it cannot be read, so a badge never shows a wrong zero. */
export async function waitingCount(sb: any, partnerId: string): Promise<number | null> {
  const { count, error } = await sb.from("rails_support_threads").select("id", { count: "exact", head: true }).eq("partner_id", partnerId).eq("status", "open").eq("waiting", true);
  return error || typeof count !== "number" ? null : count;
}

export async function inboxList(sb: any, partnerId: string, filter: InboxFilter, offset: number) {
  let q = sb.from("rails_support_threads").select(THREAD, { count: "exact" }).eq("partner_id", partnerId);
  q = filter === "closed" ? q.eq("status", "closed") : filter === "waiting" ? q.eq("status", "open").eq("waiting", true) : q.eq("status", "open");
  const { data, count, error } = await q.order("last_message_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + INBOX_PAGE - 1);
  if (error) return fail("unavailable", "Your inbox could not be loaded just now.");
  const rows = data ?? [];
  const ids = [...new Set(rows.map((t: any) => String(t.customer_id)))];
  const people = new Map<string, any>();
  if (ids.length) {
    const { data: found } = await sb.from("rails_customers").select("id, first_name, last_name, email").eq("partner_id", partnerId).in("id", ids);
    for (const c of found ?? []) people.set(String(c.id), c);
  }
  return {
    ok: true as const, total: typeof count === "number" ? count : null, limit: INBOX_PAGE, offset, waiting: await waitingCount(sb, partnerId),
    rows: rows.map((t: any) => ({ ...publicThread(t), customer_id: String(t.customer_id), customer: customerLabel(people.get(String(t.customer_id))), preview: safePreview(t.preview) })),
  };
}

async function threadOf(sb: any, partnerId: string, threadId: string) {
  if (!UUID.test(threadId)) return null;
  const { data } = await sb.from("rails_support_threads").select(THREAD).eq("partner_id", partnerId).eq("id", threadId).maybeSingle();
  return data ?? null;
}

export async function inboxThread(sb: any, partnerId: string, threadId: string) {
  const t = await threadOf(sb, partnerId, threadId);
  if (!t) return fail("not_found", "That conversation could not be found.");
  const [{ data: c }, messages] = await Promise.all([
    sb.from("rails_customers").select("id, first_name, last_name, email").eq("partner_id", partnerId).eq("id", t.customer_id).maybeSingle(), messagesOf(sb, t.id),
  ]);
  return { ok: true as const, thread: publicThread(t), customer_id: String(t.customer_id), customer: customerLabel(c), email: typeof c?.email === "string" ? (c.email as string) : null, messages: messages.map(teamMessage) };
}

/** A business's server hears about the answer, when it has given an address; the answer is saved either way. */
async function tellPartner(partnerId: string, event: unknown): Promise<void> {
  await within((async () => { await (await import("./router.server")).forwardToPartner(partnerId, event); })(), undefined, 4000);
}

/** One of the team answers. The answer lands in the customer's open conversation; a closed one starts a new one. */
export async function inboxReply(sb: any, partnerId: string, staff: { id: string; name: string }, threadId: string, input: unknown) {
  const parsed = StaffReplyInput.safeParse(input);
  if (!parsed.success) return fail("invalid_message", parsed.error.issues[0]?.message ?? "Write a message.");
  const t = await threadOf(sb, partnerId, threadId);
  if (!t) return fail("not_found", "That conversation could not be found.");
  const r = await post(sb, partnerId, String(t.customer_id), "staff", parsed.data.body, parsed.data.key, staff);
  if (!r.ok) { const no = postRefusal(r.code); return fail(no.code, no.message); }
  if (!r.repeat) {
    const { data: c } = await sb.from("rails_customers").select("id, external_ref").eq("partner_id", partnerId).eq("id", t.customer_id).maybeSingle();
    await tellPartner(partnerId, supportEvent("support.reply", c ?? { id: t.customer_id }, r.thread_id, { id: r.message_id, from: "staff", body: parsed.data.body, created_at: r.created_at }));
  }
  return { ok: true as const, thread_id: r.thread_id };
}

/** Closes a conversation. The customer keeps reading it; their next message starts a new one. */
export async function inboxClose(sb: any, partnerId: string, threadId: string) {
  if (!UUID.test(threadId)) return fail("not_found", "That conversation could not be found.");
  const { data, error } = await sb.from("rails_support_threads").update({ status: "closed", waiting: false, closed_at: new Date().toISOString() }).eq("partner_id", partnerId).eq("id", threadId).eq("status", "open").select("id, customer_id").maybeSingle();
  if (error) return fail("not_saved", "That could not be closed. Try again.");
  if (!data) return fail("not_found", "That conversation is already closed.");
  const { data: c } = await sb.from("rails_customers").select("id, external_ref").eq("partner_id", partnerId).eq("id", data.customer_id).maybeSingle();
  await tellPartner(partnerId, supportEvent("support.closed", c ?? { id: data.customer_id }, String(data.id)));
  return { ok: true as const };
}

/** Whether a customer has an answer they have not read, for the bank's own screen. False when it cannot be read. */
export async function hasUnread(sb: any, partnerId: string, customerId: string): Promise<boolean> {
  const { count } = await sb.from("rails_support_threads").select("id", { count: "exact", head: true }).eq("partner_id", partnerId).eq("customer_id", customerId).eq("customer_unread", true);
  return (count ?? 0) > 0;
}
