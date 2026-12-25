/**
 * Float cards (see card-float.ts): issuing a card paid from the company float, loading a card from the float,
 * answering the card provider's payment requests, and settling what it reports afterwards.
 * Router helpers arrive as `d`, so this module never imports the router.
 */
import { z } from "zod";
import { BRAND_REFUSAL, CardInput, CardTopupInput, CardWithdrawInput, brandOffered, cardRecord, cardRefused, ngnSettlementAccountId, publicCard, readsBalance, withBalance, sudoCardPayload, sudoFailure } from "./cards";
import { attachedSource, balanceAnswer, cardPurchaseFee, floatSettlement, gatewayAnswer, gatewayRequest, payable, publicWithdrawal, withdrawalParts } from "./card-float";
import { computeFee, fromUnits, ruleFor, toUnits, type FeeSchedule } from "./economics";
import { sudoWebhookToken } from "./card-events";
import { safeEqual, sudo, sudoConfigured } from "./providers.server";
import { withPricing } from "./pricing.server";
import { returnCardCash } from "./card-return.server";
import { closeTx, openTx, pooledBalance, type UsdCardDeps } from "./usd-cards.server";

type Partner = { id: string; fee_schedule: FeeSchedule };
type Deps = Pick<UsdCardDeps, "json" | "err" | "body" | "db" | "record" | "replay" | "transfer">;

const answer = (a: { status: number; body: unknown }) => Response.json(a.body, { status: a.status, headers: { "Cache-Control": "no-store" } });

/** The business's company float: its one pooled customer. */
export async function floatCustomer(sb: any, partnerId: string): Promise<{ id: string } | null> {
  const { data } = await sb.from("rails_customers").select("id").eq("partner_id", partnerId).eq("pooled", true).maybeSingle();
  return data?.id ? { id: data.id as string } : null;
}

/** What a float card may still spend; null when it cannot be read. */
export async function floatCardBalance(sb: any, cardId: string): Promise<string | null> {
  const { data, error } = await sb.rpc("rails_card_balance", { p_card: cardId });
  if (error || data === null || data === undefined) return null;
  try { return fromUnits(toUnits(String(data)), 2); } catch { return null; }
}

/** GET /cards/float: where the business stands, and the customer id its collections must name to add to the float. */
export async function floatSummary(sb: any, p: Partner, d: Deps): Promise<Response> {
  const float = await floatCustomer(sb, p.id);
  if (!float) return d.err(409, "float_not_set_up", "This business has no card float yet.");
  const left = await pooledBalance(sb, float.id);
  if (left === null) return d.err(503, "balance_unavailable");
  return d.json({ float: { customer_id: float.id, currency: "ngn", available_balance: fromUnits(left > 0n ? left : 0n, 2) }, card_price: fromUnits(computeFee("0", ruleFor("card_issuance", p.fee_schedule)), 2), load_fee: ruleFor("card_topup", p.fee_schedule) });
}

/** Takes a pending float charge back: closed as failed, so the float has the money again. */
const giveBack = (sb: any, tx: any, why: string) => closeTx(sb, tx, "failed", { refund: "refunded", refund_to: "float", reason: why });

