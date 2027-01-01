/**
 * Everything the bank's screens do beyond sending money and airtime: bills, cards, crypto and dollars. Each
 * action is one or two calls to the partner's own routes for the session's customer, so prices, levels, limits,
 * the ledger and repeat protection are the API's. This file decides only who may ask, checks the PIN before
 * anything that moves money, and never lets a customer touch a card that is not theirs.
 */
import { BILL_ROUTE, BillInput, BuyQuoteRequest, BuyRequest, RECEIVABLE, SellQuoteRequest, SellRequest, SEND_NETWORKS, SendCryptoCheck, SendCryptoInput, addressProblem, CardCloseRequest, CardFreezeInput, CardLimitsInput, CardPinChangeInput, CardReportInput, CardSecretInput, CardTopupRequest, DollarAccountInput, DollarCardInput, DollarConvertInput, NairaCardInput, SwapInput, SwapQuoteInput, billBody, cardName, lastFour, nairaCardBody, paymentKey, type BillKind } from "./bank";
import { EXPIRED, call, checkPin, done, gate, gateOf, has, refusalContext, type Gate, type PaymentResult } from "./bank.server";
import { computeFee, fromUnits, type FeeRule } from "./economics";
import { explainRefusal, type Explained } from "./insights";
import { withinDisputeWindow } from "./card-controls";
import { z } from "zod";
import { ThriftCreateInput, ThriftJoinInput } from "@/lib/quarter-thrift";
import { AkawoCreateInput, SavingsAddInput, SavingsCreateInput } from "@/lib/quarter-savings";
import { RemitCreateInput, RemitSendInput, RemitSendQuoteInput } from "@/lib/quarter-remit";
import { BeneficiaryRemoveInput, YEAR_LINES, reviewYear, yearReview } from "@/lib/quarter-neobank";
import { HISTORY_PAGE } from "@/lib/bank-history";
import { hostedActivity, hostedHistory } from "./hosted";
import { recipientQuery } from "./wallet";

type Reply = { status: number; data: any };
type Ctx = { sb: any; g: Gate; baseUrl: string; returnUrl: string };
export type Failed = { ok: false; explained: Explained; needs_pin?: boolean };
const no = (title: string, body: string): Failed => ({ ok: false, explained: { title, body, nothingMoved: true, actions: [] } });

const PLAIN: Record<string, [string, string]> = {
  cards_not_configured: ["Cards aren't available here yet", "Nothing was charged. Please check back soon."],
  usd_cards_not_configured: ["Dollar cards aren't available here yet", "Nothing was charged. Please check back soon."],
  usd_accounts_not_configured: ["Dollar accounts aren't available here yet", "Please check back soon."],
  usd_rate_not_set: ["There's no exchange rate right now", "Nothing was charged. Try again in a few minutes."],
  usd_rate_unavailable: ["There's no exchange rate right now", "Nothing was moved. Try again in a few minutes."],
  customer_has_no_crypto_account: ["Turn on crypto first", "Your crypto wallet isn't open yet."],
  crypto_buy_not_configured: ["Buying crypto isn't available here yet", "Nothing was taken. Please check back soon."],
  crypto_sell_not_configured: ["Selling crypto isn't available here yet", "Nothing was taken. Please check back soon."],
  coins_not_taken: ["That sale didn't start", "Your crypto is still in your wallet and nothing was sold. You can try again."],
  no_payout_account: ["You need your bank account first", "Finish opening your account, then you can sell into it."],
  unsupported_network: ["That network isn't available for this coin", "Choose another network."],
  network_deposits_off: ["That network is paused right now", "Choose another network, or try again later."],
  crypto_unavailable: ["Crypto can't be reached right now", "Nothing was moved. Try again in a moment."],
  customer_has_no_bank_account: ["You need your bank account first", "Finish opening your account, then you can buy with your balance."],
  payment_failed: ["The bank didn't take the payment", "Nothing was taken and no order was placed. You can try again."],
  amount_below_fee: ["That amount is too small", "Try a larger amount. Nothing was swapped."],
  fee_rate_unavailable: ["There's no price right now", "Nothing was taken. Try again in a moment."],
  card_not_active: ["This card isn't active", "Unfreeze it first. Nothing was charged."],
  card_needs_funding: ["This card is empty", "Add money to it and it switches back on by itself."],
  card_has_balance: ["This card still has money on it", "Spend what's left before closing it, or keep it frozen."],
  card_closed: ["This card is closed", "Nothing was changed."],
  card_not_ready: ["This card is still being made", "Try again in a minute."],
  card_unavailable: ["Your card can't be reached right now", "Nothing was changed. Please try again in a moment."],
  balance_unavailable: ["Your card's balance can't be read right now", "Nothing was changed. Please try again in a moment."],
  card_load_in_progress: ["Money is still on its way to this card", "Close it once that money has arrived. You can freeze it now."],
  card_controls_refused: ["Those limits weren't saved", "Your card works as it did before. Check the amounts and try again."],
  card_controls_unconfirmed: ["We couldn't confirm the change", "Open your limits again to see what your card has now."],
  invalid_controls: ["Those limits weren't saved", "Your card works as it did before. Check the amounts and try again."],
  card_close_refused: ["Your card wasn't closed", "It works as it did before. You can freeze it now and try again later."],
  card_close_unconfirmed: ["We couldn't confirm your card is closed", "Freeze it now to be safe, then check your cards again in a moment."],
  transaction_not_found: ["We couldn't find that payment", "Nothing was reported."],
  not_disputable: ["That payment can't be reported", "Only a payment you made with the card can be reported."],
  dispute_refused: ["That report wasn't accepted", "Card payments can only be reported within a day of being made."],
  disputes_unavailable: ["Reports can't be taken right now", "Nothing was sent. Please try again in a moment."],
  card_transactions_unavailable: ["That payment can't be read right now", "Nothing was reported. Please try again in a moment."],
  card_details_unavailable: ["The card details can't be shown right now", "Please try again in a moment."],
  card_token_failed: ["The card details can't be shown right now", "Please try again in a moment."],
  incorrect_card_pin: ["That isn't the card's current PIN", "Check it and try again. Your card PIN was not changed."],
  card_pin_not_changed: ["Your card PIN wasn't changed", "It is the same as before. Please try again in a moment."],
  card_pin_unconfirmed: ["We couldn't confirm the change", "Your card may have either PIN. Try the new one first, and the old one if it is refused."],
  country_not_supported: ["Dollar accounts aren't offered where you live yet", "We'll let you know when that changes."],
  verification_failed: ["We couldn't find that number", "Check it and try again. Nothing was charged."],
};
/** A refusal in the customer's words: the ones this file knows, otherwise the shared explanation. */
async function sorry(c: Ctx, r: Reply, extra: { amount?: string } = {}): Promise<Failed> {
  const code = String(r.data?.error ?? ""), plain = PLAIN[code];
  if (plain) return no(plain[0], plain[1]);
  if (["cardholder_failed", "card_failed", "card_topup_failed", "usd_account_enrollment_failed", "usd_account_request_failed"].includes(code)) {
    const said = typeof r.data?.message === "string" ? r.data.message.trim().slice(0, 160) : "";
    const lead = said ? `${said.replace(/\.$/, "")}. ` : "";
    // Money was taken and is not back yet: never say it is.
    if (r.data?.refund !== undefined && r.data.refund !== null && r.data.refund !== "refunded" && r.data.refund !== "none") {
      return { ok: false, explained: { title: "That didn't go through", body: `${lead}The money taken for it is being returned to your balance. Check your activity before trying again.`, nothingMoved: false, actions: [] } };
    }
    return no("That didn't go through", `${lead}${r.data?.refund === "refunded" ? "The money taken has been returned to your balance." : "Nothing was charged."}`);
  }
  return { ok: false, explained: explainRefusal(r.status, r.data, await refusalContext(c.sb, c.g, extra)) };
}
const bad = (e: z.ZodError): Failed => no("Check the details", e.issues[0]?.message ?? "Something is missing.");
const mayPay = (c: Ctx): Failed | null => (has(c.g.s, "payments") ? null : no("Payments aren't open on this page", "Go back to the app to do this."));
async function withPin(c: Ctx, pin: string): Promise<Failed | null> {
  const stop = mayPay(c);
  if (stop) return stop;
  const r = await checkPin(c.sb, c.g.customer.id, pin);
  return r.ok ? null : r;
}
const key = (c: Ctx, k: string) => paymentKey(c.g.s.id, k);
const me = (c: Ctx) => `/customers/${c.g.customer.id}`;
const rows = (r: Reply): any[] => (r.status === 200 && Array.isArray(r.data?.data) ? r.data.data : []);
const text = (v: unknown, max = 80): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const amount = (v: unknown): string | null => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? v : null);

/** The customer's own card, or nothing: a card id alone is never enough. */
async function ownCard(c: Ctx, id: string) {
  const { data } = await c.sb.from("rails_cards").select("*").eq("id", id).eq("partner_id", c.g.partner.id).eq("customer_id", c.g.customer.id).maybeSingle();
  return data ?? null;
}

