/**
 * Quarter's owner looking across every business at once: the words typed into the search box, made safe for
 * the database. Pure rules, no I/O. Reading only; nothing here can change a customer or a payment.
 */
import { LIST_PAGE } from "@/lib/paging";
export const OVERSIGHT_PAGE = LIST_PAGE;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The search words with everything that could change the meaning of a filter taken out. */
export function searchWords(q: unknown): string {
  return typeof q === "string" ? q.replace(/[^\p{L}\p{N} @._+-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) : "";
}

/** Which customers match: a name, email, phone, username or exact account number. Null means everyone. */
export function customerFilter(q: unknown): string | null {
  const w = searchWords(q);
  if (!w) return null;
  if (UUID.test(w)) return `id.eq.${w}`;
  const like = `*${w.replace(/ /g, "*")}*`;
  const parts = [`first_name.ilike.${like}`, `last_name.ilike.${like}`, `company_name.ilike.${like}`, `email.ilike.${like}`, `username.ilike.${like}`, `external_ref.ilike.${like}`];
  if (/^\+?\d{4,15}$/.test(w)) parts.push(`phone.ilike.*${w.replace("+", "")}*`, `safehaven_account_number.eq.${w.replace("+", "")}`);
  return parts.join(",");
}

/** Which payments match: its own id, its customer's id, or a reference. Null means every payment. */
export function paymentFilter(q: unknown): string | null {
  const w = searchWords(q).replace(/ /g, "");
  if (!w) return null;
  if (UUID.test(w)) return `id.eq.${w},customer_id.eq.${w}`;
  return `provider_ref.ilike.*${w}*,idempotency_key.ilike.*${w}*`;
}

export const pageOf = (page: unknown): number => (typeof page === "number" && Number.isInteger(page) && page >= 1 && page <= 5000 ? page : 1);
