/**
 * USD accounts (Maplerad). A customer applies, passes Maplerad's hosted identity check, and gets US account
 * details in their own name. Dollars paid in land in the platform's Maplerad balance and are credited to the
 * customer on the Rails ledger (`rails_usd_balance`), less the receiving fee. Dollars leave only by conversion,
 * paid to the customer's own account in their own country's money at the live rate less the margin: in Nigeria
 * naira from the platform's own Safe Haven account (to their Rails account or their account at any bank),
 * elsewhere the provider's local payout (mobile money or bank). The pending ledger row is the hold; a payout
 * that was not confirmed is never re-sent.
 */
import { usdSpreadBps, computeFee, fromUnits, markupOf, ruleFor, toUnits, usdToNgn, type FeeSchedule } from "./economics";
import { pooledBalanceUnits } from "./pooled";
import { maplerad, mapleradConfigured } from "./providers.server";
import { definiteRefusal, fromCents } from "./usd-cards";
import { closeTx, openTx, settlementAccount, usdFx, type UsdCardDeps } from "./usd-cards.server";
import {
  PayoutType, UsdAccountInput, UsdConvertInput, accountDetails, corridorOf, countryOf, depositFee, enrollPayload, identificationNumber, localBaseRate, localPayout,
  maskAccount, publicUsdAccount, publicUsdBalance, reasons, requestStatus, sameHolder, usdDeposit, type PayoutDestination, type UsdAccountEvent,
} from "./usd-accounts";

import { platformSchedule, withPricing } from "./pricing.server";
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

/** /customers/:id/usd-account[/quote|/convert|/destinations] */
export async function usdAccountRoute(req: Request, m: string, seg: string[], p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  const tail = seg.slice(3).join("/");
  if (m === "POST" && tail === "") return apply(req, p, c, d);
  if (m === "GET" && tail === "") return read(c, d);
  if (m === "GET" && tail === "quote") return quote(req, p, c, d);
  if (m === "GET" && tail === "destinations") return destinations(req, c, d);
  if (m === "POST" && tail === "convert") return convert(req, p, c, d);
  return d.err(404, "not_found");
}