/** POST /customers/:id/cards for a float business: the card's price comes out of the float, and the card spends only what is loaded onto it. */
export async function issueFloatCard(req: Request, p: Partner, c: any, d: Deps): Promise<Response> {
  const sb = await d.db();
  const b = await d.body(req, CardInput);
  if (b instanceof Response) return b;
  const { data: prev } = await sb.from("rails_cards").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
  if (prev) { const balance = readsBalance(prev) ? await floatCardBalance(sb, prev.id).catch(() => null) : null; return d.json({ card: withBalance(publicCard(prev), balance), balance, replayed: true }); }
  if (!brandOffered(b.brand)) return d.err(422, "card_brand_unavailable", BRAND_REFUSAL);
  const source = process.env["SUDO_GATEWAY_FUNDING_SOURCE_ID"];
  if (!sudoConfigured() || !source) return d.err(503, "cards_not_configured", "Float cards are not switched on yet.");
  const float = await floatCustomer(sb, p.id);
  if (!float) return d.err(409, "float_not_set_up", "This business has no card float yet.");
  const price = computeFee("0", ruleFor("card_issuance", p.fee_schedule));
  const before = await pooledBalance(sb, float.id);
  if (before === null) return d.err(503, "balance_unavailable");
  if (before < price) return d.err(402, "insufficient_float", `The card costs ₦${fromUnits(price, 2)}. Add money to the float first.`);

  // The pending row is the hold on the float; it stands only while the float, with it counted, is not below zero.
  const open = await openTx(d as UsdCardDeps, p, { kind: "card_issuance", provider: "sudo", customer_id: float.id, currency: "ngn", amount: "0", fee: price, idempotency_key: `card-${b.idempotency_key}`, status: "pending", details: { funding: "float", cardholder_id: c.id, fee_collection: "collected" } });
  if ("replayed" in open) return d.err(409, "card_in_progress", "A card request with this idempotency_key is already being handled.");
  const tx = open.tx;
  const left = await pooledBalance(sb, float.id);
  if (left === null || left < 0n) { await giveBack(sb, tx, "float"); return d.err(402, "insufficient_float", `The card costs ₦${fromUnits(price, 2)}. Add money to the float first.`); }

  let debit = process.env["SUDO_DEBIT_ACCOUNT_ID"] ?? null;
  if (!debit) { const a = await sudo("GET", "/accounts?type=account&page=0&limit=50"); debit = a.ok ? ngnSettlementAccountId(a.data) : null; }
  if (!debit) { await giveBack(sb, tx, "not_configured"); return d.err(503, "cards_not_configured", "No naira settlement account found for cards."); }
  const r = await sudo("POST", "/cards", sudoCardPayload(c.sudo_customer_id, debit, source, b.brand));
  // Recorded so a refusal can be explained later: statuses and the provider's words, never the request or the raw answer.
  const fail = sudoFailure(r);
  if (!r.ok || !r.data?.data?._id) console.warn("[rails] card not created", JSON.stringify({ partner: p.id, customer: c.id, step: "float", http: fail.http, body_status: fail.body_status, note: fail.note }));
  if (cardRefused(r)) { await giveBack(sb, tx, "refused"); return d.err(422, "card_failed", fail.message ?? "The card was not created. Nothing was charged."); }
  // No clear answer: a card may exist, so the charge stays held for Quarter to settle and nothing is asked twice.
  if (!r.ok || !r.data?.data?._id) { await closeTx(sb, tx, "pending", { reconcile: "card_unconfirmed" }); return d.err(502, "card_unconfirmed", "The card could not be confirmed. Do not ask again; Quarter will settle this request."); }

  const made = r.data.data;
  // A card that did not take the float's funding source would spend outside our approval: it is switched off, not kept.
  if (attachedSource(made) !== source) {
    await sudo("PUT", `/cards/${encodeURIComponent(String(made._id))}`, { status: "inactive" });
    await closeTx(sb, tx, "pending", { reconcile: "card_wrong_source" }, String(made._id));
    return d.err(502, "card_unconfirmed", "The card could not be confirmed. Do not ask again; Quarter will settle this request.");
  }
  const { data: row, error } = await sb.from("rails_cards").insert({ partner_id: p.id, customer_id: c.id, idempotency_key: b.idempotency_key, ...cardRecord(made), funding: "float" }).select("*").single();
  if (error || !row) { await closeTx(sb, tx, "pending", { reconcile: "card_not_saved" }, String(made._id)); return d.err(500, "card_store_failed"); }
  await closeTx(sb, tx, "successful", { card_id: row.id }, row.sudo_card_id);
  return d.json({ card: withBalance(publicCard(row), "0.00"), balance: "0.00", fee: fromUnits(price, 2), fee_collection: "collected" }, 201);
}

