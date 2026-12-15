/**
 * USD accounts (Maplerad). A customer applies, passes Maplerad's hosted identity check, and gets US account
 * details in their own name. Dollars paid in land in the platform's Maplerad balance and are credited to the
 * customer on the Rails ledger (`rails_usd_balance`), less the receiving fee. Dollars leave only by conversion:
 * naira is paid from the platform's own Safe Haven account into the customer's account at the live rate less
 * the margin. The pending ledger row is the hold; a payout the bank did not confirm is never re-sent.
 */
import { USD_FX_SPREAD_BPS, computeFee, fromUnits, ruleFor, toUnits, usdToNgn, type FeeSchedule } from "./economics";
import { pooledBalanceUnits } from "./pooled";
import { maplerad, mapleradConfigured } from "./providers.server";
import { definiteRefusal } from "./usd-cards";
import { closeTx, openTx, settlementAccount, usdFx, type UsdCardDeps } from "./usd-cards.server";
import {
  UsdAccountInput, UsdConvertInput, accountDetails, depositFee, enrollPayload, publicUsdAccount, publicUsdBalance, reasons, requestStatus,
  usdDeposit, type UsdAccountEvent,
} from "./usd-accounts";

type Partner = { id: string; fee_schedule: FeeSchedule };
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const said = (r: { data: any }) => str(r.data?.message)?.slice(0, 300) ?? "The provider refused the request.";
const refused = (r: { ok: boolean; status: number; data: any }) => definiteRefusal(r) || (r.ok && r.data?.status === false);

/** Dollars the customer holds on the ledger; null when it cannot be read. */
export async function usdBalance(sb: any, customerId: string): Promise<bigint | null> {
  const { data, error } = await sb.rpc("rails_usd_balance", { p_customer: customerId });
  return error ? null : pooledBalanceUnits(data);
}

const accountOf = async (sb: any, customerId: string) => (await sb.from("rails_usd_accounts").select("*").eq("customer_id", customerId).maybeSingle()).data as any | null;
const save = async (sb: any, row: any, patch: Record<string, unknown>) =>
  (await sb.from("rails_usd_accounts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", row.id).select("*").maybeSingle()).data ?? { ...row, ...patch };

/** /customers/:id/usd-account[/quote|/convert] */
export async function usdAccountRoute(req: Request, m: string, seg: string[], p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  const tail = seg.slice(3).join("/");
  if (m === "POST" && tail === "") return apply(req, p, c, d);
  if (m === "GET" && tail === "") return read(c, d);
  if (m === "GET" && tail === "quote") return quote(req, d);
  if (m === "POST" && tail === "convert") return convert(req, p, c, d);
  return d.err(404, "not_found");
}

/** Starts (or restarts after a refusal) the application: registers the person with Maplerad and returns the identity-check link. */
async function apply(req: Request, p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  if ((c.account_type ?? "individual") !== "individual") return d.err(422, "individuals_only", "USD accounts are opened for individual customers.");
  if (!mapleradConfigured()) return d.err(503, "usd_accounts_not_configured");
  const b = await d.body(req, UsdAccountInput);
  if (b instanceof Response) return b;
  const person = enrollPayload(c, b);
  if (!person) return d.err(422, "customer_details_incomplete", "The customer needs a first name, last name, email and a Nigerian phone number.");
  const sb = await d.db();
  let row = await accountOf(sb, c.id);
  if (row && row.status !== "failed" && row.provider_reference) return d.json({ usd_account: publicUsdAccount(row), replayed: true });
  if (!row) {
    const { data, error } = await sb.from("rails_usd_accounts").insert({ partner_id: p.id, customer_id: c.id, status: "pending" }).select("*").single();
    if (error?.code === "23505") {
      const again = await accountOf(sb, c.id);
      return again ? d.json({ usd_account: publicUsdAccount(again), replayed: true }) : d.err(409, "duplicate_request");
    }
    if (error || !data) return d.err(500, "usd_account_store_failed");
    row = data;
  }
  if (!row.provider_customer_id) {
    const r = await maplerad("POST", "/customers/enroll", person);
    const id = str(r.data?.data?.id);
    if (!r.ok || r.data?.status === false || !id) {
      if (!refused(r)) return d.err(502, "provider_unavailable", "The account provider did not answer. Send the same request again shortly.");
      await save(sb, row, { status: "failed", decline_reasons: [said(r)] });
      return d.err(422, "usd_account_enrollment_failed", said(r));
    }
    row = await save(sb, row, { provider_customer_id: id });
  }
  const k = await maplerad("POST", "/collections/usd/kyc_link", { customer_id: row.provider_customer_id, redirect_url: b.redirect_url });
  const reference = str(k.data?.data?.reference);
  if (!k.ok || k.data?.status === false || !reference) {
    if (!refused(k)) return d.err(502, "provider_unavailable", "The account provider did not answer. Send the same request again shortly.");
    await save(sb, row, { status: "failed", decline_reasons: [said(k)] });
    return d.err(422, "usd_account_request_failed", said(k));
  }
  row = await save(sb, row, { provider_reference: reference, kyc_link: str(k.data?.data?.kyc_link), status: "pending", decline_reasons: [] });
  return d.json({ usd_account: publicUsdAccount(row) }, 202);
}

