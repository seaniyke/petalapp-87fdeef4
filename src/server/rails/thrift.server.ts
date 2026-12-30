/**
 * Thrift groups for a business's customers: `/customers/:id/thrift…`. The database decides who is in a group,
 * whose turn it is and whether a round is paid (migration 0117); this file only asks it, and pays a round through
 * the ordinary in-app transfer under the key the database handed out, so a round can never be paid twice.
 */
import { ThriftCreateInput, ThriftJoinInput, lagosToday } from "@/lib/quarter-thrift";
import { fromUnits, markupOf, type FeeSchedule } from "./economics";
import { z } from "zod";
import { pageLimit } from "@/lib/paging";

type Partner = { id: string; fee_schedule: FeeSchedule };
export type ThriftDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  db: () => Promise<any>;
  customerOf: (id: string) => Promise<any>;
  transfer: (from: string, to: string, amount: bigint, ref: string, narration: string) => Promise<"confirmed" | "failed" | "uncertain">;
  forward: (id: string, event: unknown) => Promise<boolean>;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Refusals a person can do something about; anything else is the store being unreachable. */
const STATUS: Record<string, number> = { thrift_off: 403, verify_first: 403, customer_on_hold: 403, not_allowed: 403, not_found: 404, no_such_group: 404, too_many: 429 };

export async function handleThrift(req: Request, m: string, seg: string[], p: Partner, d: ThriftDeps): Promise<Response> {
  const id = seg[1] ?? "";
  if (!UUID.test(id) || seg.length > 5) return d.err(404, "not_found");
  const sb = await d.db(), today = lagosToday(Date.now());
  const customer = await d.customerOf(id);
  if (!customer) return d.err(404, "customer_not_found");
  const said = (r: { data: any; error: any }, okStatus = 200): Response => {
    if (r.error || !r.data) return d.err(503, "thrift_unavailable");
    if (r.data.ok === false) return d.err(STATUS[String(r.data.error)] ?? 422, String(r.data.error));
    return d.json(r.data, okStatus);
  };
  const sent = async <T,>(schema: z.ZodType<T>): Promise<T | null> => { try { const b = schema.safeParse(await req.json()); return b.success ? b.data : null; } catch { return null; } };

  if (seg.length === 3 && m === "GET") {
    const { data: on, error: e0 } = await sb.from("rails_partners").select("thrift").eq("id", p.id).maybeSingle();
    if (e0) return d.err(503, "thrift_unavailable");
    if (!on?.thrift) return d.err(403, "thrift_off");
    const { data, error } = await sb.rpc("rails_thrift_mine", { p_partner: p.id, p_customer: id, p_today: today });
    if (error || !Array.isArray(data)) return d.err(503, "thrift_unavailable");
    const rule = p.fee_schedule.wallet_transfer;
    return d.json({ groups: data.map((g: any) => ({ ...g, fee: fromUnits(rule ? markupOf(String(g.amount), rule) : 0n, 2) })) });
  }
  if (seg.length === 3 && m === "POST") {
    const b = await sent(ThriftCreateInput);
    if (!b) return d.err(422, "invalid");
    return said(await sb.rpc("rails_thrift_create", { p_partner: p.id, p_customer: id, p_name: b.name, p_amount: b.amount, p_frequency: b.frequency, p_slots: b.slots, p_order: b.order }), 201);
  }
  if (seg.length === 4 && seg[3] === "join" && m === "POST") {
    const b = await sent(ThriftJoinInput);
    if (!b) return d.err(422, "invalid");
    return said(await sb.rpc("rails_thrift_join", { p_partner: p.id, p_customer: id, p_code: b.code }));
  }
  const group = seg[3] ?? "";
  if (seg.length !== 5 || m !== "POST" || !UUID.test(group)) return d.err(404, "not_found");
  if (seg[4] === "start") return said(await sb.rpc("rails_thrift_start", { p_partner: p.id, p_customer: id, p_group: group, p_today: today }));
  if (seg[4] === "leave") {
    const b = await sent(z.object({ member: z.string().uuid().optional() }).strict());
    if (!b) return d.err(422, "invalid");
    return said(await sb.rpc("rails_thrift_leave", { p_partner: p.id, p_customer: id, p_group: group, p_member: b.member ?? id }));
  }
  if (seg[4] !== "pay") return d.err(404, "not_found");
  const b = await sent(z.object({ round: z.number().int().min(1).max(30) }).strict());
  if (!b) return d.err(422, "invalid");
  const { data: claim, error } = await sb.rpc("rails_thrift_claim_payment", { p_partner: p.id, p_customer: id, p_group: group, p_round: b.round, p_today: today });
  if (error || !claim) return d.err(503, "thrift_unavailable");
  if (claim.result === "paid") return d.json({ status: "paid" });
  if (claim.result === "pending") return d.json({ status: "processing" }, 202);
  if (claim.result !== "pay") return d.err(STATUS[String(claim.result)] ?? 422, String(claim.result));
  // The payment itself: the same in-app transfer every customer uses, under the key the database handed out.
  const inner = new Request(new URL("/transfers/wallet", req.url), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ customer_id: id, to_customer_id: claim.to, amount: claim.amount, idempotency_key: claim.key, narration: `${String(claim.name).slice(0, 60)} round ${b.round}` }),
  });
  const res = await (await import("./wallet.server")).handleCustomerTransfers(inner, ["transfers", "wallet"], p, { transfer: d.transfer, forward: d.forward });
  let out: any = null;
  try { out = await res.json(); } catch { /* an empty answer is treated as unclear below */ }
  const state = out?.transaction?.status;
  if (state === "successful") return d.json({ status: "paid" }, 201);
  if (res.status === 202 || state === "pending") return d.json({ status: "processing" }, 202);
  // Unreadable answers are never called a refusal: the round shows as it really is on the next read.
  if (!out || res.status >= 500) return d.json({ error: out?.error ?? "payment_unconfirmed" }, res.status >= 500 ? res.status : 503);
  return d.json({ ...out, error: out.error ?? "payment_failed" }, res.status === 200 ? 422 : res.status);
}

/**
 * The business's own view of its groups: `GET /thrift/groups` (a page at a time, most overdue first) and
 * `GET /thrift/groups/:id` (members, rounds and who has not paid). Read only: a group is run by its members.
 */
export async function handleThriftDesk(req: Request, m: string, seg: string[], p: { id: string }, d: Pick<ThriftDeps, "json" | "err" | "db">): Promise<Response> {
  if (m !== "GET" || seg.length > 3) return d.err(404, "not_found");
  const sb = await d.db(), today = lagosToday(Date.now());
  if (seg.length === 2) {
    const q = new URL(req.url).searchParams, limit = pageLimit(q.get("limit")), offset = Math.max(0, Math.min(1_000_000, Math.trunc(Number(q.get("offset")) || 0)));
    const { data, error } = await sb.rpc("rails_thrift_partner_groups", { p_partner: p.id, p_today: today, p_offset: offset, p_limit: limit });
    if (error || !data || !Array.isArray(data.groups)) return d.err(503, "thrift_unavailable");
    return d.json({ ...data, limit, offset });
  }
  const group = seg[2] ?? "";
  if (!UUID.test(group)) return d.err(404, "not_found");
  const { data, error } = await sb.rpc("rails_thrift_partner_group", { p_partner: p.id, p_group: group, p_today: today });
  if (error) return d.err(503, "thrift_unavailable");
  return data ? d.json(data) : d.err(404, "no_such_group");
}