/**
 * POST /cards/:id/topup for a float card: the amount (and any load fee) leaves the float, the money is moved to
 * where cards settle, and only then is the card's balance raised. An unclear bank answer leaves the load pending.
 */
export async function loadFloatCard(req: Request, p: Partner, card: any, d: Deps): Promise<Response> {
  const sb = await d.db();
  const b = await d.body(req, CardTopupInput);
  if (b instanceof Response) return b;
  const prev = await d.replay(p, b.idempotency_key);
  if (prev) return prev.kind === "card_topup" ? d.json({ transaction: prev, replayed: true }) : d.err(409, "idempotency_key_reused", "This idempotency_key was used for something else.");
  if (card.status !== "active") return d.err(409, "card_not_active");
  const amount = toUnits(b.amount);
  if (amount <= 0n) return d.err(400, "invalid_amount");
  const float = await floatCustomer(sb, p.id);
  if (!float) return d.err(409, "float_not_set_up", "This business has no card float yet.");
  const from = process.env["SAFEHAVEN_REVENUE_ACCOUNT"], to = process.env["SUDO_SETTLEMENT_BANK_ACCOUNT"];
  if (!from || !to) return d.err(503, "cards_not_configured", "Card funding account is not set.");
  const fee = computeFee(b.amount, ruleFor("card_topup", p.fee_schedule));
  const before = await pooledBalance(sb, float.id);
  if (before === null) return d.err(503, "balance_unavailable");
  const short = () => d.err(402, "insufficient_float", `Needs ₦${fromUnits(amount + fee, 2)} in the float${fee > 0n ? `, including the ₦${fromUnits(fee, 2)} fee` : ""}.`);
  if (before < amount + fee) return short();

  const open = await openTx(d as UsdCardDeps, p, { kind: "card_topup", provider: "sudo", customer_id: float.id, currency: "ngn", amount: b.amount, fee, idempotency_key: b.idempotency_key, status: "pending", details: { funding: "float", card_id: card.id, cardholder_id: card.customer_id, fee_collection: "collected", card_funding: "owed" } });
  if ("replayed" in open) return d.json({ transaction: open.replayed, replayed: true });
  const tx = open.tx;
  const left = await pooledBalance(sb, float.id);
  if (left === null || left < 0n) { await giveBack(sb, tx, "float"); return short(); }

  const moved = from === to ? "confirmed" : await d.transfer(from, to, amount, `${b.idempotency_key}-float`, "Card float");
  if (moved === "failed") { await giveBack(sb, tx, "transfer_refused"); return d.err(502, "card_load_failed", "The money could not be moved, so the card was not loaded and the float was not charged."); }
  if (moved === "uncertain") return d.json({ transaction: await closeTx(sb, tx, "pending", { reconcile: "transfer_unconfirmed" }), reconciliation_required: true }, 202);
  const { error } = await sb.rpc("rails_card_load", { p_card: card.id, p_amount: Number(fromUnits(amount, 2)), p_ref: tx.id });
  if (error) return d.json({ transaction: await closeTx(sb, tx, "pending", { reconcile: "card_not_credited" }), reconciliation_required: true }, 202);
  const done = await closeTx(sb, tx, "successful", { card_funding: "funded" });
  return d.json({ transaction: done, card_balance: await floatCardBalance(sb, card.id) }, 201);
}

/**
 * POST /cards/:id/withdraw for a float card: money comes off the card and goes back to the company float, less the
 * fee. The card is debited in one database step that also checks its free balance, once per request; the float
 * grows only when the bank confirms the backing cash returned and the request is marked done. A repeat with the same idempotency_key finishes a request that
 * stopped part-way instead of starting another.
 */
