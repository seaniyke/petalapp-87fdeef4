/**
 * Partner wallet routes. Cash (earnings) is read from `rails_partner_wallet`; a cash-out is reserved in the
 * database first (`rails_reserve_partner_payout`: one row per key, never more than the earnings), then paid from
 * the platform Safe Haven account to the partner's registered account only. An unclear bank answer leaves the
 * row pending (still held) for the owner to settle; it is never sent again automatically.
 */
import type { z } from "zod";
import { fromUnits, ruleFor, toUnits, type FeeSchedule } from "./economics";
import { creditBalance } from "./partner-credit.server";
import { PayoutInput, PayoutResolution, SettlementInput, payoutCost, publicCash, publicPayout, publicSettlement, sameAccountName } from "./partner-wallet";

type Outcome = "confirmed" | "failed" | "uncertain";
export type WalletDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T>(req: Request, schema: z.ZodType<T>) => Promise<T | Response>;
  db: () => Promise<any>;
  resolveBank: (bankCode: string, account: string) => Promise<{ name: string | null; session: string } | null>;
  sendBank: (from: string, session: string, bankCode: string, to: string, amount: bigint, ref: string, narration: string) => Promise<Outcome>;
};
type Partner = { id: string; fee_schedule: FeeSchedule };

const SETTLEMENT = "id, owner_user_id, settlement_bank_code, settlement_bank_name, settlement_account_number, settlement_account_name";
/** The platform's own naira account that partner cash-outs are paid from. */
const sourceAccount = () => process.env["SAFEHAVEN_REVENUE_ACCOUNT"] || null;