// ───── Bills ─────
const Kind = z.object({ kind: z.enum(["airtime", "data", "tv", "power"]) });
const Category = z.object({ category_id: z.string().regex(/^[a-f0-9]{24}$/i) });
async function billCatalog(c: Ctx, input: unknown) {
  const b = Kind.safeParse(input);
  if (!b.success) return { options: [] };
  const type = BILL_ROUTE[b.data.kind as BillKind].type;
  const service = rows(await call(c.g.partner.id, c.baseUrl, "GET", "/vas/services")).find((s) => s?.type === type);
  if (!service?.id) return { options: [] };
  const cats = rows(await call(c.g.partner.id, c.baseUrl, "GET", `/vas/services/${encodeURIComponent(String(service.id))}/categories`));
  return { options: cats.filter((x) => x?.id && x?.name).map((x) => ({ id: String(x.id), name: String(x.name).slice(0, 60), logo: typeof x.logo_url === "string" && x.logo_url.startsWith("https://") ? x.logo_url : null })) };
}
async function billPlans(c: Ctx, input: unknown) {
  const b = Category.safeParse(input);
  if (!b.success) return { plans: [] };
  const list = rows(await call(c.g.partner.id, c.baseUrl, "GET", `/vas/categories/${b.data.category_id}/products`));
  return { plans: list.filter((x) => x?.bundle_code && /^\d+(\.\d+)?$/.test(String(x.amount))).map((x) => ({ code: String(x.bundle_code).slice(0, 50), name: text(x.name, 90) ?? "Plan", amount: String(x.amount) })) };
}
async function billCheck(c: Ctx, input: unknown) {
  const b = Category.extend({ number: z.string().regex(/^[A-Za-z0-9]{5,30}$/) }).safeParse(input);
  if (!b.success) return no("Check the number", "Enter the number on your meter or decoder.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", "/vas/verify", { service_category_id: b.data.category_id, number: b.data.number });
  if (r.status !== 200) return sorry(c, r);
  const d = r.data?.data ?? {};
  return { ok: true as const, name: text(d.name ?? d.customerName ?? d.accountName ?? d.customer_name, 80), address: text(d.address ?? d.customerAddress, 120) };
}
async function billPay(c: Ctx, input: unknown): Promise<PaymentResult> {
  const b = BillInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `/vas/${BILL_ROUTE[b.data.kind].path}`, { customer_id: c.g.customer.id, ...billBody(b.data), idempotency_key: key(c, b.data.key) });
  return done(r) ?? (await sorry(c, r, { amount: b.data.amount }));
}