export async function withdrawFloatCard(req: Request, p: Partner, card: any, d: Deps): Promise<Response> {
  const sb = await d.db();
  const b = await d.body(req, CardWithdrawInput);
  if (b instanceof Response) return b;
  const mine = (row: any) => row?.kind === "card_withdrawal" && row?.details?.card_id === card.id;
  const prev = await d.replay(p, b.idempotency_key);
  if (prev) return mine(prev) ? finishWithdrawal(sb, p, card, prev, d, true) : d.err(409, "idempotency_key_reused", "This idempotency_key was used for something else.");
  if (card.status !== "active" && card.status !== "inactive") return d.err(409, "card_not_ready", "Money can only be taken off a card that is active or frozen.");
  const float = await floatCustomer(sb, p.id);
  if (!float) return d.err(409, "float_not_set_up", "This business has no card float yet.");
  const amount = toUnits(b.amount), fee = computeFee(b.amount, ruleFor("card_withdrawal", p.fee_schedule));
  const parts = withdrawalParts(amount, fee);
  if (!parts) return d.err(400, "amount_too_small", `Take out more than the ₦${fromUnits(fee, 2)} fee.`);
  const have = await floatCardBalance(sb, card.id);
  if (have === null) return d.err(503, "balance_unavailable", "The card's balance could not be read. Nothing was taken.");
  if (toUnits(have) < amount) return d.err(402, "insufficient_card_balance", `The card holds ₦${have}. Nothing was taken.`);

  // A pending row adds nothing to the float; it only marks the request so a repeat finds it.
  const open = await openTx(d as UsdCardDeps, p, { kind: "card_withdrawal", provider: "sudo", customer_id: float.id, currency: "ngn", amount: parts.taken, fee, idempotency_key: b.idempotency_key, status: "pending", details: { funding: "float", card_id: card.id, cardholder_id: card.customer_id, fee_collection: "collected", returned_to: "float", returned: parts.returned } });
  if ("replayed" in open) return mine(open.replayed) ? finishWithdrawal(sb, p, card, open.replayed, d, true) : d.err(409, "idempotency_key_reused", "This idempotency_key was used for something else.");
  return finishWithdrawal(sb, p, card, open.tx, d, false);
}

async function finishWithdrawal(sb: any, p: Partner, card: any, tx: any, d: Deps, replayed: boolean): Promise<Response> {
  const shown = async (row: any, status: number, extra: Record<string, unknown> = {}) => d.json({ transaction: publicWithdrawal(row), withdrawn: Number(row.amount).toFixed(2), fee: Number(row.fee).toFixed(2), returned: (Number(row.amount) - Number(row.fee)).toFixed(2), returned_to: "float", card_balance: await floatCardBalance(sb, card.id), ...(replayed ? { replayed: true } : {}), ...extra }, status);
  if (tx.status === "successful") return shown(tx, 200);
  if (tx.status !== "pending") {
    // A request closed as refused is believed only while the card's own record shows nothing was taken for it.
    const { data: line, error: lineError } = await sb.from("rails_card_ledger").select("id").eq("card_id", card.id).eq("kind", "unload").eq("ref", tx.id).maybeSingle();
    if (lineError) return d.err(503, "balance_unavailable", "The card's record could not be read. Repeat the request with the same idempotency_key.");
    if (!line) return d.json({ transaction: publicWithdrawal(tx), replayed: true, error: "card_withdrawal_failed", message: "Nothing was taken off the card. Use a new idempotency_key to try again." }, 409);
    const fee = (Number(tx.amount) - Number(tx.details?.returned ?? tx.amount)).toFixed(2);
    const { data: mended, error: mendError } = await sb.from("rails_transactions").update({ status: "pending", fee, partner_share: "0.00", platform_share: fee, details: { ...(tx.details ?? {}), card_debit: "taken" }, updated_at: new Date().toISOString() }).eq("id", tx.id).select("*").maybeSingle();
    if (mendError || !mended) return d.err(503, "transaction_store_unavailable", "Repeat the request with the same idempotency_key.");
    return finishWithdrawal(sb, p, card, mended, d, true);
  }
  const waiting = () => d.json({ transaction: publicWithdrawal(tx), reconciliation_required: true, message: "This is being processed. Repeat the request with the same idempotency_key to finish it; never start a new one for the same money." }, 202);
  const { data, error } = await sb.rpc("rails_card_unload", { p_card: card.id, p_partner: p.id, p_amount: Number(tx.amount), p_ref: tx.id });
  // No clear answer: the card may or may not have been debited, so the request stays open and nothing is given to the float.
  if (error || !data || typeof data.taken !== "boolean") return waiting();
  const now = new Date().toISOString();
  if (data.taken !== true) {
    // Only a request still open is closed as refused: one that another call has finished stays finished.
    const { data: closed } = await sb.from("rails_transactions").update({ status: "failed", fee: 0, partner_share: 0, platform_share: 0, details: { ...(tx.details ?? {}), reason: String(data.reason ?? "refused") }, updated_at: now }).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
    if (!closed) return waiting();
    return data.reason === "insufficient_funds" ? d.err(402, "insufficient_card_balance", "The card does not hold that much. Nothing was taken.") : d.err(409, "card_withdrawal_failed", "Nothing was taken off the card.");
  }
  // First persist the card debit, still pending. The float must not grow before the backing cash returns.
  const { data: debited, error: debitError } = await sb.from("rails_transactions").update({ details: { ...(tx.details ?? {}), card_debit: "taken" }, updated_at: now }).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
  if (debitError || !debited) return waiting();
  const returned = await returnCardCash(sb, debited);
  tx = returned.row;
  if (!returned.confirmed) return waiting();
  const { data: done, error: saveError } = await sb.from("rails_transactions").update({ status: "successful" }).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
  if (saveError || !done) return waiting();
  return shown(done, replayed ? 200 : 201);
}

