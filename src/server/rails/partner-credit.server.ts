/**
 * Partner credit ledger (`rails_partner_credits`, dollars). Every row is one grant or one charge, named by a
 * `ref` that is unique per partner, so the same lookup or check is never charged twice. A charge never blocks
 * the customer's request: when it cannot be written it is logged and the request carries on.
 */
import { LIST_PAGE, pageLimit } from "@/lib/paging";
import type { z } from "zod";
import { toUnits } from "./economics";
import { CreditAdjustment, creditLine, ngnToUsd, publicCredit, publicCreditRow, publicCreditSummary, type CreditKind } from "./partner-credit";
import { resumable } from "./credit-topup";
import { usdFx } from "./usd-cards.server";

export async function creditBalance(sb: any, partnerId: string) {
  const { data, error } = await sb.rpc("rails_partner_credit_balance", { p_partner: partnerId });
  return error ? null : publicCredit(data);
}

/** Takes `usd` dollars from a partner's credit once per `ref`, and says whether this call wrote it, it was already there, or it failed. */
export async function chargeCreditOnce(sb: any, partnerId: string, kind: CreditKind, usd: string, ref: string, details: Record<string, unknown> = {}): Promise<"charged" | "already" | "nothing" | "failed"> {
  try {
    if (toUnits(usd) <= 0n) return "nothing";
    const { error } = await sb.from("rails_partner_credits").insert({ partner_id: partnerId, amount_usd: `-${usd}`, kind, ref, details });
    if (!error) {
      // The owner hears once per dip that credits are low or used up; this never changes the charge's outcome.
      try { await (await import("./credit-email.server")).emailCreditNotice(sb, partnerId); } catch { /* the notice is best effort */ }
      return "charged";
    }
    if (error.code === "23505") return "already";
    console.error("partner credit charge not saved", kind, error.code ?? "unknown");
  } catch { console.error("partner credit charge not saved", kind); }
  return "failed";
}

/** Takes `usd` dollars from a partner's credit once per `ref`. True when this call wrote the charge. */
export async function chargeCredit(sb: any, partnerId: string, kind: CreditKind, usd: string, ref: string, details: Record<string, unknown> = {}): Promise<boolean> {
  return (await chargeCreditOnce(sb, partnerId, kind, usd, ref, details)) === "charged";
}

/** A naira price charged to the dollar credit at the provider's dollar rate (no margin). Not charged when no rate can be read. */
export async function chargeCreditNgn(sb: any, partnerId: string, kind: CreditKind, ngn: bigint, ref: string): Promise<boolean> {
  if (ngn <= 0n) return false;
  let rate: string | null = null;
  try { rate = (await usdFx(sb, "buy"))?.base ?? null; } catch { rate = null; }
  const usd = rate ? ngnToUsd(ngn, rate) : null;
  if (!usd) { console.error("partner credit charge skipped: no dollar rate", kind); return false; }
  return chargeCredit(sb, partnerId, kind, usd, ref, { ngn: ngn.toString(), rate });
}

/**
 * A business's credit as its dashboard shows it: the balance and totals, one page of its history (newest first,
 * continued from `before`), and a payment account it opened that is still waiting to be paid.
 */
export async function creditActivity(sb: any, partnerId: string, before: string | null, limit: number = LIST_PAGE) {
  const CREDIT_PAGE = pageLimit(limit);
  let q = sb.from("rails_partner_credits").select("id, kind, amount_usd, details, created_at").eq("partner_id", partnerId)
    .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(CREDIT_PAGE + 1);
  // The place to continue from is a time and an id, so lines written at the same moment are never skipped.
  const [t, id] = (before ?? "").split("|");
  if (before) {
    if (!t || !id) return { ok: false as const, code: "unavailable", message: "Your credit could not be loaded just now. Try again." };
    q = q.or(`created_at.lt."${t}",and(created_at.eq."${t}",id.lt.${id})`);
  }
  const now = Date.now();
  const [rows, totals, waiting] = await Promise.all([
    q,
    before ? null : sb.rpc("rails_partner_credit_summary", { p_partner: partnerId }),
    before ? null : sb.from("rails_credit_topups").select("*").eq("partner_id", partnerId).eq("status", "pending").is("dismissed_at", null)
      .gt("expires_at", new Date(now).toISOString()).order("created_at", { ascending: false }).limit(5),
  ]);
  if (rows.error || totals?.error) return { ok: false as const, code: "unavailable", message: "Your credit could not be loaded just now. Try again." };
  const all: any[] = rows.data ?? [], page = all.slice(0, CREDIT_PAGE), last = page[page.length - 1];
  const total = Array.isArray(totals?.data) ? totals.data[0] : totals?.data;
  // Only a credit purchase comes back on this screen: a domain name or launch transfer is paid from its own.
  const pending: any[] = (waiting?.data ?? []).filter((r: any) => resumable(r, now) && typeof r.invoice_id === "string");
  let resume: string | null = null;
  if (pending.length > 0) {
    const { data: credit } = await sb.from("quarter_invoices").select("id").in("id", pending.map((r) => r.invoice_id)).eq("partner_id", partnerId).eq("kind", "credit").eq("status", "open");
    const ids = new Set((credit ?? []).map((r: any) => String(r.id)));
    resume = pending.map((r) => String(r.invoice_id)).find((id) => ids.has(id)) ?? null;
  }
  return {
    ok: true as const,
    credit: total ? publicCredit(total.balance) : null,
    summary: total ? publicCreditSummary(total) : null,
    rows: page.map(creditLine),
    next: all.length > CREDIT_PAGE && typeof last?.created_at === "string" ? `${last.created_at as string}|${String(last.id)}` : null,
    /** The invoice of a credit purchase whose bank account is still open, so the screen can pick it up again. */
    open_invoice: resume,
  };
}

type Deps = { json: (data: unknown, status?: number) => Response; err: (status: number, code: string, message?: string) => Response; body: <T>(req: Request, schema: z.ZodType<T>) => Promise<T | Response>; db: () => Promise<any> };

/** Master-key routes: GET /admin/partners/:id/credit (balance and latest rows), POST the same path to add or take credit. */
export async function handleCreditAdmin(req: Request, m: string, seg: string[], d: Deps): Promise<Response | null> {
  if (!(seg[1] === "partners" && seg.length === 4 && seg[3] === "credit")) return null;
  const sb = await d.db(), partnerId = seg[2]!;
  if (m === "GET") {
    const { data } = await sb.from("rails_partner_credits").select("id, kind, amount_usd, ref, created_at").eq("partner_id", partnerId).order("created_at", { ascending: false }).limit(100);
    return d.json({ credit: await creditBalance(sb, partnerId), data: (data ?? []).map(publicCreditRow) });
  }
  if (m === "POST") {
    const b = await d.body(req, CreditAdjustment);
    if (b instanceof Response) return b;
    if (Number(b.amount_usd) === 0) return d.err(422, "invalid_amount");
    const { error } = await sb.from("rails_partner_credits").insert({ partner_id: partnerId, amount_usd: b.amount_usd, kind: "adjustment", ref: b.ref, details: b.note ? { note: b.note } : {} });
    if (error && error.code === "23503") return d.err(404, "not_found");
    if (error && error.code !== "23505") return d.err(500, "db_error");
    return d.json({ credit: await creditBalance(sb, partnerId), replayed: Boolean(error) }, error ? 200 : 201);
  }
  return d.err(405, "method_not_allowed");
}