// ───── Cards ─────
async function cardsHome(c: Ctx) {
  const { data } = await c.sb.from("rails_cards").select("*").eq("partner_id", c.g.partner.id).eq("customer_id", c.g.customer.id).order("created_at", { ascending: false }).limit(8);
  const list = (data ?? []).filter((k: any) => !["terminated", "failed", "canceled", "cancelled"].includes(String(k.status)));
  const [live, fees] = await Promise.all([
    Promise.all(list.map((k: any) => (k.status === "pending" ? Promise.resolve(null) : call(c.g.partner.id, c.baseUrl, "GET", `/cards/${k.id}`).catch(() => null)))),
    call(c.g.partner.id, c.baseUrl, "GET", "/fees"),
  ]);
  const rule = (fees.status === 200 ? fees.data?.schedule?.card_issuance : null) as FeeRule | null;
  return {
    cards: list.map((k: any, i: number) => {
      const now = live[i]?.status === 200 ? live[i]!.data : null, row = now?.card ?? k;
      return {
        id: String(k.id), currency: String(k.currency ?? "NGN").toLowerCase(), brand: text(k.brand, 20), last4: lastFour(k.masked_pan), name: text(k.card_name, 40),
        expiry: k.expiry_month && k.expiry_year ? `${String(k.expiry_month).padStart(2, "0")}/${String(k.expiry_year).slice(-2)}` : null,
        status: String(row.status ?? k.status), empty: (row.frozen_reason ?? k.frozen_reason) === "zero_balance", saving: (row.frozen_reason ?? k.frozen_reason) === "savings" && String(row.status ?? k.status) !== "active", balance: amount(now?.balance),
        // A card tied to the bank account spends from that balance and is never loaded.
        linked: (row.funding ?? k.funding) === "account",
      };
    }),
    naira_card_fee: rule ? fromUnits(computeFee("0", rule), 2) : null,
    needs_profile: !c.g.customer.sudo_customer_id, has_bank: Boolean(c.g.customer.safehaven_account_number), can_pay: has(c.g.s, "payments"),
  };
}
async function nairaCard(c: Ctx, input: unknown) {
  const b = NairaCardInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  if (!c.g.customer.sudo_customer_id) {
    if (!b.data.dob || !b.data.address) return no("A few details first", "Enter your date of birth and home address to get a card.");
    const h = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/cardholder`, { dob: b.data.dob, address: b.data.address });
    if (h.status !== 200 && h.status !== 201) return sorry(c, h);
  }
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/cards`, nairaCardBody(b.data, key(c, b.data.key)));
  return (r.status === 200 || r.status === 201) && r.data?.card ? { ok: true as const, pending: false } : sorry(c, r);
}
async function dollarCardQuote(c: Ctx, input: unknown) {
  const b = z.object({ amount: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/), new_card: z.boolean() }).safeParse(input);
  if (!b.success) return no("Check the amount", "Enter an amount in dollars.");
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `/cards/usd/quote?amount=${b.data.amount}&new_card=${b.data.new_card}`);
  if (r.status !== 200 || !r.data?.ngn?.total) return sorry(c, r);
  return { ok: true as const, rate: String(r.data.rate), usd_fee: String(r.data.usd?.fee ?? "0"), ngn_total: String(r.data.ngn.total) };
}
async function dollarCard(c: Ctx, input: unknown) {
  const b = DollarCardInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/cards`, { currency: "USD", name: cardName(c.g.customer.first_name, c.g.customer.last_name), amount: b.data.amount, idempotency_key: key(c, b.data.key) });
  return [200, 201, 202].includes(r.status) && r.data?.card ? { ok: true as const, pending: r.data.card.status === "pending" } : sorry(c, r, { amount: b.data.amount });
}
async function cardTopup(c: Ctx, input: unknown): Promise<PaymentResult> {
  const b = CardTopupRequest.safeParse(input);
  if (!b.success) return bad(b.error);
  const card = await ownCard(c, b.data.card_id);
  if (!card) return no("We couldn't find that card", "Nothing was charged.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `/cards/${card.id}/topup`, { amount: b.data.amount, idempotency_key: key(c, b.data.key) });
  return done(r) ?? (await sorry(c, r, String(card.currency).toUpperCase() === "USD" ? {} : { amount: b.data.amount }));
}
async function cardFreeze(c: Ctx, input: unknown) {
  const b = CardFreezeInput.safeParse(input);
  const card = b.success ? await ownCard(c, b.data.card_id) : null;
  if (!b.success || !card) return no("We couldn't find that card", "Nothing changed.");
  // Anyone looking at the page may stop a card; switching it back on needs a page that may move money.
  if (!b.data.frozen) { const stop = mayPay(c); if (stop) return stop; }
  const r = await call(c.g.partner.id, c.baseUrl, "PATCH", `/cards/${card.id}`, { status: b.data.frozen ? "inactive" : "active" });
  return r.status === 200 ? { ok: true as const } : sorry(c, r);
}
/** Full details only after customer ownership and PIN proof. The temporary naira exception uses the same recorded route. */
async function cardSecret(c: Ctx, input: unknown) {
  const b = CardSecretInput.safeParse(input);
  const card = b.success ? await ownCard(c, b.data.card_id) : null;
  if (!b.success || !card) return no("We couldn't find that card", "Nothing changed.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const { directRevealAllowed } = await import("./card-reveal.server");
  if (card.provider === "maplerad" || directRevealAllowed(c.g.partner.id)) {
    const r = await call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/secure`);
    if (r.status !== 200 || !r.data?.number) return sorry(c, r);
    return { ok: true as const, kind: "shown" as const, number: String(r.data.number), cvv: String(r.data.cvv), expiry: text(r.data.expiry, 10), name: text(r.data.name, 40), address: r.data.billing_address ?? null };
  }
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/token`);
  if (r.status !== 200 || !r.data?.token) return sorry(c, r);
  return { ok: true as const, kind: "vault" as const, token: String(r.data.token), vault_id: String(r.data.vault_id), card_ref: String(r.data.card_id), pin_changed: typeof r.data.pin_changed === "boolean" ? r.data.pin_changed : null };
}
/** Changes the card's own PIN, after the account PIN. Only naira cards have one, and neither PIN is kept. */
async function cardPin(c: Ctx, input: unknown) {
  const b = CardPinChangeInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const card = await ownCard(c, b.data.card_id);
  if (!card) return no("We couldn't find that card", "Nothing changed.");
  if (card.provider === "maplerad") return no("This card has no PIN to change", "Nothing changed.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "PUT", `/cards/${card.id}/pin`, { old_pin: b.data.old_pin, new_pin: b.data.new_pin });
  return r.status === 200 && r.data?.changed === true ? { ok: true as const } : sorry(c, r);
}
/** Card activity: payments and money added, payments that were refused, and whether a payment was reported. */
async function cardActivity(c: Ctx, input: unknown) {
  const b = z.object({ card_id: z.string().uuid() }).safeParse(input);
  const card = b.success ? await ownCard(c, b.data.card_id) : null;
  if (!card) return { items: null };
  const naira = card.provider !== "maplerad";
  const [r, refused, reports] = await Promise.all([
    call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/transactions?limit=15`),
    naira ? call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/authorizations?limit=30`).catch(() => null) : Promise.resolve(null),
    naira ? call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/disputes`).catch(() => null) : Promise.resolve(null),
  ]);
  if (r.status !== 200) return { items: null };
  const reported = new Map<string, string>((reports ? rows(reports) : []).map((x) => [String(x?.transaction_id), String(x?.status ?? "submitted")]));
  const paid = rows(r).map((t) => {
    const id = typeof t?.id === "string" && /^[a-f0-9]{24}$/i.test(t.id) ? t.id : null, debit = t?.direction !== "credit";
    return {
      id, what: text(t?.merchant?.name ?? t?.merchant, 60) ?? (debit ? "Card payment" : "Money added"), direction: debit ? "debit" : "credit", amount: String(t?.amount ?? "0").replace(/^-/, ""), currency: String(t?.currency ?? "ngn"), at: text(t?.created_at, 40),
      refused: null as string | null, reported: id && reported.has(id) ? reported.get(id)! : null,
      // A card payment can be reported for a day after it was made. A report still on its way can be sent again:
      // the repeat finds the first one and looks it up, so the payment is never reported twice.
      can_report: Boolean(naira && id && debit && (!reported.has(id) || reported.get(id) === "being_submitted") && withinDisputeWindow(t?.created_at)),
    };
  });
  const declined = (refused ? rows(refused) : []).filter((a) => a?.status === "declined").map((a) => ({
    id: null, what: text(a?.merchant?.name, 60) ?? "Card payment", direction: "debit", amount: String(a?.amount ?? "0"), currency: String(a?.currency ?? "ngn"), at: text(a?.created_at, 40),
    refused: text(a?.reason, 80) ?? "Not approved.", reported: null, can_report: false,
  }));
  const when = (v: string | null) => (v ? Date.parse(v) || 0 : 0);
  return { items: [...paid, ...declined].sort((x, y) => when(y.at) - when(x.at)).slice(0, 20) };
}
/** Where the card works and its own daily and monthly limits. Category rules a business set are never shown or changed here. */
async function cardControls(c: Ctx, input: unknown) {
  const b = z.object({ card_id: z.string().uuid() }).safeParse(input);
  const card = b.success ? await ownCard(c, b.data.card_id) : null;
  if (!card || card.provider === "maplerad") return no("We couldn't find that card", "Nothing changed.");
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/controls`);
  const k = r.status === 200 ? r.data?.controls : null;
  if (!k?.channels) return sorry(c, r);
  const own = (interval: string): string => { const l = (Array.isArray(k.limits) ? k.limits : []).find((x: any) => x?.interval === interval && !(x?.categories?.length)); return l ? String(Math.round(Number(l.amount))) : ""; };
  return { ok: true as const, channels: { atm: k.channels.atm !== false, pos: k.channels.pos !== false, web: k.channels.web !== false, mobile: k.channels.mobile !== false }, daily: own("daily"), monthly: own("monthly") };
}
async function cardControlsSet(c: Ctx, input: unknown) {
  const b = CardLimitsInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const card = await ownCard(c, b.data.card_id);
  if (!card || card.provider === "maplerad") return no("We couldn't find that card", "Nothing changed.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const now = await call(c.g.partner.id, c.baseUrl, "GET", `/cards/${card.id}/controls`);
  if (now.status !== 200 || !now.data?.controls) return sorry(c, now);
  // Only the card's own daily and monthly limits are replaced; any other limit on the card stays as it is.
  const kept = (Array.isArray(now.data.controls.limits) ? now.data.controls.limits : []).filter((l: any) => !(["daily", "monthly"].includes(l?.interval) && !(l?.categories?.length)))
    .map((l: any) => ({ amount: String(Math.round(Number(l.amount))), interval: String(l.interval), ...(l.categories?.length ? { categories: l.categories } : {}) }));
  const mine = ([["daily", b.data.daily], ["monthly", b.data.monthly]] as const).filter(([, v]) => Number(v) > 0).map(([interval, v]) => ({ amount: String(Number(v)), interval }));
  const r = await call(c.g.partner.id, c.baseUrl, "PUT", `/cards/${card.id}/controls`, { channels: b.data.channels, limits: [...kept, ...mine] });
  return r.status === 200 && r.data?.controls ? { ok: true as const } : sorry(c, r);
}
/** Reports one of the customer's own card payments. Nothing is promised about the outcome. */
async function cardReport(c: Ctx, input: unknown) {
  const b = CardReportInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const card = await ownCard(c, b.data.card_id);
  if (!card || card.provider === "maplerad") return no("We couldn't find that card", "Nothing was reported.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `/cards/${card.id}/disputes`, { transaction_id: b.data.transaction_id, reason: b.data.reason, explanation: b.data.explanation });
  return [200, 201, 202].includes(r.status) && r.data?.dispute ? { ok: true as const, pending: r.status === 202 } : sorry(c, r);
}
/** Closes the customer's own naira card for good, after the account PIN. */
async function cardClose(c: Ctx, input: unknown) {
  const b = CardCloseRequest.safeParse(input);
  if (!b.success) return bad(b.error);
  const card = await ownCard(c, b.data.card_id);
  if (!card || card.provider === "maplerad") return no("We couldn't find that card", "Nothing changed.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `/cards/${card.id}/close`, { reason: b.data.reason });
  return r.status === 200 && r.data?.closed === true ? { ok: true as const } : sorry(c, r);
}

// ───── Crypto ─────
const COINS = ["usdt", "usdc", "btc", "eth", "ngn"];
async function cryptoHome(c: Ctx) {
  const open = Boolean(c.g.customer.quidax_user_id);
  const [rates, wallets] = await Promise.all([
    call(c.g.partner.id, c.baseUrl, "GET", "/rates?pairs=usdtngn,btcngn,ethngn"),
    open ? call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/wallets`) : Promise.resolve(null),
  ]);
  const prices = rates.status === 200 && rates.data?.rates ? Object.entries(rates.data.rates as Record<string, any>).filter(([, v]) => v && !v.error).map(([, v]) => ({ coin: String(v.base), buy: String(v.buy_price), sell: String(v.sell_price), market: String(v.market_price) })) : [];
  const held = wallets ? rows(wallets).filter((w) => COINS.includes(String(w?.currency)) || Number(w?.balance) > 0).map((w) => ({ coin: String(w.currency), balance: String(w.balance ?? "0") })) : [];
  held.sort((a, b) => (COINS.indexOf(a.coin) + 99) % 99 - (COINS.indexOf(b.coin) + 99) % 99);
  const list = open ? await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/crypto/orders`) : null;
  const orders = list ? rows(list).filter((o) => o?.status === "processing").slice(0, 10).map((o) => ({ id: String(o.id), coin: String(o.coin), coins: String(o.coins), naira: String(o.naira), at: text(o.created_at, 40) })) : [];
  const sold = open ? await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/crypto/sales`) : null;
  const sales = sold ? rows(sold).filter((o) => o?.status === "processing").slice(0, 10).map(saleView) : [];
  return { open, wallets: wallets && wallets.status !== 200 ? null : held, prices, orders, sales, can_sell: Boolean(c.g.customer.safehaven_account_number), networks: Object.fromEntries(Object.entries(SEND_NETWORKS).map(([k, v]) => [k, v.map((n) => ({ id: n.id, label: n.label }))])), exchange_fee_pct: Number(rates.data?.exchange_fee_pct ?? 0), exchange_fee_usdt: Number(rates.data?.exchange_fee_usdt ?? 0) || 0, can_pay: has(c.g.s, "payments"), can_buy: Boolean(c.g.customer.safehaven_account_number) };
}
/** A sale as the bank's screens show it: where it is, in four steps, and never anything about how it is priced. */
function saleView(o: any) {
  const p = o?.progress ?? null;
  return { id: String(o?.id ?? ""), coin: String(o?.coin ?? ""), coins: String(o?.coins ?? "0"), naira: String(o?.naira ?? "0"), status: o?.status === "completed" ? "completed" : o?.status === "failed" ? "failed" : "processing", step: Math.min(4, Math.max(1, Number(p?.step) || 1)), message: text(p?.message, 160), ending: text(o?.paid_to?.account_ending, 4), at: text(o?.created_at, 40) };
}
async function sellQuote(c: Ctx, input: unknown) {
  const b = SellQuoteRequest.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/sell/quote`, b.data);
  if (r.status !== 200 || !r.data?.rate) return sorry(c, r);
  return { ok: true as const, coin: b.data.coin, give: String(r.data.give), rate: String(r.data.rate), get: String(r.data.get), exchange_fee: String(r.data.exchange_fee?.amount ?? "0") };
}
/** Sells a coin into the customer's own bank account. The naira arrives at once, or the sale is shown as being processed until it does. */
async function sell(c: Ctx, input: unknown) {
  const b = SellRequest.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/sell`, { coin: b.data.coin, amount: b.data.amount, min_rate: b.data.rate, idempotency_key: key(c, b.data.key) });
  if (r.status === 409 && r.data?.error === "price_moved") return { ...no("The price just moved", "Nothing was taken. Look at the new price and approve again."), moved: true };
  if ([200, 201, 202].includes(r.status) && r.data?.sale) return { ok: true as const, sale: saleView(r.data.sale) };
  return sorry(c, r);
}
/** One sale, read again while the customer watches it. */
async function saleNow(c: Ctx, input: unknown) {
  const b = z.object({ id: z.string().uuid() }).safeParse(input);
  if (!b.success) return { ok: false as const };
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/crypto/sales/${b.data.id}`);
  return r.status === 200 && r.data?.sale ? { ok: true as const, sale: saleView(r.data.sale) } : { ok: false as const };
}
/** The networks a coin can be received on right now, as the provider lists them. */
async function receiveNetworks(c: Ctx, input: unknown) {
  const b = z.object({ coin: z.enum(RECEIVABLE) }).safeParse(input);
  if (!b.success) return { ok: false as const, networks: [] };
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/wallets/${b.data.coin}/networks`);
  if (r.status !== 200) return { ok: false as const, networks: [] };
  return { ok: true as const, standard: text(r.data?.default_network, 20), networks: rows(r).filter((n) => n?.deposits === true).map((n) => ({ id: String(n.id), name: String(n.name) })) };
}
/** The customer's own auto-convert choice and where the naira is paid. */
async function autoConvertNow(c: Ctx) {
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/crypto/auto-convert`);
  return r.status === 200 && r.data?.auto_convert ? { ok: true as const, auto: autoView(r.data.auto_convert) } : { ok: false as const };
}
const autoView = (a: any) => ({ on: a?.enabled === true, mine: a?.choice === true || a?.choice === false, minimum: text(a?.minimum_ngn, 12) ?? "0", bank: text(a?.pays_into?.bank, 60), ending: text(a?.pays_into?.account_ending, 4), own_account: a?.pays_into?.own_account === true, has_account: Boolean(a?.pays_into) });
const AutoSet = z.object({ on: z.boolean(), pin: z.string().max(12).optional(), bank_code: z.string().regex(/^\d{3,6}$/).optional(), account_number: z.string().regex(/^\d{10}$/).optional(), bank_name: z.string().max(60).optional() });
/** Switches auto-convert for this customer. Naming or changing the bank account the naira goes to needs their PIN. */
async function autoConvertSet(c: Ctx, input: unknown) {
  const b = AutoSet.safeParse(input);
  if (!b.success) return bad(b.error);
  const account = b.data.bank_code && b.data.account_number ? { bank_code: b.data.bank_code, account_number: b.data.account_number, ...(b.data.bank_name ? { bank_name: b.data.bank_name.replace(/[^\p{L}\p{N} .,&'()-]/gu, "").trim().slice(0, 60) } : {}) } : null;
  if (account) {
    const stop = await withPin(c, b.data.pin ?? "");
    if (stop) return stop;
  }
  const r = await call(c.g.partner.id, c.baseUrl, "PUT", `${me(c)}/crypto/auto-convert`, { enabled: b.data.on, ...(account ? { destination: account } : {}) });
  if (r.status === 200 && r.data?.auto_convert) return { ok: true as const, auto: autoView(r.data.auto_convert) };
  if (r.data?.error === "destination_not_found") return no("We couldn't find that account", "Check the bank and the account number. Nothing was changed.");
  if (r.data?.error === "destination_name_mismatch") return no("That account is in another name", "Naira from your crypto can only be paid to an account in your own name. Nothing was changed.");
  if (r.data?.error === "no_payout_account") return { ...no("Add your bank account first", "Tell us which account in your own name the naira should go to."), needs_account: true };
  return sorry(c, r);
}
async function cryptoOpen(c: Ctx) {
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/activate`);
  return r.status === 200 || r.status === 201 ? { ok: true as const } : sorry(c, r);
}
async function cryptoAddress(c: Ctx, input: unknown) {
  const b = z.object({ coin: z.string().regex(/^[a-z0-9]{2,10}$/), network: z.string().regex(/^[a-z0-9]{2,20}$/).optional() }).safeParse(input);
  if (!b.success) return no("Choose a coin", "Pick what you want to receive.");
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/wallets/${b.data.coin}/address${b.data.network ? `?network=${b.data.network}` : ""}`);
  if (r.status !== 200) return sorry(c, r);
  return r.data?.address ? { ok: true as const, address: String(r.data.address), network: text(r.data.network, 20), tag: text(r.data.destination_tag, 50) } : { ok: true as const, address: null, network: text(r.data?.network, 20), tag: null };
}
async function swapQuote(c: Ctx, input: unknown) {
  const b = SwapQuoteInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", "/conversions/quote", { customer_id: c.g.customer.id, from_currency: b.data.from, to_currency: b.data.to, from_amount: b.data.amount });
  if (r.status !== 200 || !r.data?.quote_id) return sorry(c, r);
  return { ok: true as const, quote_id: String(r.data.quote_id), from: b.data.from, to: b.data.to, pay: b.data.amount, get: String(r.data.to_amount), exchange_fee: String(r.data.exchange_fee?.amount ?? "0"), expires_at: text(r.data.expires_at, 40) };
}
async function swap(c: Ctx, input: unknown): Promise<PaymentResult> {
  const b = SwapInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `/conversions/${encodeURIComponent(b.data.quote_id)}/execute`, { customer_id: c.g.customer.id, idempotency_key: key(c, b.data.key) });
  return done(r) ?? (await sorry(c, r));
}

async function buyQuote(c: Ctx, input: unknown) {
  const b = BuyQuoteRequest.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/buy/quote`, b.data);
  if (r.status !== 200 || !r.data?.rate) return sorry(c, r);
  return { ok: true as const, coin: b.data.coin, pay: String(r.data.pay), rate: String(r.data.rate), get: String(r.data.get), exchange_fee: String(r.data.exchange_fee?.amount ?? "0") };
}
/** Pays for crypto from the bank balance. The order is complete at once, or "pending" while the coins are on their way. */
async function buy(c: Ctx, input: unknown): Promise<PaymentResult | (Failed & { moved?: boolean })> {
  const b = BuyRequest.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/buy`, { coin: b.data.coin, amount: b.data.amount, max_rate: b.data.rate, idempotency_key: key(c, b.data.key) });
  if (r.status === 409 && r.data?.error === "price_moved") return { ...no("The price just moved", "Nothing was taken. Look at the new price and approve again."), moved: true };
  return done(r) ?? (await sorry(c, r, { amount: b.data.amount }));
}
async function sendFee(c: Ctx, amount: string): Promise<string> {
  const r = await call(c.g.partner.id, c.baseUrl, "GET", "/fees");
  const rule = r.status === 200 ? (r.data?.schedule?.crypto_withdrawal as FeeRule | undefined) : undefined;
  try { return rule ? fromUnits(computeFee(amount, rule)) : "0"; } catch { return "0"; }
}
async function sendCheck(c: Ctx, input: unknown) {
  const b = SendCryptoCheck.safeParse(input);
  if (!b.success) return bad(b.error);
  const wrong = addressProblem(b.data.coin, b.data.network, b.data.address);
  if (wrong) return no("Check the address", wrong);
  return { ok: true as const, fee: await sendFee(c, b.data.amount) };
}
async function sendCrypto(c: Ctx, input: unknown): Promise<PaymentResult> {
  const b = SendCryptoInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const wrong = addressProblem(b.data.coin, b.data.network, b.data.address);
  if (wrong) return no("Check the address", wrong);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const net = SEND_NETWORKS[b.data.coin]?.find((n) => n.id === b.data.network)?.send;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", "/transfers/crypto", { customer_id: c.g.customer.id, currency: b.data.coin, amount: b.data.amount, address: b.data.address.trim(), ...(net ? { network: net } : {}), idempotency_key: key(c, b.data.key) });
  return done(r) ?? (await sorry(c, r));
}

// ───── Dollars ─────
async function dollarsHome(c: Ctx) {
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/usd-account`);
  if (r.status === 404) return { state: "none" as const, can_pay: has(c.g.s, "payments") };
  const a = r.data?.usd_account;
  if (r.status !== 200 || !a) return { state: "unavailable" as const, can_pay: false };
  const d = a.details, us = Array.isArray(d?.instructions) ? d.instructions : [];
  return {
    state: String(a.status) as string, can_pay: has(c.g.s, "payments"), check_url: typeof a.kyc_link === "string" && a.kyc_link.startsWith("https://") ? a.kyc_link : null,
    reasons: (Array.isArray(a.decline_reasons) ? a.decline_reasons : []).map((x: unknown) => text(x, 160)).filter(Boolean) as string[],
    balance: a.balance?.available ?? null,
    details: d ? { name: text(d.account_name), number: text(d.account_number, 40), bank: text(d.bank_name), consent_url: d.consent_required && typeof d.consent_url === "string" && d.consent_url.startsWith("https://") ? d.consent_url : null, routes: us.slice(0, 4).map((x: any) => ({ type: text(x.type, 20), routing: text(x.routing_number, 20), swift: text(x.swift_code, 20), number: text(x.account_number, 40), bank: text(x.bank_name), address: text(x.bank_address, 160) })) } : null,
  };
}
async function dollarsApply(c: Ctx, input: unknown) {
  const b = DollarAccountInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/usd-account`, { ...b.data, redirect_url: c.returnUrl });
  const link = r.data?.usd_account?.kyc_link;
  if (![200, 202].includes(r.status)) return sorry(c, r);
  return { ok: true as const, url: typeof link === "string" && link.startsWith("https://") ? link : null };
}
async function dollarsQuote(c: Ctx, input: unknown) {
  const b = z.object({ amount: z.string().regex(/^\d{1,6}(\.\d{1,2})?$/) }).safeParse(input);
  if (!b.success) return no("Check the amount", "Enter an amount in dollars.");
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/usd-account/quote?amount=${b.data.amount}`);
  return r.status === 200 && r.data?.ngn?.amount ? { ok: true as const, rate: String(r.data.rate), ngn: String(r.data.ngn.amount) } : sorry(c, r);
}
async function dollarsConvert(c: Ctx, input: unknown): Promise<PaymentResult> {
  const b = DollarConvertInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/usd-account/convert`, { amount: b.data.amount, idempotency_key: key(c, b.data.key) });
  return done(r) ?? (await sorry(c, r));
}

// ───── Help: the customer's conversation with the business's own team ─────
const HelpSend = z.object({ body: z.string().trim().min(1).max(2000), key: z.string().regex(/^[A-Za-z0-9]{8,64}$/) });
async function supportHome(c: Ctx) {
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/support`);
  if (r.status !== 200) return { ok: false as const, state: null, messages: [] };
  // Opening the conversation is reading it.
  if (r.data?.thread?.unread === true) await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/support/read`).catch(() => null);
  return {
    ok: true as const, state: r.data?.thread?.status === "closed" ? ("closed" as const) : r.data?.thread ? ("open" as const) : null,
    messages: (Array.isArray(r.data?.messages) ? (r.data.messages as any[]) : []).map((m) => ({ id: String(m.id), from: m.from === "staff" ? "staff" : m.from === "assistant" ? "assistant" : "customer", body: String(m.body ?? ""), created_at: String(m.created_at ?? "") })),
  };
}
async function supportSend(c: Ctx, input: unknown) {
  const b = HelpSend.safeParse(input);
  if (!b.success) return no("Write your message", "Tell us what you need help with.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/support/messages`, { body: b.data.body, from: "customer", idempotency_key: key(c, b.data.key) });
  if (r.status !== 200 && r.status !== 201) return no("Your message was not sent", r.status === 429 ? "That is a lot of messages in a short time. Try again in a little while." : "Please try again in a moment.");
  return supportHome(c);
}