/** Existing authenticated watchdog: finish saved withdrawals, including a crash just after unloading the card. */
export async function sweepCardWithdrawals(sb: any) {
  const { data, error } = await sb.from("rails_transactions").select("*").eq("kind", "card_withdrawal").eq("status", "pending").order("updated_at", { ascending: true }).order("id", { ascending: true }).limit(20);
  if (error) return;
  const d = { json: (v: unknown, status = 200) => Response.json(v, { status }), err: (status: number, code: string) => Response.json({ error: code }, { status }) } as Deps;
  for (const tx of data ?? []) {
    try {
      const { data: card } = await sb.from("rails_cards").select("*").eq("id", tx.details?.card_id).eq("partner_id", tx.partner_id).eq("funding", "float").maybeSingle();
      await sb.from("rails_transactions").update({ updated_at: new Date().toISOString() }).eq("id", tx.id).eq("status", "pending");
      if (card) await finishWithdrawal(sb, { id: tx.partner_id, fee_schedule: {} as FeeSchedule }, card, tx, d, true);
    } catch { console.error("[rails] card cash return still waiting", tx.id); }
  }
}

/** PATCH /admin/card-loads/:id — Quarter's owner settles a float load the bank never answered clearly. */
export async function settleFloatLoad(sb: any, id: string, status: "successful" | "failed", d: Pick<Deps, "json" | "err">): Promise<Response> {
  const { data: tx, error } = await sb.from("rails_transactions").select("*").eq("id", id).eq("kind", "card_topup").maybeSingle();
  if (error) return d.err(503, "transaction_store_unavailable");
  if (!tx || tx.details?.funding !== "float") return d.err(404, "not_found");
  if (tx.status !== "pending") return d.err(409, "already_settled");
  const now = new Date().toISOString();
  if (status === "successful") {
    const { error: loadError } = await sb.rpc("rails_card_load", { p_card: tx.details.card_id, p_amount: Number(tx.amount), p_ref: tx.id });
    if (loadError) return d.err(503, "card_balance_unavailable");
  }
  const patch = status === "successful"
    ? { status, details: { ...tx.details, card_funding: "funded", settled_by: "owner" }, updated_at: now }
    : { status, fee: 0, partner_share: 0, platform_share: 0, details: { ...tx.details, refund: "refunded", refund_to: "float", settled_by: "owner" }, updated_at: now };
  const { data: row } = await sb.from("rails_transactions").update(patch).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
  return row ? d.json({ transaction: row }) : d.err(409, "already_settled");
}

