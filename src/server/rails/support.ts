/**
 * A business's conversations with its customers — pure rules, no I/O.
 *
 * A customer writes from the business's bank or its own app; the business's own team answers from the dashboard
 * inbox. A message is only ever words: it never moves money, changes a level or carries a PIN, code or card number.
 */
import { LIST_PAGE } from "@/lib/paging";
import { z } from "zod";

export const MESSAGE_MAX = 2000;
export const INBOX_PAGE = LIST_PAGE;
/** The most messages of one conversation read at a time. */
export const THREAD_MESSAGES = 200;

const Key = z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/);
/** What a business's app (or the bank's own screen) sends for a customer. `assistant` is the helper handing the conversation over. */
export const SupportMessageInput = z.object({
  body: z.string().trim().min(1, "Write a message").max(MESSAGE_MAX, `Keep it under ${MESSAGE_MAX} characters`),
  from: z.enum(["customer", "assistant"]).default("customer"),
  idempotency_key: Key.optional(),
});
export const StaffReplyInput = z.object({ body: SupportMessageInput.shape.body, key: Key });
export const INBOX_FILTERS = ["waiting", "open", "closed"] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];

/** Long runs of digits are masked in the short preview a list shows, so an account or card number typed into a message is not read at a glance. */
export function safePreview(v: unknown): string {
  return typeof v === "string" ? v.replace(/\d{6,}/g, (d) => `${"•".repeat(Math.min(d.length - 4, 8))}${d.slice(-4)}`).slice(0, 160) : "";
}

export function publicThread(t: any) {
  return {
    id: String(t.id), status: t.status === "closed" ? ("closed" as const) : ("open" as const), waiting: t.status !== "closed" && t.waiting === true,
    unread: t.customer_unread === true, handed_over: t.handed_over === true, last_message_at: String(t.last_message_at ?? ""), created_at: String(t.created_at ?? ""),
  };
}
export type SupportThread = ReturnType<typeof publicThread>;

/** A message as the business's app and its customer see it: never which staff member wrote it. */
export function publicMessage(m: any) {
  return { id: String(m.id), from: m.sender === "staff" ? ("staff" as const) : m.sender === "assistant" ? ("assistant" as const) : ("customer" as const), body: String(m.body ?? ""), created_at: String(m.created_at ?? "") };
}
export type SupportMessage = ReturnType<typeof publicMessage>;
/** A message as the business's own team sees it, with who on the team answered. */
export function teamMessage(m: any) {
  return { ...publicMessage(m), staff_name: m.sender === "staff" && typeof m.staff_name === "string" && m.staff_name ? m.staff_name : null };
}

/** What a business's server is told when its team answers or closes a conversation. */
export function supportEvent(type: "support.reply" | "support.closed", customer: { id: unknown; external_ref?: unknown }, threadId: string, message?: SupportMessage) {
  return {
    type,
    data: {
      thread_id: threadId, customer_id: String(customer.id), external_ref: typeof customer.external_ref === "string" ? customer.external_ref : null,
      ...(message ? { message } : {}),
    },
  };
}

/** A customer's name for the team: their own, their company's, or a plain stand-in. */
export function customerLabel(c: { first_name?: unknown; last_name?: unknown; email?: unknown } | null | undefined): string {
  const name = [c?.first_name, c?.last_name].filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim()).join(" ");
  return name || (typeof c?.email === "string" && c.email ? c.email : "A customer");
}

/** The name on a team member's replies inside the dashboard: the name the owner gave them, else the part of their email before the @. */
export function staffLabel(name: unknown, email: unknown, fallback: string): string {
  if (typeof name === "string" && name.trim()) return name.trim().slice(0, 80);
  const local = typeof email === "string" ? email.split("@")[0] ?? "" : "";
  return (local || fallback).slice(0, 80);
}

const REFUSALS: Record<string, [number, string]> = {
  invalid: [422, "Write a message of up to 2,000 characters."],
  not_found: [404, "That customer could not be found."],
  too_many: [429, "That is a lot of messages in a short time. Try again in a little while."],
};
/** The answer for a message that was not saved. Anything unknown is a fault on our side, never the sender's. */
export function postRefusal(code: unknown): { status: number; code: string; message: string } {
  const known = typeof code === "string" ? REFUSALS[code] : undefined;
  return known ? { status: known[0], code: code as string, message: known[1] } : { status: 503, code: "not_saved", message: "The message could not be saved. Try again." };
}