/** One page of the customer's own payments, newest first, in the same customer-safe shape as the home screen. */
async function activityList(c: Ctx, input: unknown) {
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
  const b = z.object({ page: z.number().int().min(0).max(1000).default(0), from: day, to: day }).safeParse(input ?? {});
  if (!b.success) return { lines: null };
  if (!c.g.customer.safehaven_account_id) return { lines: [], more: false };
  const range = `${b.data.from ? `&from=${b.data.from}` : ""}${b.data.to ? `&to=${b.data.to}` : ""}`;
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/statement?page=${b.data.page}&limit=${HISTORY_PAGE}${range}`);
  if (r.status !== 200 || !Array.isArray(r.data?.data)) return { lines: null };
  return hostedHistory(r.data, b.data.page, c.g.s.opened_by === "customer");
}

/**
 * The customer's year in a few figures, counted from their own statement. At most `YEAR_LINES` payments are
 * read; a year with more says so (`complete: false`) instead of passing a part off as the whole.
 */
async function activityYear(c: Ctx, input: unknown) {
  const b = z.object({ last_year: z.boolean().optional() }).safeParse(input ?? {});
  if (!b.success) return { ok: false as const };
  const year = reviewYear(b.data.last_year === true, Date.now());
  if (!c.g.customer.safehaven_account_id) return yearReview([], year, true);
  const page = (n: number) => call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/statement?page=${n}&limit=100&from=${year}-01-01&to=${year}-12-31`);
  const first = await page(0);
  if (first.status !== 200 || !Array.isArray(first.data?.data)) return { ok: false as const };
  const total = Number(first.data?.pagination?.total);
  const pages = Number.isFinite(total) ? Math.min(YEAR_LINES / 100, Math.ceil(total / 100)) : 1;
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 1)));
  if (rest.some((r) => r.status !== 200 || !Array.isArray(r.data?.data))) return { ok: false as const };
  const lines = [first, ...rest].flatMap((r) => hostedActivity(r.data.data, 100, false));
  return yearReview(lines, year, Number.isFinite(total) && total <= YEAR_LINES);
}

