/**
 * A business's own email sender (its Resend account), so its customers' emails come from its own address.
 * The key is kept encrypted and never returned to a page. Pure checks only; sending is in partner-email.server.ts.
 */
import { z } from "zod";

/** A Resend key as Resend issues it. */
export const RESEND_KEY = /^re_[A-Za-z0-9_]{16,120}$/;
const ADDRESS = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[a-z]{2,24}$/;
export const EmailSenderInput = z.object({
  /** The address emails come from; it must belong to a domain the business verified with Resend. */
  from: z.string().trim().toLowerCase().max(200).regex(ADDRESS, "an email address"),
  /** A new key; left out keeps the saved one. */
  key: z.string().trim().regex(RESEND_KEY, "a Resend key (it starts with re_)").optional(),
});
/** `Monex <alerts@monex.ng>`: the name is cleaned so it can never carry a second address. */
export function fromHeader(name: string, address: string): string {
  const clean = name.replace(/[^\p{L}\p{N} .,&'-]/gu, "").trim().slice(0, 40);
  return clean.length >= 2 ? `${clean} <${address}>` : address;
}
/** Why Resend refused, in words an owner can act on. Resend's own text is never shown. */
export function refusalReason(status: number, body: unknown): string {
  const text = (typeof body === "object" && body !== null ? String((body as { message?: unknown }).message ?? "") : "").toLowerCase();
  if (status === 401 || text.includes("api key")) return "Resend did not accept that key. Copy it again from your Resend account.";
  if (status === 403 || text.includes("domain") || text.includes("verify")) return "Resend has not verified that address's domain yet. Finish the domain setup in your Resend account, then try again.";
  if (status === 429) return "Resend is limiting your account just now. Try again in a minute.";
  return "Resend could not send the test email. Check the address and key, then try again.";
}
