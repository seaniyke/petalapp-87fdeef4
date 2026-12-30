/**
 * The dashboard's Cards screen for a business whose cards spend from a company float: what the float holds, the
 * price of a card, its cards a page at a time, and adding money to the float by bank transfer. Everything is read
 * and done through the business's own routes (`asPartner`), so the dashboard and the API share every rule; the
 * only customer a transfer here can ever name is the business's own float.
 */
import { asPartner } from "./console.server";

import { LIST_PAGE } from "@/lib/paging";

const PAGE = LIST_PAGE;
const lastFour = (pan: unknown) => { const d = String(pan ?? "").replace(/\D/g, ""); return d.length >= 4 ? d.slice(-4) : null; };
const person = (c: any) => [c?.first_name, c?.last_name].filter((x) => typeof x === "string" && x.trim()).join(" ").trim() || null;
const view = (c: any) => ({ id: String(c.id), amount: String(c.amount), status: String(c.status), account_number: c.account_number ?? null, account_name: c.account_name ?? null, bank: String(c.bank ?? "Safe Haven MFB"), expires_at: c.expires_at ?? null });

export async function cardDesk(sb: any, partnerId: string, page: number) {
  const f = await asPartner(partnerId, "GET", "/cards/float");
  if (f.status !== 200 || !f.data?.float) return { ok: false as const, code: String(f.data?.error ?? "unavailable"), message: f.data?.error === "float_not_set_up" ? "Cards from a float are not switched on for this business." : "This could not be loaded. Refresh to try again." };
  const from = (Math.max(1, page) - 1) * PAGE;
  const { data: cards, count, error } = await sb.from("rails_cards").select("id, customer_id, card_name, masked_pan, brand, status, created_at", { count: "exact" })
    .eq("partner_id", partnerId).eq("funding", "float").order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + PAGE - 1);
  const ids = [...new Set((cards ?? []).map((c: any) => c.customer_id))];
  const { data: people } = ids.length ? await sb.from("rails_customers").select("id, first_name, last_name").eq("partner_id", partnerId).in("id", ids) : { data: [] };
  const names = new Map<string, string | null>((people ?? []).map((c: any) => [c.id as string, person(c)]));
  return {
    ok: true as const, float: { available: String(f.data.float.available_balance), card_price: String(f.data.card_price ?? "0") },
    cards: error ? null : (cards ?? []).map((c: any) => ({ id: String(c.id), holder: names.get(c.customer_id) ?? c.card_name ?? null, ending: lastFour(c.masked_pan), brand: c.brand ?? null, status: String(c.status), created_at: c.created_at })),
    total: count ?? 0, page: Math.max(1, page), page_size: PAGE,
  };
}

/** Opens an account to pay into: the money that arrives is added to the float, and to nothing else. */
export async function cardDeskAdd(partnerId: string, naira: number) {
  const r = await asPartner(partnerId, "POST", "/cards/float/topups", { amount: `${Math.floor(naira)}.00`, idempotency_key: `float-${crypto.randomUUID()}`, validity_minutes: 60 });
  if ((r.status === 201 || r.status === 200) && r.data?.collection?.account_number) return { ok: true as const, transfer: view(r.data.collection) };
  return { ok: false as const, message: "An account to pay into could not be opened. Try again in a moment." };
}

/** Whether a transfer to the float has arrived, asked again from the bank. */
export async function cardDeskCheck(partnerId: string, id: string) {
  const r = await asPartner(partnerId, "GET", `/cards/float/topups/${id}`);
  return r.status === 200 && r.data?.collection ? { ok: true as const, transfer: view(r.data.collection) } : { ok: false as const };
}