// ───── Rewards ─────
/** What the customer earned, what is on, and their invite. Read for this session's own customer only. */
async function rewardsHome(c: Ctx) {
  if (c.g.customer.pooled) return { ok: false as const };
  const view = await (await import("./rewards.server")).customerRewards(c.sb, c.g.partner.id, c.g.customer);
  return view && (view.program.on || Number(view.balance.earned) > 0) ? { ok: true as const, ...view } : { ok: false as const };
}
/** Moves everything available into the customer's own balance. It can only ever go to them, so no PIN is asked. */
async function rewardsMove(c: Ctx, input: unknown) {
  const b = z.object({ key: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) }).safeParse(input);
  if (!b.success) return no("That didn't go through", "Nothing was moved. Please try again.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/rewards/redeem`, { idempotency_key: key(c, b.data.key) });
  const move = r.data?.redemption;
  if ((r.status === 200 || r.status === 201 || r.status === 202) && move) return { ok: true as const, status: move.status === "successful" ? "successful" : "pending", amount: String(move.amount ?? "0.00") };
  const code = String(r.data?.error ?? "");
  if (code === "in_progress") return { ok: true as const, status: "pending", amount: String(move?.amount ?? "0.00") };
  if (code === "below_minimum") return no("Not enough rewards yet", `You can move your rewards once you have ₦${Number(r.data?.minimum ?? 0).toLocaleString("en-NG")}. Nothing was moved.`);
  if (code === "wallet_limit") return no("Your balance is near its limit", "Verify your identity under Account to hold more, then move your rewards. They are safe until then.");
  if (code === "customer_on_hold" || code === "customer_held") return no("Your account is on hold", "Your rewards are safe. Message the team for help.");
  if (code === "approval_required") return no("Not open yet", "Rewards can be moved once this app is live. Nothing was moved.");
  return no("That didn't go through", "Your rewards are still here. Please try again in a moment.");
}