/** The application's state, and once open the receiving details and dollar balance. */
async function read(c: any, d: UsdCardDeps): Promise<Response> {
  const sb = await d.db();
  let row = await accountOf(sb, c.id);
  if (!row) return d.err(404, "usd_account_not_found");
  if ((row.status === "pending" || row.status === "action_required") && row.provider_reference) {
    const r = await maplerad("GET", `/collections/virtual-account/status/${encodeURIComponent(row.provider_reference)}`);
    if (r.ok && r.data?.data) {
      const status = requestStatus(r.data.data.status), accountId = str(r.data.data.account_id), why = reasons(r.data.data.message);
      if (status === "active" && accountId) row = await save(sb, row, { status: "active", provider_account_id: accountId, decline_reasons: [] });
      else if (status === "failed" || status === "action_required") row = await save(sb, row, { status, decline_reasons: why });
    }
  }
  let details: ReturnType<typeof accountDetails> | null = null;
  if (row.provider_account_id && row.status !== "closed") {
    const r = await maplerad("GET", `/collections/virtual-account/${encodeURIComponent(row.provider_account_id)}`);
    details = r.ok && r.data?.data ? accountDetails(r.data.data) : null;
  }
  return d.json({ usd_account: { ...publicUsdAccount(row), details, balance: publicUsdBalance(await usdBalance(sb, c.id)) } });
}

/** What `usd` dollars pay out in naira right now. Rounded down to the kobo. */
function payout(amount: string, fx: { base: string; rate: string; source: string }) {
  const usd = toUnits(amount), ngn = usdToNgn(usd, fx.rate, "down"), atBase = usdToNgn(usd, fx.base, "down");
  return { usd, ngn, body: { rate: fx.rate, usd: { amount: fromUnits(usd, 2) }, ngn: { amount: fromUnits(ngn, 2) } }, fx: { source: fx.source, spread_bps: USD_FX_SPREAD_BPS, margin: fromUnits(atBase > ngn ? atBase - ngn : 0n, 2) } };
}

/** Payouts use only a live rate: a hand-set fallback could be stale, and a payout cannot be taken back. */
const liveSellRate = async (sb: any) => { const fx = await usdFx(sb, "sell"); return fx?.source === "live" ? fx : null; };