/**
 * The card provider asking, as a payment happens, whether to let it through. Answered from the card's own balance
 * in one database step that also holds the money. Anything that cannot be decided is refused.
 */
export async function handleCardGateway(req: Request, raw: string, db: () => Promise<any>): Promise<Response> {
  const expected = process.env["SUDO_GATEWAY_TOKEN"] ?? "";
  const got = sudoWebhookToken(req.headers.get("authorization"), null);
  if (expected.length < 16 || !safeEqual(got, expected)) return Response.json({ error: "bad_token" }, { status: 401 });
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return answer(gatewayAnswer({ approved: false, reason: "invalid_request" })); }
  const ask = gatewayRequest(payload);
  if (!ask) return answer(gatewayAnswer({ approved: false, reason: "invalid_request" }));
  const sb = await db();
  if (ask.kind === "balance") {
    const { data, error } = await sb.rpc("rails_card_gateway_balance", { p_sudo_card: ask.sudoCardId });
    return answer(balanceAnswer(error ? null : data));
  }
  if (!payable(ask)) return answer(gatewayAnswer({ approved: false, reason: "not_allowed" }));
  // Price Quarter's part from the business's own rules. The provider's fee and VAT are inside the total, never added twice.
  const { data: owned, error: ownedError } = await sb.from("rails_cards").select("partner_id").eq("sudo_card_id", ask.sudoCardId).maybeSingle();
  if (ownedError || !owned?.partner_id) return answer(gatewayAnswer({ approved: false, reason: "unknown_card" }));
  const { data: partner, error: partnerError } = await sb.from("rails_partners").select("id, revenue_share_pct, fee_schedule, markups").eq("id", owned.partner_id).maybeSingle();
  if (partnerError || !partner) return answer(gatewayAnswer(null));
  const priced = await withPricing(sb, partner);
  const target = computeFee("0", ruleFor("card_purchase", priced.fee_schedule));
  const fee = cardPurchaseFee(target, Number(ask.details["provider_fee"] ?? 0), Number(ask.details["provider_vat"] ?? 0));
  const details = { ...ask.details, quarter_fee: fee.quarterFee, total_card_fee: fee.totalFee };
  const { data, error } = await sb.rpc("rails_card_authorize", { p_sudo_card: ask.sudoCardId, p_amount: ask.amount, p_auth: ask.authId, p_details: details });
  if (error) { console.error("card_gateway_unavailable", error.code ?? "error"); return answer(gatewayAnswer(null)); }
  return answer(gatewayAnswer(data));
}

/** Applies a card alert to a float card's balance and records Quarter's processing margin once per completed payment. */
export async function settleFloatCard(sb: any, cardId: string, payload: unknown): Promise<{ ok: boolean; quarterFee: string | null }> {
  const s = floatSettlement(payload);
  if (!s) return { ok: true, quarterFee: null };
  const { data, error } = await sb.rpc("rails_card_settle", { p_card: cardId, p_event: s.event, p_auth: s.auth, p_tx: s.tx, p_amount: s.amount });
  if (error || !data) return { ok: false, quarterFee: null };
  const quarterFee = s.event === "capture" && Number(data.quarter_fee) > 0 ? Number(data.quarter_fee).toFixed(2) : null;
  if (s.event === "capture" && quarterFee && data.partner_id && data.customer_id) {
    const totalFee = (s.providerFee + s.providerVat + Number(quarterFee)).toFixed(2);
    // The provider's amount plus Quarter's margin is exactly what left the card. The margin stays with Quarter;
    // the provider's own charge and VAT are not counted as Quarter revenue.
    const { error: feeError } = await sb.from("rails_transactions").insert({
      partner_id: data.partner_id, customer_id: data.customer_id, kind: "card_purchase", provider: "sudo",
      provider_ref: s.tx, idempotency_key: `card-purchase-${s.tx ?? s.auth}`, currency: "ngn",
      amount: s.amount.toFixed(2), fee: quarterFee, partner_share: "0.00", platform_share: quarterFee,
      status: "successful",
      details: { funding: "float", card_id: cardId, authorization_id: s.auth, fee_collection: "collected", provider_fee: s.providerFee.toFixed(2), provider_vat: s.providerVat.toFixed(2), quarter_fee: quarterFee, total_card_fee: totalFee },
    });
    // A repeated provider event must not record the same margin twice; any other failure is retried with the event.
    if (feeError && feeError.code !== "23505") return { ok: false, quarterFee };
  }
  return { ok: true, quarterFee };
}