/** A promo code the customer typed. The database decides; the customer is told only what they can do about it. */
async function rewardsPromo(c: Ctx, input: unknown) {
  const b = z.object({ code: z.string().trim().min(1).max(40) }).safeParse(input);
  if (!b.success || c.g.customer.pooled) return no("That code didn't work", "Check it and try again.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/rewards/promo`, { code: b.data.code });
  if (r.status === 201 && r.data?.ok) return { ok: true as const, amount: String(r.data.amount ?? "0.00") };
  const code = String(r.data?.error ?? "");
  if (code === "already_used") return no("You've used this code", "Each code works once per person.");
  if (code === "verify_first") return no("Confirm your account first", "Codes work once your bank account is open. Finish that under Account, then enter the code again.");
  if (code === "used_up" || code === "ended" || code === "unavailable") return no("This code has ended", "It can't be used any more.");
  if (code === "too_many") return no("Too many tries", "Wait an hour, then try again.");
  if (code === "customer_on_hold" || code === "customer_held") return no("Your account is on hold", "Message the team for help.");
  if (code === "approval_required") return no("Not open yet", "Codes work once this app is live.");
  return no("That code didn't work", "Check it and try again.");
}

// ───── Sending to another customer of the same business ─────
const PEOPLE_WORDS: Record<string, [string, string]> = {
  recipient_not_found: ["We couldn't find that person", "Check their username, phone number or account number. Nothing was sent."],
  invalid_recipient: ["We couldn't find that person", "Enter their username, phone number or account number. Nothing was sent."],
  customer_not_found: ["We couldn't find that person", "Nothing was sent."],
  invalid_transfer: ["That is your own account", "Choose someone else to send to. Nothing was sent."],
  verification_required_to_send: ["Finish your identity check first", "Sending opens once your identity is confirmed, under Account. Nothing was sent."],
  single_transfer_limit: ["That is above your limit", "Your level sends less than this at a time. Upgrade your level under Account to send more. Nothing was sent."],
  daily_transfer_limit: ["That is above today's limit", "You have reached what your level can send in a day. Nothing was sent."],
  transfer_not_available: ["This can't be sent here", "Nothing was sent."],
  recipient_limit: ["They can't receive that much yet", "This would take them above what their level can hold. Try a smaller amount. Nothing was sent."],
  insufficient: ["Not enough money", "Your balance does not cover this. Nothing was sent."],
};
const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
const Who = z.string().trim().min(3).max(120);
const Naira = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/);
type Person = { ok: true; id: string; name: string; username: string | null; fee: string } | Failed;
/** Someone else at this business, by username, phone or account number. Never by email or an id, and never the customer themselves. */
async function person(c: Ctx, who: string, amt?: string): Promise<Person> {
  const q = recipientQuery(who);
  if (!q || q.by === "id" || q.by === "email") return no(...PEOPLE_WORDS["invalid_recipient"]!);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", "/transfers/wallet/resolve", { recipient: who, ...(amt ? { amount: amt } : {}) });
  const found = r.status === 200 ? r.data?.recipient : null;
  if (!found?.customer_id) { const known = PEOPLE_WORDS[String(r.data?.error ?? "")]; return known ? no(known[0], known[1]) : sorry(c, r); }
  if (found.customer_id === c.g.customer.id) return no(...PEOPLE_WORDS["invalid_transfer"]!);
  const name = text(found.name, 80);
  if (!name) return no(...PEOPLE_WORDS["recipient_not_found"]!);
  return { ok: true, id: String(found.customer_id), name, username: text(found.username, 20), fee: amount(r.data?.fee) ?? "0.00" };
}
async function peopleFind(c: Ctx, input: unknown) {
  const b = z.object({ who: Who, amount: Naira.optional() }).safeParse(input);
  if (!b.success) return no(...PEOPLE_WORDS["invalid_recipient"]!);
  const p = await person(c, b.data.who, b.data.amount);
  return p.ok ? { ok: true as const, name: p.name, username: p.username, fee: p.fee } : p;
}
/** `name` is who the customer was shown: the money goes to that person or to nobody. */
async function peopleSend(c: Ctx, input: unknown): Promise<PaymentResult> {
  const b = z.object({ who: Who, amount: Naira, narration: z.string().trim().max(60).optional(), name: z.string().max(80).optional(), pin: z.string(), key: z.string().min(8).max(80) }).safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const p = await person(c, b.data.who, b.data.amount);
  if (!p.ok) return p;
  if (b.data.name !== undefined && !sameName(b.data.name, p.name)) return no("That person's details have changed", "Go back and start again. Nothing was sent.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", "/transfers/wallet", { customer_id: c.g.customer.id, to_customer_id: p.id, amount: b.data.amount, ...(b.data.narration ? { narration: b.data.narration } : {}), idempotency_key: key(c, b.data.key) });
  const ended = done(r);
  if (ended) return ended;
  const known = PEOPLE_WORDS[String(r.data?.error ?? "")];
  return known ? no(known[0], known[1]) : sorry(c, r, { amount: b.data.amount });
}

// ───── Thrift groups ─────
const THRIFT_WORDS: Record<string, [string, string]> = {
  thrift_off: ["Thrift isn't offered here", "Nothing was changed."],
  verify_first: ["Open your bank account first", "Thrift groups are for people with a confirmed account. Finish that under Account, then come back."],
  customer_on_hold: ["Your account is on hold", "Message the team for help. Nothing was changed."],
  customer_held: ["Your account is on hold", "Message the team for help. Nothing was changed."],
  too_many_groups: ["That's the most groups you can be in", "Finish or close one before joining another."],
  too_many: ["Too many tries", "Wait an hour, then try again."],
  no_such_group: ["That code didn't match a group", "Check it with the person who invited you. Groups that have started take no new members."],
  group_full: ["This group is full", "Ask the person who made it for a place in their next one."],
  already_started: ["This group has started", "A group that has started runs until everyone has had their turn."],
  not_allowed: ["Only the person who made the group can do that", "Nothing was changed."],
  needs_members: ["A group needs at least 2 people", "Share the code, then start once someone has joined."],
  not_running: ["This group isn't running", "Nothing was moved."],
  no_such_round: ["That round isn't in this group", "Nothing was moved."],
  not_due: ["That round isn't due yet", "You can pay it from its day. Nothing was moved."],
  own_turn: ["This is your turn", "The others pay you this round. Nothing was moved."],
  approval_required: ["Not open yet", "Thrift groups open once this app is live."],
  invalid: ["Check the details", "Use whole naira from ₦100, and 2 to 30 people."],
};
const thriftNo = (r: Reply, fallback: [string, string]): Failed => { const w = THRIFT_WORDS[String(r.data?.error ?? "")] ?? fallback; return no(w[0], w[1]); };
const GroupRef = z.object({ group: z.string().uuid() });
/** The customer's groups. Not shown at all when the business does not offer thrift. */
async function thriftHome(c: Ctx) {
  if (c.g.customer.pooled) return { ok: false as const };
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/thrift`);
  return r.status === 200 && Array.isArray(r.data?.groups) ? { ok: true as const, groups: r.data.groups } : { ok: false as const };
}
async function thriftCreate(c: Ctx, input: unknown) {
  const b = ThriftCreateInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/thrift`, b.data);
  return r.status === 201 && r.data?.id ? { ok: true as const, id: String(r.data.id) } : thriftNo(r, ["The group wasn't made", "Nothing was changed. Please try again in a moment."]);
}
async function thriftJoin(c: Ctx, input: unknown) {
  const b = ThriftJoinInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/thrift/join`, b.data);
  return r.status === 200 && r.data?.id ? { ok: true as const, id: String(r.data.id) } : thriftNo(r, ["You weren't added", "Nothing was changed. Please try again in a moment."]);
}
async function thriftStart(c: Ctx, input: unknown) {
  const b = GroupRef.safeParse(input);
  if (!b.success) return no("That group isn't here", "Nothing was changed.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/thrift/${b.data.group}/start`, {});
  return r.status === 200 && r.data?.ok ? { ok: true as const } : thriftNo(r, ["The group didn't start", "Nothing was changed. Please try again in a moment."]);
}
async function thriftLeave(c: Ctx, input: unknown) {
  const b = GroupRef.extend({ member: z.string().uuid().optional() }).safeParse(input);
  if (!b.success) return no("That group isn't here", "Nothing was changed.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/thrift/${b.data.group}/leave`, b.data.member ? { member: b.data.member } : {});
  return r.status === 200 && r.data?.ok ? { ok: true as const, closed: Boolean(r.data.closed) } : thriftNo(r, ["That didn't go through", "Nothing was changed. Please try again in a moment."]);
}
/** Pays one round to the member whose turn it is. The PIN is asked first, and the payment is an ordinary in-app transfer. */
async function thriftPay(c: Ctx, input: unknown) {
  const b = GroupRef.extend({ round: z.number().int().min(1).max(30), pin: z.string() }).safeParse(input);
  if (!b.success) return no("That didn't go through", "Nothing was moved. Please try again.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/thrift/${b.data.group}/pay`, { round: b.data.round });
  if ((r.status === 200 || r.status === 201 || r.status === 202) && (r.data?.status === "paid" || r.data?.status === "processing")) return { ok: true as const, status: String(r.data.status) };
  const known = THRIFT_WORDS[String(r.data?.error ?? "")];
  return known ? no(known[0], known[1]) : sorry(c, r);
}

// ───── Target savings ─────
const SAVINGS_WORDS: Record<string, [string, string]> = {
  savings_off: ["Savings aren't offered here", "Nothing was changed."],
  verify_first: ["Open your bank account first", "Savings are set aside in your own bank account. Finish opening it under Account, then come back."],
  customer_on_hold: ["Your account is on hold", "Message the team for help. Nothing was changed."],
  customer_held: ["Your account is on hold", "Message the team for help. Nothing was changed."],
  too_many_goals: ["That's the most goals you can have", "Wait for one to open before starting another."],
  bad_date: ["Choose another day", "Pick a day after today, up to a year from now."],
  invalid: ["Check the details", "Use whole naira: a target from ₦1,000, and ₦100 or more each time."],
  no_such_goal: ["That goal isn't here", "Nothing was changed."],
  goal_ended: ["This goal has opened", "Start a new goal to keep saving. Nothing was set aside."],
  not_enough: ["Not enough money to set aside", "Add money to your account first. Nothing was changed."],
  payment_in_flight: ["A payment is still going through", "Wait a minute for it to finish, then set money aside. Nothing was changed."],
  card_pause_failed: ["Your card couldn't be paused", "A card that spends straight from your account is paused while money is set aside, and it couldn't be reached. Nothing was set aside."],
  balance_unavailable: ["Your balance can't be read right now", "Nothing was set aside. Please try again in a moment."],
  still_locked: ["This goal is still locked", "It opens on its day. Nothing was moved."],
  conflict: ["That was already done", "Check your goal before trying again."],
  no_plan: ["This goal has no plan", "Only a goal with a daily, weekly or monthly plan can be followed for you. Nothing was changed."],
  whole_days: ["Mark whole days", "A card is marked one day's amount at a time, up to its last day. Nothing was set aside."],
  approval_required: ["Not open yet", "Savings open once this app is live."],
  early_not_offered: ["This goal opens on its day", "Opening early isn't offered here. Nothing was changed."],
  not_locked: ["This goal is already open", "Nothing was changed."],
  breaking: ["This goal is being opened", "The fee is being confirmed. There is nothing more to do, and please don't try again."],
  fee_not_taken: ["The goal wasn't opened", "The fee wasn't taken and your goal is locked as before. You can try again."],
};
const savingsNo = (r: Reply, fallback: [string, string]): Failed => {
  const code = String(r.data?.error ?? ""), w = SAVINGS_WORDS[code] ?? fallback;
  if (code === "not_enough" && typeof r.data?.free === "string") return no(w[0], `You have ₦${Number(r.data.free).toLocaleString("en-NG", { minimumFractionDigits: 2 })} free to set aside. Nothing was changed.`);
  return no(w[0], w[1]);
};
const GoalRef = z.object({ goal: z.string().uuid() });
/** The customer's goals. Not shown at all when the business does not offer savings and nothing is set aside. */
async function savingsHome(c: Ctx) {
  if (c.g.customer.pooled) return { ok: false as const };
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/savings`);
  return r.status === 200 && Array.isArray(r.data?.goals) ? { ok: true as const, goals: r.data.goals, locked: String(r.data.locked ?? "0.00"), paused_cards: Number(r.data.paused_cards) || 0, on: r.data.on === true, akawo: r.data.akawo === true } : { ok: false as const };
}
async function savingsCreate(c: Ctx, input: unknown) {
  const b = SavingsCreateInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/savings`, b.data);
  return r.status === 201 && r.data?.id ? { ok: true as const, id: String(r.data.id) } : savingsNo(r, ["The goal wasn't made", "Nothing was changed. Please try again in a moment."]);
}
async function akawoCreate(c: Ctx, input: unknown) {
  const b = AkawoCreateInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/savings/akawo`, b.data);
  return r.status === 201 && r.data?.id ? { ok: true as const, id: String(r.data.id) } : savingsNo(r, ["The card wasn't made", "Nothing was changed. Please try again in a moment."]);
}
/** Sets money aside. The PIN is asked first: it takes money out of reach until the goal's day. */
async function savingsAdd(c: Ctx, input: unknown) {
  const b = GoalRef.extend({ amount: SavingsAddInput.shape.amount, key: z.string().min(8).max(80), pin: z.string() }).safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/savings/${b.data.goal}/add`, { amount: b.data.amount, idempotency_key: key(c, b.data.key) });
  return (r.status === 200 || r.status === 201) && r.data?.ok ? { ok: true as const, saved: String(r.data.saved), locked: String(r.data.locked) } : savingsNo(r, ["Nothing was set aside", "Please try again in a moment."]);
}
/** What opening a goal early would cost. Quiet when it isn't offered, so the screen simply doesn't show it. */
async function savingsBreakQuote(c: Ctx, input: unknown) {
  const b = GoalRef.safeParse(input);
  if (!b.success) return { ok: false as const };
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/savings/${b.data.goal}/break`);
  return r.status === 200 && typeof r.data?.fee === "string" ? { ok: true as const, saved: String(r.data.saved), fee: String(r.data.fee), get: String(r.data.get) } : { ok: false as const };
}
/** Opens a goal before its day for the business's fee. The PIN is asked first: a fee is taken. */
async function savingsBreak(c: Ctx, input: unknown) {
  const b = GoalRef.extend({ pin: z.string() }).safeParse(input);
  if (!b.success) return no("That goal isn't here", "Nothing was changed.");
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/savings/${b.data.goal}/break`, {});
  if (r.status === 201 && r.data?.ok) return { ok: true as const, status: "opened", fee: String(r.data.fee), amount: String(r.data.amount) };
  // The fee had no clear answer: the goal is held as being opened and settles by itself, never asked for twice.
  if (r.status === 202) return { ok: true as const, status: "processing" };
  return savingsNo(r, ["The goal wasn't opened", "Nothing was changed. Please try again in a moment."]);
}
/** Follow the plan for me. Switching it on asks the PIN: money will be set aside without asking each time. */
async function savingsAuto(c: Ctx, input: unknown) {
  const b = GoalRef.extend({ on: z.boolean(), pin: z.string().optional() }).safeParse(input);
  if (!b.success) return no("That goal isn't here", "Nothing was changed.");
  if (b.data.on) { const stop = await withPin(c, b.data.pin ?? ""); if (stop) return stop; }
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/savings/${b.data.goal}/auto`, { on: b.data.on });
  return r.status === 200 && r.data?.ok ? { ok: true as const, auto: r.data.auto === true } : savingsNo(r, ["That wasn't saved", "Nothing was changed. Please try again in a moment."]);
}
async function savingsRelease(c: Ctx, input: unknown) {
  const b = GoalRef.safeParse(input);
  if (!b.success) return no("That goal isn't here", "Nothing was changed.");
  const r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/savings/${b.data.goal}/release`, {});
  // An Akawo card closes through its kept day: paid out now, or held as being paid out when the bank's answer is unclear.
  if (r.status === 201 && r.data?.ok) return { ok: true as const, status: "opened", fee: String(r.data.fee), amount: String(r.data.amount) };
  if (r.status === 202) return { ok: true as const, status: "processing" };
  return r.status === 200 && r.data?.ok ? { ok: true as const, amount: String(r.data.amount) } : savingsNo(r, ["That didn't go through", "Nothing was changed. Please try again in a moment."]);
}