/** A stable, one-way stand-in for a provider id, so the id itself never appears on a ledger row partners can read. */
async function opaque(id: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

/** GET …/usd-account/quote?amount=250.00 */
async function quote(req: Request, d: UsdCardDeps): Promise<Response> {
  const amount = new URL(req.url).searchParams.get("amount") ?? "";
  if (!/^\d+(\.\d{1,2})?$/.test(amount) || toUnits(amount) <= 0n) return d.err(422, "invalid_amount", "amount in dollars, e.g. 250.00");
  const fx = await liveSellRate(await d.db());
  return fx ? d.json(payout(amount, fx).body) : d.err(503, "usd_rate_unavailable", "No live exchange rate right now. Try again shortly.");
}

/** POST …/usd-account/convert — dollars from the balance, naira into the customer's own bank account. */
async function convert(req: Request, p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  const b = await d.body(req, UsdConvertInput);
  if (b instanceof Response) return b;
  const prev = await d.replay(p, b.idempotency_key); if (prev) return d.json({ transaction: prev, replayed: true });
  const sb = await d.db();
  if (!(await accountOf(sb, c.id))) return d.err(404, "usd_account_not_found");
  if (!c.safehaven_account_number) return d.err(409, "customer_has_no_bank_account");
  const from = settlementAccount();
  if (!from) return d.err(503, "usd_payouts_not_configured");
  if (toUnits(b.amount) <= 0n) return d.err(400, "invalid_amount");
  const fx = await liveSellRate(sb);
  if (!fx) return d.err(503, "usd_rate_unavailable", "No live exchange rate right now. Nothing was converted; try again shortly.");
  const q = payout(b.amount, fx);
  if (q.ngn <= 0n) return d.err(400, "invalid_amount");
  const short = () => d.err(402, "insufficient_funds", "The dollar balance does not cover this amount.");
  const before = await usdBalance(sb, c.id);
  if (before === null) return d.err(503, "balance_unavailable");
  if (before < q.usd) return short();
  const opened = await openTx(d, p, { kind: "usd_conversion", provider: "safehaven", customer_id: c.id, currency: "usd", amount: fromUnits(q.usd, 2), fee: 0n, idempotency_key: b.idempotency_key, status: "pending", details: { ...q.body, fx: q.fx } });
  if ("replayed" in opened) return d.json({ transaction: opened.replayed, replayed: true });
  // The pending row is the hold: it stands only while the balance with it counted is not negative.
  const after = await usdBalance(sb, c.id);
  if (after === null || after < 0n) { await closeTx(sb, opened.tx, "failed", { payout: "not_sent" }); return short(); }
  const sent = await d.transfer(from, c.safehaven_account_number, q.ngn, `${b.idempotency_key}-payout`, "USD conversion");
  if (sent === "confirmed") return d.json({ transaction: await closeTx(sb, opened.tx, "successful", { payout: "paid" }) }, 201);
  if (sent === "failed") {
    const tx = await closeTx(sb, opened.tx, "failed", { payout: "failed" });
    return d.json({ error: "conversion_payout_failed", message: "The naira could not be paid, so the dollars stay in the balance. Use a new idempotency_key to try again.", transaction: tx }, 502);
  }
  // The bank did not confirm: the dollars stay held and the payout is not sent again automatically.
  return d.json({ transaction: await closeTx(sb, opened.tx, "pending", { payout: "unconfirmed", reconcile: true }) }, 202);
}

/** Signed Maplerad account alerts: only for accounts Rails opened, each effect applied once, re-sent until the partner accepts. */
export async function handleUsdAccountEvent(ev: UsdAccountEvent, eventId: string, d: UsdCardDeps): Promise<Response> {
  const sb = await d.db();
  const ignored = () => d.json({ ok: true, ignored: true });
  const accounts = () => sb.from("rails_usd_accounts").select("*").eq("provider", "maplerad");
  let partnerId: string, event: { type: string; data: Record<string, unknown> };

  if (ev.kind === "deposit") {
    // Every payment into the business raises this alert; look closer only when Rails has an open dollar account.
    const { data: open } = await accounts().not("provider_account_id", "is", null).limit(1);
    if (!open?.length) return ignored();
    const r = await maplerad("GET", `/transactions/verify/${encodeURIComponent(ev.transactionId)}`);
    if (!r.ok) return refused(r) ? ignored() : d.err(502, "provider_unavailable");
    const dep = usdDeposit(r.data?.data);
    if (!dep) return ignored();
    const { data: account } = await accounts().eq("provider_account_id", dep.accountId).maybeSingle();
    if (!account) return ignored();
    const { data: partner } = await sb.from("rails_partners").select("id, revenue_share_pct, fee_schedule").eq("id", account.partner_id).maybeSingle();
    if (!partner) return ignored();
    const stop = await d.claimEvent("maplerad", eventId, "usd_account.deposit", { usd_account_id: account.id, customer_id: account.customer_id });
    if (stop) return stop;
    const key = `usd-deposit-${await opaque(ev.transactionId)}`;
    const fee = depositFee(dep.amount, computeFee(dep.amount, ruleFor("usd_deposit", partner.fee_schedule)), dep.providerFee);
    const opened = await openTx(d, { ...partner, revenue_share_pct: Number(partner.revenue_share_pct) }, {
      kind: "usd_deposit", provider: "maplerad", customer_id: account.customer_id, currency: "usd", amount: dep.amount, fee, idempotency_key: key,
      status: "successful", details: { source: "verified_deposit", provider_fee: dep.providerFee, payer: dep.payer, rail: dep.rail },
    });
    const tx = "tx" in opened ? opened.tx : opened.replayed;
    partnerId = account.partner_id;
    event = { type: "usd_account.deposit", data: {
      id: tx.id, usd_account_id: account.id, customer_id: account.customer_id, currency: "usd", amount: dep.amount, fee: fromUnits(fee, 2),
      net: fromUnits(toUnits(dep.amount) - fee, 2), payer: dep.payer, rail: dep.rail, created_at: dep.created_at,
    } };
  } else {
    const { data: row } = await (ev.kind === "request" ? accounts().eq("provider_reference", ev.reference) : accounts().eq("provider_account_id", ev.accountId)).maybeSingle();
    if (!row) return ignored();
    const type = ev.kind === "request" ? `usd_account.${ev.status}` : "usd_account.updated";
    const stop = await d.claimEvent("maplerad", eventId, type, { usd_account_id: row.id, customer_id: row.customer_id });
    if (stop) return stop;
    let next = row;
    if (ev.kind === "status") next = await save(sb, row, { status: ev.status });
    else if (ev.status === "active") next = await save(sb, row, { status: "active", provider_account_id: ev.accountId ?? row.provider_account_id, decline_reasons: [] });
    // A late refusal or query never closes an account that is already open.
    else if (row.status === "pending" || row.status === "action_required" || row.status === "failed") next = await save(sb, row, { status: ev.status, decline_reasons: ev.reasons });
    partnerId = row.partner_id;
    event = { type, data: publicUsdAccount(next) };
  }
  const delivered = await d.forward(partnerId, event);
  if (delivered) await sb.from("rails_webhook_events").update({ processed_at: new Date().toISOString() }).eq("provider", "maplerad").eq("event_id", eventId);
  return delivered ? d.json({ ok: true, delivered }) : d.err(502, "partner_delivery_failed");
}