async function settle(sb: any, id: string, status: "successful" | "failed", details: Record<string, unknown>) {
  const { data } = await sb.from("rails_partner_payouts").update({ status, details, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "pending").select("*").maybeSingle();
  // A cash-out that ended without being sent: the owner is told, and that the earnings are available again.
  if (data?.status === "failed") await (await import("./owner-notice.server")).emailCashOutFailed(sb, data);
  return data;
}

/** Partner-key routes: GET /wallet, GET /payouts, POST /payouts. Null when the path is not one of them. */
export async function handlePartnerWallet(req: Request, m: string, seg: string[], p: Partner, d: WalletDeps): Promise<Response | null> {
  const is = (...parts: string[]) => seg.length === parts.length && parts.every((x, i) => x === seg[i]);
  if (!(is("wallet") || is("payouts"))) return null;
  const sb = await d.db();

  if (m === "GET" && is("wallet")) {
    const [{ data: row }, { data: cash, error }] = await Promise.all([
      sb.from("rails_partners").select(SETTLEMENT).eq("id", p.id).maybeSingle(),
      sb.rpc("rails_partner_wallet", { p_partner: p.id }),
    ]);
    if (error) return d.err(503, "wallet_unavailable");
    let credits: { linked: boolean; balance: number | null } = { linked: false, balance: null };
    if (row?.owner_user_id) {
      const { data: bal, error: e } = await sb.rpc("available_credits", { _user_id: row.owner_user_id });
      credits = { linked: true, balance: e || bal == null ? null : Number(bal) };
    }
    const fee = payoutCost("0", p.fee_schedule).fee;
    return d.json({ cash: publicCash(cash), settlement_account: publicSettlement(row ?? {}), payout_fee: { currency: "ngn", rule: ruleFor("partner_payout", p.fee_schedule), flat: fromUnits(fee, 2) }, credits, credit: await creditBalance(sb, p.id) });
  }

  if (m === "GET" && is("payouts")) {
    // Newest first, a page at a time (`limit` up to 100, `offset`), with the number there are in all.
    const u = new URL(req.url);
    const limit = Math.min(100, Math.max(1, Math.floor(Number(u.searchParams.get("limit") ?? 100)) || 100));
    const offset = Math.max(0, Math.floor(Number(u.searchParams.get("offset") ?? 0)) || 0);
    const { data, count } = await sb.from("rails_partner_payouts").select("*", { count: "exact" }).eq("partner_id", p.id).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + limit - 1);
    return d.json({ data: (data ?? []).map(publicPayout), total: count ?? null, limit, offset });
  }

  if (m === "POST" && is("payouts")) {
    const b = await d.body(req, PayoutInput);
    if (b instanceof Response) return b;
    const cost = payoutCost(b.amount, p.fee_schedule);
    if (cost.amount <= 0n) return d.err(422, "invalid_amount");
    const from = sourceAccount();
    if (!from) return d.err(503, "payouts_not_configured");
    const { data: res, error } = await sb.rpc("rails_reserve_partner_payout", { p_partner: p.id, p_amount: fromUnits(cost.amount, 2), p_fee: fromUnits(cost.fee, 2), p_key: b.idempotency_key });
    if (error || !res) return d.err(503, "wallet_unavailable");
    if (res.error === "insufficient_earnings") return d.json({ error: "insufficient_earnings", available: fromUnits(toUnits(String(res.available ?? "0")), 2), needed: fromUnits(cost.total, 2) }, 422);
    if (res.error === "settlement_account_not_set") return d.err(409, "settlement_account_not_set", "No payout bank account is registered for this partner yet.");
    if (res.error) return d.err(422, String(res.error));
    const row = res.payout;
    if (res.replayed) return d.json({ payout: publicPayout(row), replayed: true });

    // Nothing has left yet: any stop before the transfer releases the hold.
    const found = await d.resolveBank(row.bank_code, row.account_number);
    if (!found) {
      await settle(sb, row.id, "failed", { reason: "account_lookup_failed" });
      return d.err(502, "payout_account_unavailable", "The payout account could not be confirmed with the bank. Nothing was sent.");
    }
    if (!sameAccountName(row.account_name, found.name)) {
      await settle(sb, row.id, "failed", { reason: "account_name_changed" });
      return d.err(409, "settlement_account_changed", "The payout account no longer matches the registered name. Nothing was sent.");
    }
    const outcome = await d.sendBank(from, found.session, row.bank_code, row.account_number, cost.amount, `ppo-${row.id}`, "Partner earnings payout");
    if (outcome === "confirmed") {
      const paid = await settle(sb, row.id, "successful", { reference: `ppo-${row.id}` });
      if (paid) await (await import("./owner-notice.server")).emailCashOut(sb, paid);
      return d.json({ payout: publicPayout(paid ?? { ...row, status: "successful" }) }, 201);
    }
    if (outcome === "failed") {
      await settle(sb, row.id, "failed", { reason: "bank_refused" });
      return d.err(502, "payout_failed", "The bank refused the payout. Nothing was sent and the earnings are available again.");
    }
    await sb.from("rails_partner_payouts").update({ details: { reference: `ppo-${row.id}`, bank_answer: "unconfirmed" }, updated_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending");
    return d.json({ payout: publicPayout(row), message: "The bank has not confirmed this payout yet. It stays held until it is confirmed or cancelled; do not send it again." }, 202);
  }
  return d.err(405, "method_not_allowed");
}

/** Master-key routes: a partner's payout account and wallet, and settling a cash-out the bank left unconfirmed. */
export async function handleWalletAdmin(req: Request, m: string, seg: string[], d: WalletDeps): Promise<Response | null> {
  const sb = await d.db();
  if (seg[1] === "partners" && seg.length === 4 && seg[3] === "settlement-account" && m === "PUT") {
    const b = await d.body(req, SettlementInput);
    if (b instanceof Response) return b;
    const found = await d.resolveBank(b.bank_code, b.account_number);
    if (!found?.name) return d.err(422, "account_not_found", "The bank could not confirm this account.");
    const { data, error } = await sb.from("rails_partners").update({ settlement_bank_code: b.bank_code, settlement_account_number: b.account_number, settlement_account_name: found.name, settlement_bank_name: null, updated_at: new Date().toISOString() }).eq("id", seg[2]).select(SETTLEMENT).maybeSingle();
    if (error) return d.err(500, "db_error", error.message);
    return data ? d.json({ settlement_account: publicSettlement(data) }) : d.err(404, "not_found");
  }
  if (seg[1] === "partners" && seg.length === 4 && seg[3] === "wallet" && m === "GET") {
    const [{ data: row }, { data: cash, error }] = await Promise.all([
      sb.from("rails_partners").select(SETTLEMENT).eq("id", seg[2]).maybeSingle(),
      sb.rpc("rails_partner_wallet", { p_partner: seg[2] }),
    ]);
    if (!row) return d.err(404, "not_found");
    if (error) return d.err(503, "wallet_unavailable");
    return d.json({ cash: publicCash(cash), settlement_account: publicSettlement(row), credits_account: row.owner_user_id ?? null, credit: await creditBalance(sb, seg[2]!) });
  }
  if (seg[1] === "payouts" && seg.length === 2 && m === "GET") {
    const status = new URL(req.url).searchParams.get("status");
    let q = sb.from("rails_partner_payouts").select("*").order("created_at", { ascending: false }).limit(200);
    if (status) q = q.eq("status", status);
    const { data } = await q;
    return d.json({ data: (data ?? []).map((r: any) => ({ ...publicPayout(r), partner_id: r.partner_id, details: r.details })) });
  }
  if (seg[1] === "payouts" && seg.length === 3 && m === "PATCH") {
    const b = await d.body(req, PayoutResolution);
    if (b instanceof Response) return b;
    const row = await settle(sb, seg[2]!, b.status, { resolved_by: "owner", ...(b.note ? { note: b.note } : {}) });
    if (row?.status === "successful") await (await import("./owner-notice.server")).emailCashOut(sb, row);
    return row ? d.json({ payout: publicPayout(row) }) : d.err(409, "payout_not_pending");
  }
  return null;
}