/**
 * GET /admin/card-settlement — the account that backs every card payment, for Quarter's owner: its number and
 * what it holds, read live from the bank and from the card provider (the provider's list figure is not live, so
 * its balance route is asked). A payment is refused by the provider before Quarter is asked when this runs dry.
 */
export async function cardSettlement(d: Pick<Deps, "json" | "err">): Promise<Response> {
  const number = process.env["SUDO_SETTLEMENT_BANK_ACCOUNT"] ?? null;
  const { ownAccount } = await import("./crypto-ramp.server");
  let id = process.env["SUDO_DEBIT_ACCOUNT_ID"] ?? null;
  const [bank, list] = await Promise.all([ownAccount(number), id ? Promise.resolve(null) : sudo("GET", "/accounts?type=account&page=0&limit=50")]);
  if (!id && list?.ok) id = ngnSettlementAccountId(list.data);
  const live = id ? await sudo("GET", `/accounts/${encodeURIComponent(id)}/balance`) : null;
  const atProvider = live?.ok && Number.isFinite(Number(live.data?.data?.availableBalance)) ? Number(live.data.data.availableBalance).toFixed(2) : null;
  if (!number && !bank && atProvider === null) return d.err(503, "cards_not_configured");
  return d.json({ account_number: number, account_name: bank?.name ?? null, bank: "Safe Haven MFB", bank_balance: bank ? fromUnits(bank.balance, 2) : null, card_balance: atProvider });
}

const FloatTopup = z.object({ amount: z.string().regex(/^\d+(\.0{1,2})?$/, 'Whole naira only; e.g. "5000.00"'), idempotency_key: z.string().min(8).max(100).regex(/^[A-Za-z0-9_.:-]+$/), validity_minutes: z.number().int().min(5).max(1440).optional() }).strict();
/**
 * POST /cards/float/topups and GET /cards/float/topups/:id — a bank transfer into the float. These are collections
 * whose customer is always the business's own float, so a caller can never aim one at somebody else's account.
 */
export async function floatTopup(req: Request, m: string, id: string | null, p: Partner, d: Deps): Promise<Response> {
  const sb = await d.db();
  const float = await floatCustomer(sb, p.id);
  if (!float) return d.err(409, "float_not_set_up", "This business has no card float yet.");
  const { handleCollections } = await import("./collections.server");
  if (m === "GET") {
    const { data: row } = id && /^[0-9a-f-]{36}$/i.test(id) ? await sb.from("rails_collections").select("id").eq("partner_id", p.id).eq("customer_id", float.id).eq("id", id).maybeSingle() : { data: null };
    if (!row) return d.err(404, "not_found");
    return handleCollections(new Request(req.url, { method: "GET" }), ["collections", row.id], p.id);
  }
  const b = await d.body(req, FloatTopup);
  if (b instanceof Response) return b;
  const body = { customer_id: float.id, amount: b.amount, external_reference: `float-${b.idempotency_key}`.slice(0, 100), idempotency_key: b.idempotency_key, ...(b.validity_minutes ? { validity_minutes: b.validity_minutes } : {}) };
  return handleCollections(new Request(req.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), ["collections"], p.id);
}