// ───── Money from abroad ─────
const REMIT_WORDS: Record<string, [string, string]> = {
  remit_off: ["Money from abroad isn't offered here", "Nothing was changed."],
  verify_first: ["Open your bank account first", "Money from abroad is paid into your own bank account. Finish opening it under Account, then come back."],
  customer_on_hold: ["Your account is on hold", "Message the team for help. Nothing was changed."],
  too_many_waiting: ["You have several links waiting", "Wait for one to be paid or to end, then make another."],
  approval_required: ["Not open yet", "Links open once this app is live."],
  level_required: ["Your account needs one more check", "Finish the next step under Account, then you can receive money from abroad."],
  unsupported_network: ["This can't be opened right now", "Nothing was changed. Please try again later."],
  network_deposits_off: ["This is paused right now", "Nothing was changed. Please try again later."],
  address_unavailable: ["Your link isn't ready yet", "Nothing was changed. Please try again in a moment."],
  crypto_unavailable: ["This can't be reached right now", "Nothing was changed. Please try again in a moment."],
};
/** The customer's requests for money from abroad. Not shown at all when the business does not offer it. */
async function remitHome(c: Ctx) {
  if (c.g.customer.pooled) return { ok: false as const };
  const r = await call(c.g.partner.id, c.baseUrl, "GET", `${me(c)}/remit`);
  return r.status === 200 && Array.isArray(r.data?.requests) ? { ok: true as const, requests: r.data.requests, sends: Array.isArray(r.data.sends) ? r.data.sends : [], can_pay: has(c.g.s, "payments") } : { ok: false as const };
}
const SEND_WORDS: Record<string, [string, string]> = {
  remit_off: ["This isn't available here", "Nothing was changed."],
  verify_first: ["Open your bank account first", "Sending abroad is paid from your bank balance."],
  customer_on_hold: ["Your account is on hold", "Message the team from Help. Nothing was taken."],
  not_allowed: ["This isn't available on this account", "Nothing was taken."],
  bad_address: ["Check the wallet address", "It doesn't match the network you chose. Nothing was taken."],
  too_many_moving: ["One is still on its way", "Wait for it to finish before sending another. Nothing was taken."],
  crypto_unavailable: ["We can't get a price right now", "Nothing was taken. Please try again in a moment."],
  fee_rate_unavailable: ["We can't get a price right now", "Nothing was taken. Please try again in a moment."],
  amount_below_fee: ["That amount is too small to send", "Try a larger amount. Nothing was taken."],
  payment_failed: ["Your bank didn't take the payment", "Nothing was sent. You can try again."],
};
/** The wallet the dollars pass through is opened quietly first: the customer never has to know it is there. */
async function withWallet(c: Ctx, run: () => Promise<Reply>): Promise<Reply> {
  const r = await run();
  if (!(r.status === 409 && r.data?.error === "customer_has_no_crypto_account")) return r;
  const opened = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/activate`);
  return opened.status >= 400 ? opened : run();
}
const sendSorry = async (c: Ctx, r: Reply, amount?: string): Promise<Failed> => {
  const w = SEND_WORDS[String(r.data?.error ?? "")] ?? REMIT_WORDS[String(r.data?.error ?? "")];
  return w ? no(w[0], w[1]) : sorry(c, r, amount ? { amount } : {});
};
/** What it costs in naira for this many dollars to reach a wallet abroad. Nothing is taken. */
async function remitSendQuote(c: Ctx, input: unknown) {
  const b = RemitSendQuoteInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = mayPay(c);
  if (stop) return stop;
  const r = await withWallet(c, () => call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/remit/sends/quote`, b.data));
  return r.status === 200 && r.data?.quote?.naira ? { ok: true as const, quote: r.data.quote } : sendSorry(c, r);
}
/** Sends abroad: approved once with the PIN. The naira buys the dollars, and they are sent on by themselves. */
async function remitSend(c: Ctx, input: unknown) {
  const b = RemitSendInput.extend({ pin: z.string().regex(/^\d{4}$/) }).safeParse(input);
  if (!b.success) return bad(b.error);
  const stop = await withPin(c, b.data.pin);
  if (stop) return stop;
  const { pin: _pin, key: k, ...rest } = b.data;
  const r = await withWallet(c, () => call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/remit/sends`, { ...rest, key: key(c, k).replace(/[^A-Za-z0-9-]/g, "-").slice(0, 64) }));
  if (r.status === 409 && r.data?.error === "price_moved") return { ...no("The price just moved", "Nothing was taken. Look at the new cost and approve again."), moved: true };
  if ([200, 201, 202].includes(r.status) && r.data?.send?.id) return { ok: true as const, id: String(r.data.send.id), state: String(r.data.send.state) };
  // No clear answer: the customer is told to look before trying again, never that nothing happened.
  if (SEND_WORDS[String(r.data?.error ?? "")]) return sendSorry(c, r, b.data.naira);
  if (r.status >= 500 || r.status === 408 || r.status === 429) return { ok: false as const, explained: { title: "We couldn't confirm that", body: "Check your sends before trying again, so it isn't done twice.", nothingMoved: false, actions: [] } };
  return sendSorry(c, r, b.data.naira);
}
/** A new link to share. The wallet the dollars arrive in is opened quietly first: the customer never has to know it is there. */
async function remitCreate(c: Ctx, input: unknown) {
  const b = RemitCreateInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const say = (r: Reply): Failed => { const w = REMIT_WORDS[String(r.data?.error ?? "")] ?? ["Your link wasn't made", "Nothing was changed. Please try again in a moment."]; return no(w[0], w[1]); };
  let r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/remit`, b.data);
  if (r.status === 409 && r.data?.error === "customer_has_no_crypto_account") {
    const opened = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/crypto/activate`);
    if (opened.status >= 400) return say(opened);
    r = await call(c.g.partner.id, c.baseUrl, "POST", `${me(c)}/remit`, b.data);
  }
  return (r.status === 201 || r.status === 200) && r.data?.request?.id ? { ok: true as const, id: String(r.data.request.id) } : say(r);
}

/** People this customer has sent money to before, newest first. */
async function beneficiariesList(c: Ctx) {
  const { data, error } = await c.sb
    .from("rails_beneficiaries")
    .select("id, bank_code, bank_name, account_number, account_name, last_sent_at")
    .eq("partner_id", c.g.partner.id)
    .eq("customer_id", c.g.customer.id)
    .order("last_sent_at", { ascending: false })
    .limit(20);
  if (error || !Array.isArray(data)) return { ok: false as const, items: [] };
  return { ok: true as const, items: data };
}
/** Removes one saved recipient belonging to this customer. */
async function beneficiariesRemove(c: Ctx, input: unknown) {
  const b = BeneficiaryRemoveInput.safeParse(input);
  if (!b.success) return bad(b.error);
  const { error } = await c.sb
    .from("rails_beneficiaries")
    .delete()
    .eq("id", b.data.id)
    .eq("partner_id", c.g.partner.id)
    .eq("customer_id", c.g.customer.id);
  return error ? no("We couldn't remove that recipient", "Nothing was changed. Please try again.") : { ok: true as const };
}

/** What each action needs the page to be allowed to show. Money always needs `payments` and the PIN on top. */
const ACTIONS: Record<string, { cap: string; run: (c: Ctx, input: unknown) => Promise<unknown> }> = {
  "bills.catalog": { cap: "payments", run: billCatalog }, "bills.plans": { cap: "payments", run: billPlans }, "bills.check": { cap: "payments", run: billCheck }, "bills.pay": { cap: "payments", run: billPay },
  "cards.home": { cap: "cards", run: cardsHome }, "cards.naira": { cap: "cards", run: nairaCard }, "cards.dollar_quote": { cap: "cards", run: dollarCardQuote }, "cards.dollar": { cap: "cards", run: dollarCard },
  "cards.topup": { cap: "cards", run: cardTopup }, "cards.freeze": { cap: "cards", run: cardFreeze }, "cards.secret": { cap: "cards", run: cardSecret }, "cards.pin": { cap: "cards", run: cardPin }, "cards.activity": { cap: "cards", run: cardActivity },
  "cards.controls": { cap: "cards", run: cardControls }, "cards.controls_set": { cap: "cards", run: cardControlsSet }, "cards.report": { cap: "cards", run: cardReport }, "cards.close": { cap: "cards", run: cardClose },
  "crypto.home": { cap: "crypto", run: cryptoHome }, "crypto.open": { cap: "crypto", run: cryptoOpen }, "crypto.address": { cap: "crypto", run: cryptoAddress }, "crypto.quote": { cap: "crypto", run: swapQuote }, "crypto.swap": { cap: "crypto", run: swap },
  "crypto.buy_quote": { cap: "crypto", run: buyQuote }, "crypto.buy": { cap: "crypto", run: buy },
  "crypto.sell_quote": { cap: "crypto", run: sellQuote }, "crypto.sell": { cap: "crypto", run: sell }, "crypto.sale": { cap: "crypto", run: saleNow }, "crypto.auto": { cap: "crypto", run: autoConvertNow }, "crypto.auto_set": { cap: "crypto", run: autoConvertSet }, "crypto.networks": { cap: "crypto", run: receiveNetworks }, "crypto.send_check": { cap: "crypto", run: sendCheck }, "crypto.send": { cap: "crypto", run: sendCrypto },
  "people.find": { cap: "payments", run: peopleFind }, "people.send": { cap: "payments", run: peopleSend },
  "activity.list": { cap: "account", run: activityList },
  "activity.year": { cap: "account", run: activityYear },
  "beneficiaries.list": { cap: "account", run: beneficiariesList },
  "beneficiaries.remove": { cap: "account", run: beneficiariesRemove },
  "thrift.home": { cap: "account", run: thriftHome }, "thrift.create": { cap: "account", run: thriftCreate }, "thrift.join": { cap: "account", run: thriftJoin }, "thrift.start": { cap: "account", run: thriftStart }, "thrift.leave": { cap: "account", run: thriftLeave }, "thrift.pay": { cap: "account", run: thriftPay },
  "savings.home": { cap: "account", run: savingsHome }, "savings.create": { cap: "account", run: savingsCreate }, "savings.add": { cap: "account", run: savingsAdd }, "savings.release": { cap: "account", run: savingsRelease }, "savings.break_quote": { cap: "account", run: savingsBreakQuote }, "savings.break": { cap: "account", run: savingsBreak }, "akawo.create": { cap: "account", run: akawoCreate }, "savings.auto": { cap: "payments", run: savingsAuto },
  "remit.home": { cap: "account", run: remitHome }, "remit.create": { cap: "account", run: remitCreate },
  "remit.send_quote": { cap: "payments", run: remitSendQuote }, "remit.send": { cap: "payments", run: remitSend },
  "rewards.home": { cap: "account", run: rewardsHome }, "rewards.move": { cap: "account", run: rewardsMove }, "rewards.promo": { cap: "account", run: rewardsPromo },
  "support.home": { cap: "account", run: supportHome }, "support.send": { cap: "account", run: supportSend },
  "dollars.home": { cap: "usd", run: dollarsHome }, "dollars.apply": { cap: "usd", run: dollarsApply }, "dollars.quote": { cap: "usd", run: dollarsQuote }, "dollars.convert": { cap: "usd", run: dollarsConvert },
};
export const BANK_ACTIONS = Object.keys(ACTIONS);

export async function bankAction(sb: any, token: string, action: string, input: unknown, baseUrl: string, returnUrl: string): Promise<unknown> {
  const a = ACTIONS[action];
  if (!a) return no("That isn't available", "Nothing was done.");
  const g = await gate(sb, token, a.cap);
  if (!g) return { ok: false, expired: true, explained: EXPIRED };
  return a.run({ sb, g, baseUrl, returnUrl }, input);
}

/** The same door for a session already found by a built app's view-only pass. The caller decides which actions a pass may name. */
export async function bankActionFor(sb: any, session: unknown, action: string, input: unknown, baseUrl: string, returnUrl: string): Promise<unknown> {
  const a = ACTIONS[action];
  if (!a) return no("That isn't available", "Nothing was done.");
  const g = await gateOf(sb, session, a.cap);
  if (!g) return { ok: false, expired: true, explained: EXPIRED };
  return a.run({ sb, g, baseUrl, returnUrl }, input);
}