/** Starts (or restarts after a refusal) the application: registers the person with Maplerad and returns the identity-check link. */
async function apply(req: Request, p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  if ((c.account_type ?? "individual") !== "individual") return d.err(422, "individuals_only", "USD accounts are opened for individual customers.");
  if (!mapleradConfigured()) return d.err(503, "usd_accounts_not_configured");
  const b = await d.body(req, UsdAccountInput);
  if (b instanceof Response) return b;
  const country = countryOf(c);
  if (!corridorOf(c)) return d.err(422, "country_not_supported", `USD accounts are not offered in ${country} yet.`);
  if (!identificationNumber(c, b)) return d.err(422, "identification_required", country === "NG" ? "Send the customer's bvn." : "Send identification_number: the ID number the customer's own government issued.");
  const person = enrollPayload(c, b);
  if (!person) return d.err(422, "customer_details_incomplete", "The customer needs a first name, last name, email and a phone number from their own country, in international format.");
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

/**
 * The withdrawal fee, in dollars, for taking `amount` out of the balance: the platform's flat fee plus the partner's
 * own price. It comes off the dollars, and only what is left is exchanged, so the exchange rate itself is untouched.
 * Null when the fee would take the whole amount.
 */
type Withdrawal = { gross: bigint; fee: bigint; markup: bigint; net: string };
function withdrawal(amount: string, schedule: FeeSchedule): Withdrawal | null {
  const rule = ruleFor("usd_conversion", schedule), gross = toUnits(amount), fee = computeFee(amount, rule), own = markupOf(amount, rule);
  return fee >= gross ? null : { gross, fee, markup: own < fee ? own : fee, net: fromUnits(gross - fee, 2) };
}
const TOO_SMALL = "The amount does not cover the withdrawal fee.";
const usdSide = (w: Withdrawal) => ({ amount: fromUnits(w.gross, 2), fee: fromUnits(w.fee, 2), converted: w.net });

/** What the dollars left after the withdrawal fee pay out in naira right now. Rounded down to the kobo. */
function payout(w: Withdrawal, fx: { base: string; rate: string; source: string; spread_bps: number }) {
  const usd = toUnits(w.net), ngn = usdToNgn(usd, fx.rate, "down"), atBase = usdToNgn(usd, fx.base, "down");
  const shown = fromUnits(ngn, 2);
  return { usd, ngn, body: { rate: fx.rate, usd: usdSide(w), ngn: { amount: shown }, receives: { currency: "ngn", amount: shown, fee: "0.00" } }, fx: { source: fx.source, spread_bps: fx.spread_bps, margin: fromUnits(atBase > ngn ? atBase - ngn : 0n, 2) } };
}

/** Payouts use only a live rate: a hand-set fallback could be stale, and a payout cannot be taken back. */
const liveSellRate = async (sb: any) => { const fx = await usdFx(sb, "sell"); return fx?.source === "live" ? fx : null; };

/** A stable, one-way stand-in for a provider id, so the id itself never appears on a ledger row partners can read. */
async function opaque(id: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

const AMOUNT = /^\d+(\.\d{1,2})?$/;
const minor = (u: bigint) => Number(u / toUnits("0.01"));

/** A fresh provider quote for `cents` dollars into `currency`; null when the provider gives none. Never kept. */
async function localQuote(currency: string, cents: number) {
  const r = await maplerad("POST", "/fx/quote", { source_currency: "USD", target_currency: currency, amount: cents });
  const q = r.ok && r.data?.status !== false ? r.data?.data : null;
  const base = localBaseRate(q, currency), reference = str(q?.reference), target = Number(q?.target?.amount);
  return base && reference && Number.isFinite(target) ? { base, reference, target } : null;
}

/** A local payout priced right now, or the answer to give instead. */
async function priceLocal(c: any, w: Withdrawal, type: PayoutType, d: UsdCardDeps) {
  const corridor = corridorOf(c)!, amount = w.net;
  if (!corridor.types.includes(type)) return d.err(422, "payout_type_not_supported", `Payouts in ${countryOf(c)} go to: ${corridor.types.join(", ")}.`);
  const live = await localQuote(corridor.currency, minor(toUnits(amount)));
  if (!live) return d.err(503, "usd_rate_unavailable", "No live exchange rate right now. Nothing was converted; try again shortly.");
  const bps = usdSpreadBps("sell", await platformSchedule(await d.db()));
  const q = localPayout(amount, live.base, bps, corridor, type);
  if (!q.inRange) return d.err(422, "amount_out_of_range", q.limit ? `A payout must deliver between ${q.limit.min} and ${q.limit.max} ${corridor.currency}.` : "The amount is too small to pay out.");
  const currency = corridor.currency.toLowerCase();
  return { corridor, q, base: live.base, bps, body: { rate: q.rate, usd: usdSide(w), receives: { currency, amount: fromUnits(q.receive, 2), fee: fromUnits(q.charge, 2) } } };
}

/** GET …/usd-account/quote?amount=250.00[&type=mobile_money] */
async function quote(req: Request, p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  const u = new URL(req.url), amount = u.searchParams.get("amount") ?? "";
  if (!AMOUNT.test(amount) || toUnits(amount) <= 0n) return d.err(422, "invalid_amount", "amount in dollars, e.g. 250.00");
  const corridor = corridorOf(c);
  if (!corridor) return d.err(422, "country_not_supported");
  const w = withdrawal(amount, p.fee_schedule);
  if (!w) return d.err(422, "amount_too_small", TOO_SMALL);
  if (corridor.via === "safehaven") {
    const fx = await liveSellRate(await d.db());
    return fx ? d.json(payout(w, fx).body) : d.err(503, "usd_rate_unavailable", "No live exchange rate right now. Try again shortly.");
  }
  const type = PayoutType.safeParse(u.searchParams.get("type") ?? corridor.types[0]);
  if (!type.success) return d.err(422, "payout_type_not_supported");
  const priced = await priceLocal(c, w, type.data, d);
  return priced instanceof Response ? priced : d.json(priced.body);
}

/** GET …/usd-account/destinations[?type=bank] — where this customer's dollars can be paid out, with the codes to send. */
async function destinations(req: Request, c: any, d: UsdCardDeps): Promise<Response> {
  const corridor = corridorOf(c);
  if (!corridor) return d.err(422, "country_not_supported");
  const type = PayoutType.safeParse(new URL(req.url).searchParams.get("type") ?? corridor.types[0]);
  if (!type.success || !corridor.types.includes(type.data)) return d.err(422, "payout_type_not_supported", `Payouts in ${countryOf(c)} go to: ${corridor.types.join(", ")}.`);
  const head = { country: countryOf(c), currency: corridor.currency.toLowerCase(), types: corridor.types, type: type.data, own_account: Boolean(c.safehaven_account_number) };
  if (corridor.via === "safehaven") {
    const banks = await d.banks();
    return banks ? d.json({ ...head, data: banks }) : d.err(502, "provider_unavailable");
  }
  const r = await maplerad("GET", `/institutions?country=${countryOf(c)}${type.data === "mobile_money" ? "&type=MOMO" : ""}`);
  if (!r.ok || !Array.isArray(r.data?.data)) return d.err(502, "provider_unavailable");
  const data = r.data.data.map((x: any) => ({ code: String(x?.code ?? ""), name: String(x?.name ?? "") })).filter((x: { code: string; name: string }) => x.code && x.name);
  return d.json({ ...head, data });
}

const SHORT = "The dollar balance does not cover this amount.";

/**
 * Opens the pending ledger row that holds the dollars. The hold stands only while the balance with it counted
 * is not negative; otherwise the row is closed and the answer to give is returned.
 */
async function hold(sb: any, d: UsdCardDeps, p: Partner, c: any, w: Withdrawal, key: string, provider: string, details: Record<string, unknown>) {
  const before = await usdBalance(sb, c.id);
  if (before === null) return d.err(503, "balance_unavailable");
  if (before < w.gross) return d.err(402, "insufficient_funds", SHORT);
  // The row holds the dollars exchanged plus the withdrawal fee: together, exactly what leaves the balance.
  const opened = await openTx(d, p, { kind: "usd_conversion", provider, customer_id: c.id, currency: "usd", amount: w.net, fee: w.fee, markup: w.markup, idempotency_key: key, status: "pending", details });
  if ("replayed" in opened) return d.json({ transaction: opened.replayed, replayed: true });
  const after = await usdBalance(sb, c.id);
  if (after === null || after < 0n) { await closeTx(sb, opened.tx, "failed", { payout: "not_sent" }); return d.err(402, "insufficient_funds", SHORT); }
  return opened.tx;
}

const notPaid = (d: UsdCardDeps, tx: any, what: string) =>
  d.json({ error: "conversion_payout_failed", message: `The ${what} could not be paid, so the dollars stay in the balance. Use a new idempotency_key to try again.`, transaction: tx }, 502);

/** POST …/usd-account/convert — dollars from the balance, paid out in the customer's own currency to their own account. */
async function convert(req: Request, p: Partner, c: any, d: UsdCardDeps): Promise<Response> {
  const b = await d.body(req, UsdConvertInput);
  if (b instanceof Response) return b;
  const prev = await d.replay(p, b.idempotency_key); if (prev) return d.json({ transaction: prev, replayed: true });
  const sb = await d.db();
  if (!(await accountOf(sb, c.id))) return d.err(404, "usd_account_not_found");
  if (toUnits(b.amount) <= 0n) return d.err(400, "invalid_amount");
  const corridor = corridorOf(c);
  if (!corridor) return d.err(422, "country_not_supported");
  const w = withdrawal(b.amount, p.fee_schedule);
  if (!w) return d.err(422, "amount_too_small", TOO_SMALL);
  if (corridor.via === "maplerad") {
    if (!b.destination) return d.err(422, "payout_destination_required", "Send destination: where the customer's money should be paid. GET …/usd-account/destinations lists the choices.");
    return convertLocal(sb, p, c, d, w, b.idempotency_key, b.destination);
  }
  if (!b.destination && !c.safehaven_account_number) return d.err(422, "payout_destination_required", "This customer has no Rails naira account. Send destination with their own bank account; GET …/usd-account/destinations lists the banks.");
  if (b.destination && (b.destination.type !== "bank" || !/^\d{10}$/.test(b.destination.account_number))) return d.err(422, "invalid_destination", "A naira payout goes to a 10-digit Nigerian bank account.");
  const from = settlementAccount();
  if (!from) return d.err(503, "usd_payouts_not_configured");
  const fx = await liveSellRate(sb);
  if (!fx) return d.err(503, "usd_rate_unavailable", "No live exchange rate right now. Nothing was converted; try again shortly.");
  const q = payout(w, fx);
  if (q.ngn <= 0n) return d.err(400, "invalid_amount");
  // Another bank: the account must be the customer's own, checked against the bank's record before anything is held.
  let found: { name: string | null; session: string } | null = null;
  if (b.destination) {
    found = await d.resolveBank(b.destination.bank_code, b.destination.account_number);
    if (!found) return d.err(422, "destination_not_found", "That bank account could not be found. Check the bank and the account number.");
    if (!sameHolder(c, found.name)) return d.err(422, "destination_name_mismatch", "Dollars are paid out only to the customer's own bank account. The name on that account does not match the customer.");
  }
  const where = b.destination ? { destination: { type: "bank", bank_code: b.destination.bank_code, account: maskAccount(b.destination.account_number), account_name: found?.name ?? null } } : {};
  const tx = await hold(sb, d, p, c, w, b.idempotency_key, "safehaven", { ...q.body, ...where, fx: q.fx });
  if (tx instanceof Response) return tx;
  const ref = `${b.idempotency_key}-payout`;
  const sent = b.destination && found
    ? await d.sendBank(from, found.session, b.destination.bank_code, b.destination.account_number, q.ngn, ref, "USD conversion")
    : await d.transfer(from, c.safehaven_account_number, q.ngn, ref, "USD conversion");
  if (sent === "confirmed") return d.json({ transaction: await closeTx(sb, tx, "successful", { payout: "paid" }) }, 201);
  if (sent === "failed") return notPaid(d, await closeTx(sb, tx, "failed", { payout: "failed" }), "naira");
  // The bank did not confirm: the dollars stay held and the payout is not sent again automatically.
  return d.json({ transaction: await closeTx(sb, tx, "pending", { payout: "unconfirmed", reconcile: true }) }, 202);
}

/**
 * A payout outside Nigeria: the dollars are held, the local money is bought on the provider at the live rate
 * (only what the provider's wallet does not already hold), then sent to the customer's mobile money or bank.
 * Dollars return to the balance only when the provider certainly did nothing; an unclear answer keeps them held.
 */
async function convertLocal(sb: any, p: Partner, c: any, d: UsdCardDeps, w: Withdrawal, key: string, dest: PayoutDestination): Promise<Response> {
  if (!mapleradConfigured()) return d.err(503, "usd_payouts_not_configured");
  const name = [str(c.first_name), str(c.last_name)].filter(Boolean).join(" ");
  if (!name) return d.err(422, "customer_details_incomplete");
  const priced = await priceLocal(c, w, dest.type, d);
  if (priced instanceof Response) return priced;
  const { corridor, q } = priced;
  const tx = await hold(sb, d, p, c, w, key, "maplerad", {
    ...priced.body, destination: { type: dest.type, bank_code: dest.bank_code, account: maskAccount(dest.account_number) },
    fx: { source: "live", spread_bps: priced.bps, base: priced.base },
  });
  if (tx instanceof Response) return tx;

  // Buy only what the local wallet lacks. A wallet that cannot be read counts as empty.
  const wallets = await maplerad("GET", "/wallets");
  const wallet = wallets.ok && Array.isArray(wallets.data?.data) ? wallets.data.data.find((x: any) => String(x?.currency).toUpperCase() === corridor.currency) : null;
  const held = Math.max(0, Number(wallet?.available_balance) || 0), need = minor(q.need), lacking = need - held;
  let bought = "0.00";
  if (lacking > 0) {
    const cents = Math.ceil(lacking / Number(priced.base)) + 1;
    const buy = cents <= minor(q.usd) ? await localQuote(corridor.currency, cents) : null;
    // The rate moved against the customer's quote: nothing was bought or sent.
    if (!buy || buy.target < lacking) return notPaid(d, await closeTx(sb, tx, "failed", { payout: "not_sent", reason: buy ? "rate_moved" : "exchange_unavailable" }), "money");
    const x = await maplerad("POST", "/fx", { quote_reference: buy.reference });
    if (!x.ok || x.data?.status === false) {
      if (refused(x)) return notPaid(d, await closeTx(sb, tx, "failed", { payout: "not_sent", reason: "exchange_refused" }), "money");
      return d.json({ transaction: await closeTx(sb, tx, "pending", { payout: "unconfirmed", exchange: "unconfirmed", reconcile: true }) }, 202);
    }
    bought = fromCents(cents);
  }
  const r = await maplerad("POST", "/transfers", {
    bank_code: dest.bank_code, account_number: dest.account_number, amount: minor(q.receive), currency: corridor.currency, reason: "USD account payout",
    reference: `usdp${String(tx.id).replace(/-/g, "")}`,
    meta: { ...(dest.type === "mobile_money" ? { scheme: "MOBILEMONEY" } : {}), counterparty: { name } },
  });
  const sent = r.data?.data, id = str(sent?.id), state = (str(sent?.status) ?? "").toUpperCase();
  const cost = { exchanged_usd: bought };
  if (!r.ok || r.data?.status === false || state === "FAILED") {
    if (state === "FAILED" || refused(r)) return notPaid(d, await closeTx(sb, tx, "failed", { ...cost, payout: "failed", reason: said(r) }), "money");
    return d.json({ transaction: await closeTx(sb, tx, "pending", { ...cost, payout: "unconfirmed", reconcile: true }) }, 202);
  }
  if (state === "SUCCESS" || state === "SUCCESSFUL") return d.json({ transaction: await closeTx(sb, tx, "successful", { ...cost, payout: "paid" }, id) }, 201);
  // Sent; the provider's alert settles it.
  return d.json({ transaction: await closeTx(sb, tx, "pending", { ...cost, payout: id ? "sent" : "unconfirmed", ...(id ? {} : { reconcile: true }) }, id) }, 202);
}

/** What a partner is told when a local payout settles. */
const payoutEvent = (tx: any) => ({
  type: `usd_payout.${tx.status === "successful" ? "successful" : "failed"}`,
  data: { id: tx.id, customer_id: tx.customer_id, status: tx.status, usd: tx.details?.usd ?? null, receives: tx.details?.receives ?? null, destination: tx.details?.destination ?? null },
});

/** Signed Maplerad account alerts: only for accounts Rails opened, each effect applied once, re-sent until the partner accepts. */
export async function handleUsdAccountEvent(ev: UsdAccountEvent, eventId: string, d: UsdCardDeps): Promise<Response> {
  const sb = await d.db();
  const ignored = () => d.json({ ok: true, ignored: true });
  const accounts = () => sb.from("rails_usd_accounts").select("*").eq("provider", "maplerad");
  let partnerId: string, event: { type: string; data: Record<string, unknown> };

  if (ev.kind === "payout") {
    const { data: tx } = await sb.from("rails_transactions").select("*").eq("provider", "maplerad").eq("kind", "usd_conversion").eq("provider_ref", ev.transferId).maybeSingle();
    if (!tx) return ignored();
    const stop = await d.claimEvent("maplerad", eventId, `usd_payout.${ev.status}`, { transaction_id: tx.id, customer_id: tx.customer_id });
    if (stop) return stop;
    // A payout already settled is never changed by a later alert; a failed one gives the dollars back to the balance.
    const settled = tx.status === "pending" ? await closeTx(sb, tx, ev.status, { payout: ev.status === "successful" ? "paid" : "failed" }) : tx;
    // A withdrawal that was accepted and then refused: the customer is told the dollars are back (the amount as it was held).
    if (tx.status === "pending" && settled.status === "failed") await (await import("./customer-alert.server")).emailCustomerReversal(sb, { ...tx, status: "failed" });
    partnerId = tx.partner_id;
    event = payoutEvent(settled);
  } else if (ev.kind === "deposit") {
    // Every payment into the business raises this alert; look closer only when Rails has an open dollar account.
    const { data: open } = await accounts().not("provider_account_id", "is", null).limit(1);
    if (!open?.length) return ignored();
    const r = await maplerad("GET", `/transactions/verify/${encodeURIComponent(ev.transactionId)}`);
    if (!r.ok) return refused(r) ? ignored() : d.err(502, "provider_unavailable");
    const dep = usdDeposit(r.data?.data);
    if (!dep) return ignored();
    const { data: account } = await accounts().eq("provider_account_id", dep.accountId).maybeSingle();
    if (!account) return ignored();
    const { data: found } = await sb.from("rails_partners").select("id, revenue_share_pct, fee_schedule, markups").eq("id", account.partner_id).maybeSingle();
    if (!found) return ignored();
    const partner = await withPricing(sb, found);
    const stop = await d.claimEvent("maplerad", eventId, "usd_account.deposit", { usd_account_id: account.id, customer_id: account.customer_id });
    if (stop) return stop;
    const key = `usd-deposit-${await opaque(ev.transactionId)}`;
    const rule = ruleFor("usd_deposit", partner.fee_schedule), ownIn = markupOf(dep.amount, rule);
    // The platform's part is the provider's charge plus its own rule; the partner's price goes on top of that, within the payment.
    const platformPart = depositFee(dep.amount, computeFee(dep.amount, rule) - ownIn, dep.providerFee), left = toUnits(dep.amount) - platformPart;
    const ownPart = ownIn < left ? ownIn : left, received = platformPart + ownPart;
    // The account's opening price is taken once, from the first payment that arrives, and never more than is left of it.
    const openRule = ruleFor("usd_account_opening", partner.fee_schedule), due = computeFee("0", openRule), room = toUnits(dep.amount) - received;
    let opening = 0n;
    if (due > 0n && room > 0n && !account.opening_fee_charged_at) {
      const { data: mine } = await sb.from("rails_usd_accounts").update({ opening_fee_charged_at: new Date().toISOString() }).eq("id", account.id).is("opening_fee_charged_at", null).select("id").maybeSingle();
      if (mine) opening = due < room ? due : room;
    }
    const platformOpen = due - markupOf("0", openRule), ownOpen = opening > platformOpen ? opening - platformOpen : 0n;
    const fee = received + opening;
    const opened = await openTx(d, partner, {
      kind: "usd_deposit", provider: "maplerad", customer_id: account.customer_id, currency: "usd", amount: dep.amount, fee, markup: ownPart + ownOpen, idempotency_key: key,
      status: "successful", details: { source: "verified_deposit", provider_fee: dep.providerFee, payer: dep.payer, rail: dep.rail, fee_collection: "collected", ...(opening > 0n ? { opening_fee: fromUnits(opening, 2) } : {}) },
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
