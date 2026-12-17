/**
 * Partner credit ledger (`rails_partner_credits`, dollars). Every row is one grant or one charge, named by a
 * `ref` that is unique per partner, so the same lookup or check is never charged twice. A charge never blocks
 * the customer's request: when it cannot be written it is logged and the request carries on.
 */
import type { z } from "zod";
import { toUnits } from "./economics";
import { CreditAdjustment, ngnToUsd, publicCredit, publicCreditRow, type CreditKind } from "./partner-credit";
import { usdFx } from "./usd-cards.server";

export async function creditBalance(sb: any, partnerId: string) {
  const { data, error } = await sb.rpc("rails_partner_credit_balance", { p_partner: partnerId });
  return error ? null : publicCredit(data);
}

/** Takes `usd` dollars from a partner's credit once per `ref`. True when this call wrote the charge. */
export async function chargeCredit(sb: any, partnerId: string, kind: CreditKind, usd: string, ref: string, details: Record<string, unknown> = {}): Promise<boolean> {
  try {
    if (toUnits(usd) <= 0n) return false;
    const { error } = await sb.from("rails_partner_credits").insert({ partner_id: partnerId, amount_usd: `-${usd}`, kind, ref, details });
    if (!error) return true;
    if (error.code !== "23505") console.error("partner credit charge not saved", kind, error.code ?? "unknown");
  } catch { console.error("partner credit charge not saved", kind); }
  return false;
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
