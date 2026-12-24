/**
 * The crypto wallet a business builds on, with I/O (rules in crypto-ramp.ts).
 *
 * Receiving: an address is asked for with its network and kept per customer, coin and network, so "USDC on
 * Arbitrum" never answers with the default network's address. A payment request gets an address of its own.
 * Every deposit is booked once on the ledger, from the provider's alert or from re-reading the provider's list.
 *
 * Selling for naira: the price is fixed, the sale is saved as pending, the coins move from the customer's wallet
 * to the platform's crypto account, then naira is paid from the platform's main bank account to the customer's
 * own bank account. When the main account is short of naira the sale simply waits as pending and the background
 * worker (`settleCryptoSales`, run from the watchdog tick) pays it; once the coins are taken a sale is never
 * failed or reversed by code. Every change of stage is a compare-and-swap on the saved stage, so the request and
 * the worker can never both take or pay the same sale, and an unclear answer is looked up, never sent again.
 */
import { z } from "zod";
import {
  AUTO_CONVERT_MIN_NGN, AutoConvertInput, CheckoutInput, OVERDUE_MINUTES, RECHECK_SECONDS, SELL_COINS, SellInput, SellQuoteInput, checkoutFacts, checkoutFor, definiteRefusal, findMove, isOverdue,
  autoAfterRefusal, autoAmount, autoConvertOn, autoKey, autoState, freshDeposit, lockedSellRate, moveState, payoutOf, publicAutoConvert, ownerSale, payoutRef, publicCheckout, publicSale, readAddress, readDeposit, receiveNetwork, saleFacts, saleStage, saleStep,
  sameAddress, sellAt, sellRate, takeRef, type Address, type Deposit, type SaleStage,
} from "./crypto-ramp";
import { computeFee, decimalsFor, fromUnits, partnerExchange, ruleFor, toUnits, type FeeSchedule, type Operation } from "./economics";
import { bankTransferStatus } from "./bank-transfer.server";
import { quidax, safeHaven } from "./providers.server";
import { sameHolder } from "./usd-accounts";
import { checkSwapAmount } from "./crypto-limits.server";

type Partner = { id: string; name: string; fee_schedule: FeeSchedule; platform_schedule?: FeeSchedule; exchange_fee_bps?: number | null; exchange_fee_usdt?: number | string | null; auto_convert?: boolean | null };
type Outcome = "confirmed" | "failed" | "uncertain";
export type RampDeps = {
  json: (data: unknown, status?: number) => Response;
  err: (status: number, code: string, message?: string) => Response;
  body: <T extends z.ZodTypeAny>(req: Request, schema: T) => Promise<z.infer<T> | Response>;
  db: () => Promise<any>;
  record: (p: any, row: { kind: Operation; provider: string; customer_id: string | null; currency: string; amount: string; fee: bigint; partner_fee?: bigint; idempotency_key?: string | undefined; provider_ref?: string | null; status: string; details: unknown }) => Promise<any>;
  replay: (p: any, key: string | undefined) => Promise<any>;
  customerOf: (p: any, id: string) => Promise<any | null>;
  level: (p: any, c: any) => Promise<Response | null>;
  resolveBank: (bankCode: string, account: string) => Promise<{ name: string | null; session: string } | null>;
  sendBank: (from: string, session: string, bankCode: string, to: string, amount: bigint, ref: string, narration: string) => Promise<Outcome>;
  /** A business by id, with the prices it is charged; null when it cannot be read. */
  partnerOf: (id: string) => Promise<Partner | null>;
};

const SAFE_HAVEN = "090286";
const ONE = 10n ** 8n;
const mainAccount = () => process.env["SAFEHAVEN_REVENUE_ACCOUNT"] || null;
const now = () => new Date().toISOString();
const plain = (v: unknown): string | null => { const s = String(v ?? "").trim(); return /^\d+(\.\d+)?$/.test(s) && Number(s) > 0 ? s : null; };
const old = (tx: any, seconds: number) => Date.now() - Date.parse(String(tx.updated_at ?? "")) >= seconds * 1000;
type Refusal = { status: number; code: string; message?: string; extra?: Record<string, unknown> };
const refuse = (status: number, code: string, message?: string, extra?: Record<string, unknown>): { refusal: Refusal } => ({ refusal: { status, code, ...(message ? { message } : {}), ...(extra ? { extra } : {}) } });
const answer = (d: RampDeps, r: Refusal) => (r.extra ? d.json({ error: r.code, ...(r.message ? { message: r.message } : {}), ...r.extra }, r.status) : d.err(r.status, r.code, r.message));

// ───────────────────────── reading the providers ─────────────────────────

/** What the market pays for a coin, in naira. */
async function bidPrice(coin: string): Promise<string | null> {
  const pair = `${coin}ngn`;
  const r = await quidax("GET", `/markets/tickers/${pair}`);
  if (!r.ok) return null;
  const t = r.data?.data?.[pair]?.ticker ?? r.data?.data?.ticker ?? r.data?.ticker ?? {};
  return plain(t.buy ?? t.last);
}
/** A business's fixed swap fee (set in USDT) in naira at the market's bid; null when no price is available. */
async function fixedFeeNaira(usdt: string, coin: string, coinBid: string): Promise<bigint | null> {
  const fee = toUnits(usdt);
  if (fee <= 0n) return 0n;
  const bid = coin === "usdt" ? coinBid : await bidPrice("usdt");
  return bid ? (fee * toUnits(bid)) / ONE : null;
}
async function coinBalance(userId: string, coin: string): Promise<bigint | null> {
  const r = await quidax("GET", `/users/${encodeURIComponent(userId)}/wallets/${coin}`);
  const b = r.data?.data?.balance;
  return r.ok && b != null && Number.isFinite(Number(b)) && Number(b) >= 0 ? toUnits(Number(b).toFixed(8)) : null;
}
/** One of the platform's own bank accounts, read from the bank: what it can spend now; null when it cannot be read. */
export async function ownAccount(accountNumber: string | null | undefined): Promise<{ number: string; name: string | null; balance: bigint } | null> {
  if (!accountNumber) return null;
  const r = await safeHaven("GET", "/accounts?page=0&limit=100&isSubAccount=false");
  const hit = r.ok && Array.isArray(r.data?.data) ? r.data.data.find((a: any) => String(a?.accountNumber) === accountNumber) : null;
  if (!hit || !Number.isFinite(Number(hit.accountBalance))) return null;
  const free = Number(hit.accountBalance) - (Number(hit.lienBalance) || 0);
  return { number: accountNumber, name: typeof hit.accountName === "string" ? hit.accountName : null, balance: toUnits((free > 0 ? free : 0).toFixed(2)) };
}

// ───────────────────────── receiving: addresses ─────────────────────────

type Got = { address: Address | null; network: string } | { refusal: Refusal };
/** Asks the provider for a new address on one network; the answer must name that network, or it is not used. */
async function newAddress(userId: string, coin: string, network: string): Promise<Address | null | "wrong_network" | "unavailable"> {
  const r = await quidax("POST", `/users/${encodeURIComponent(userId)}/wallets/${coin}/addresses${network ? `?network=${encodeURIComponent(network)}` : ""}`);
  if (!r.ok) return "unavailable";
  const a = readAddress(r.data?.data);
  if (!a) return null; // still being made
  return network && a.network !== network ? "wrong_network" : a;
}
/**
 * The address a customer receives a coin on, on one network. Kept once made, so the same question always gets the
 * same answer. `address: null` means the provider is still making it.
 */
export async function depositAddress(sb: any, c: { id: string; partner_id: string; quidax_user_id: string }, coin: string, asked: string | null): Promise<Got> {
  const w = await quidax("GET", `/users/${encodeURIComponent(c.quidax_user_id)}/wallets/${coin}`);
  if (!w.ok || !w.data?.data) return refuse(w.status === 404 ? 422 : 503, w.status === 404 ? "unsupported_coin" : "crypto_unavailable");
  const net = receiveNetwork(w.data.data, asked);
  if ("refused" in net) return refuse(422, net.refused === "deposits_off" ? "network_deposits_off" : "unsupported_network", net.refused === "deposits_off" ? "Deposits on that network are switched off for this coin right now." : "That coin cannot be received on that network.");
  const network = net.network;
  const { data: kept } = await sb.from("rails_crypto_addresses").select("address, address_id, destination_tag").eq("customer_id", c.id).eq("coin", coin).eq("network", network).maybeSingle();
  if (kept?.address) return { network, address: { id: kept.address_id ?? null, address: kept.address, network, tag: kept.destination_tag ?? null } };
  let made: Address | null = null;
  // The wallet's own network keeps the address it already has; any other network is asked for by name.
  const isDefault = !asked || network === String(w.data.data.default_network ?? "").toLowerCase();
  if (isDefault) {
    const cur = await quidax("GET", `/users/${encodeURIComponent(c.quidax_user_id)}/wallets/${coin}/address`);
    made = cur.ok ? readAddress(cur.data?.data) : null;
    if (made && network && made.network && made.network !== network) made = null;
  }
  if (!made) {
    const fresh = await newAddress(c.quidax_user_id, coin, isDefault && !asked ? "" : network);
    if (fresh === "unavailable") return refuse(503, "crypto_unavailable");
    if (fresh === "wrong_network") return refuse(502, "address_network_mismatch", "The address made was not on the network asked for, so it was not used.");
    made = fresh;
  }
  if (!made) return { network, address: null };
  await sb.from("rails_crypto_addresses").upsert({ partner_id: c.partner_id, customer_id: c.id, coin, network, address: made.address, address_id: made.id, destination_tag: made.tag }, { onConflict: "customer_id,coin,network", ignoreDuplicates: true });
  return { network, address: { ...made, network } };
}

// ───────────────────────── selling for naira ─────────────────────────

/** Moves a sale from one stage to the next; null when it was no longer in `from` (someone else moved it). */
async function move(sb: any, tx: any, from: SaleStage, to: SaleStage, extra: Record<string, unknown> = {}, status?: "successful" | "failed", claim?: string) {
  const patch: Record<string, unknown> = { details: { ...(tx.details ?? {}), ...extra, stage: to }, updated_at: now() };
  if (status) patch["status"] = status;
  if (status === "failed") { patch["fee"] = 0; patch["partner_share"] = 0; patch["platform_share"] = 0; }
  let q = sb.from("rails_transactions").update(patch).eq("id", tx.id).eq("status", "pending").eq("details->>stage", from);
  // `claim` is the mark of the one attempt that may go on: a stage another attempt has since re-entered does not match it.
  if (claim) q = q.eq("details->>claim", claim);
  const { data } = await q.select("*").maybeSingle();
  // The naira arrived: the customer gets their receipt, once.
  if (data && status === "successful") await (await import("./customer-alert.server")).emailCustomerAlert(sb, data).catch(() => undefined);
  return data ?? null;
}
const note = async (sb: any, tx: any, extra: Record<string, unknown>) => (await move(sb, tx, saleStage(tx), saleStage(tx), extra)) ?? tx;

/** Books what the provider says about the move of coins it knows. A move it says failed took nothing, so the sale ends there. */
async function settleTake(sb: any, tx: any, w: any) {
  const state = moveState(w), id = w?.id == null ? tx.details?.take_id ?? null : String(w.id);
  if (state === "done") return (await move(sb, tx, "taking", "taken", { waiting_on: null, take_id: id, taken_at: now(), fee_collection: "collected" })) ?? tx;
  if (state === "failed") return (await move(sb, tx, "taking", "taking", { take: "failed", take_id: id, waiting_on: null }, "failed")) ?? tx;
  return note(sb, tx, { take_id: id, waiting_on: "confirmation" });
}
/** Moves the customer's coins to the platform's crypto account. */
async function take(sb: any, tx: any, customer: any): Promise<any> {
  const coin = String(tx.details?.coin ?? ""), amount = plain(tx.details?.coins), master = process.env["QUIDAX_MASTER_USER_ID"];
  if (!customer?.quidax_user_id || !amount || !master || !(SELL_COINS as readonly string[]).includes(coin)) return note(sb, tx, { waiting_on: "owner" });
  const claim = crypto.randomUUID();
  const mine = await move(sb, tx, "opened", "taking", { take_attempted: false, take_started_at: now(), claim });
  if (!mine) return tx;
  const sending = await move(sb, mine, "taking", "taking", { take_attempted: true }, undefined, claim);
  if (!sending) return mine;
  const r = await quidax("POST", `/users/${encodeURIComponent(customer.quidax_user_id)}/withdraws`, { currency: coin, amount, fund_uid: master, reference: takeRef(tx.id), transaction_note: "Crypto sale" });
  if (r.ok) return settleTake(sb, sending, r.data?.data);
  // A plain refusal means nothing was taken, so the sale ends with the coins still in the wallet. Anything else is looked up later.
  if (definiteRefusal(r.status)) return (await move(sb, sending, "taking", "taking", { take: "refused", waiting_on: null }, "failed")) ?? sending;
  return note(sb, sending, { waiting_on: "confirmation" });
}
async function checkTake(sb: any, tx: any, customer: any) {
  if (tx.details?.take_attempted !== true) return old(tx, RECHECK_SECONDS) ? (await move(sb, tx, "taking", "opened", { waiting_on: null })) ?? tx : tx;
  if (!old(tx, 45) || !customer?.quidax_user_id) return tx;
  const user = encodeURIComponent(customer.quidax_user_id), id = tx.details?.take_id;
  if (typeof id === "string" && id) {
    const r = await quidax("GET", `/users/${user}/withdraws/${encodeURIComponent(id)}`);
    return r.ok && r.data?.data ? settleTake(sb, tx, r.data.data) : note(sb, tx, { waiting_on: "confirmation" });
  }
  const r = await quidax("GET", `/users/${user}/withdraws?currency=${encodeURIComponent(String(tx.details?.coin ?? ""))}`);
  const seen = findMove(r.ok ? r.data?.data : null, takeRef(tx.id));
  // Not finding it is not proof the coins were never taken: only the owner may decide.
  return seen === "unknown" ? note(sb, tx, { waiting_on: old({ updated_at: tx.details?.take_started_at }, OVERDUE_MINUTES * 60) ? "owner" : "confirmation" }) : settleTake(sb, tx, seen);
}

/** Pays the naira of a sale whose coins the platform holds, or leaves it waiting when the main account is short. */
async function pay(sb: any, tx: any, d: Pick<RampDeps, "resolveBank" | "sendBank">, known?: { balance: bigint | null }): Promise<any> {
  const dest = tx.details?.destination ?? {}, main = mainAccount(), naira = toUnits(String(tx.amount ?? "0"));
  if (!main || naira <= 0n || !/^\d{10}$/.test(String(dest.account_number ?? "")) || !/^\d{3,6}$/.test(String(dest.bank_code ?? ""))) return note(sb, tx, { waiting_on: "owner" });
  const claim = crypto.randomUUID();
  const mine = await move(sb, tx, "taken", "paying", { pay_attempted: false, pay_started_at: now(), claim });
  if (!mine) return tx;
  const back = async (why: string, extra: Record<string, unknown> = {}) => (await move(sb, mine, "paying", "taken", { waiting_on: why, ...extra })) ?? mine;
  const have = known ? known.balance : (await ownAccount(main))?.balance ?? null;
  if (have === null) return back("bank");
  if (have < naira) return back("naira");
  const found = await d.resolveBank(String(dest.bank_code), String(dest.account_number));
  if (!found) return back("bank");
  // The account must still be in the name it was in when the customer chose it.
  if (dest.holder && found.name !== dest.holder) return back("owner", { destination_changed: true });
  const sending = await move(sb, mine, "paying", "paying", { pay_attempted: true }, undefined, claim);
  if (!sending) return mine;
  const ref = payoutRef(tx.id, sending.details?.attempt);
  const out = await d.sendBank(main, found.session, String(dest.bank_code), String(dest.account_number), naira, ref, `Crypto sale ${ref}`);
  if (known && out !== "failed") known.balance = have - naira;
  if (out === "confirmed") return (await move(sb, sending, "paying", "paid", { waiting_on: null, paid_at: now(), payout_ref: ref }, "successful")) ?? sending;
  // A plain refusal sent nothing: the sale waits again and the next try carries a new reference.
  if (out === "failed") return (await move(sb, sending, "paying", "taken", { pay_attempted: false, attempt: (Math.floor(Number(sending.details?.attempt)) || 0) + 1, waiting_on: "bank" })) ?? sending;
  return note(sb, sending, { waiting_on: "confirmation", payout_ref: ref });
}
async function checkPay(sb: any, tx: any) {
  if (tx.details?.pay_attempted !== true) return old(tx, RECHECK_SECONDS) ? (await move(sb, tx, "paying", "taken", { waiting_on: "bank" })) ?? tx : tx;
  if (!old(tx, 45)) return tx;
  const ref = payoutRef(tx.id, tx.details?.attempt);
  const r = await safeHaven("POST", "/transfers/status", { paymentReference: ref });
  const seen = r.ok && Number(r.data?.statusCode ?? 200) === 200 && r.data?.data ? bankTransferStatus(r.data.data) : null;
  if (seen === "successful") return (await move(sb, tx, "paying", "paid", { waiting_on: null, paid_at: now(), payout_ref: ref }, "successful")) ?? tx;
  if (seen === "failed") return (await move(sb, tx, "paying", "taken", { pay_attempted: false, attempt: (Math.floor(Number(tx.details?.attempt)) || 0) + 1, waiting_on: "bank" })) ?? tx;
  // No clear answer is not proof the money never left: only the owner may send again.
  return note(sb, tx, { waiting_on: old({ updated_at: tx.details?.pay_started_at }, OVERDUE_MINUTES * 60) ? "owner" : "confirmation" });
}

type SaleAsk = { coin: string; amount: string; min_rate?: string | undefined; destination?: { bank_code: string; account_number: string } | undefined; idempotency_key: string; checkout_id?: string; /** The deposit this sale was opened for by auto-convert, and the least naira it must be worth. */ deposit_id?: string; min_naira?: string };
type Priced = { bid: string; rate: bigint; live: bigint; price: NonNullable<ReturnType<typeof sellAt>>; own: number; usdt: string };
async function priceSale(p: Partner, coin: string, amount: string, shown: string | undefined): Promise<Priced | { refusal: Refusal }> {
  // Validate and price the exact coins the saved sale will hand over, not a higher-precision request.
  amount = fromUnits(toUnits(amount), decimalsFor(coin));
  const limits = await checkSwapAmount(coin, "ngn", amount);
  if (limits) return refuse(limits.status, limits.code, limits.message, { ...(limits.minimum ? { minimum: limits.minimum, currency: limits.currency } : {}) });
  const spread = ruleFor("conversion", p.fee_schedule).spread_bps ?? 0, mine = partnerExchange(p.exchange_fee_bps, p.exchange_fee_usdt, p.platform_schedule);
  const bid = await bidPrice(coin);
  if (!bid) return refuse(503, "fee_rate_unavailable");
  const live = sellRate(bid, spread, mine.bps), rate = lockedSellRate(live, shown);
  if (rate === null) return refuse(409, "price_moved", "The price has moved since it was shown.", { rate: fromUnits(live, 2) });
  const fixed = await fixedFeeNaira(mine.usdt, coin, bid);
  if (fixed === null) return refuse(503, "fee_rate_unavailable");
  const price = sellAt(amount, rate, bid, spread, mine.bps, fixed);
  return price ? { bid, rate, live, price, own: mine.bps, usdt: mine.usdt } : refuse(400, "amount_below_fee");
}

/** Opens a sale and takes it as far as it will go now. The answer is the sale, or why nothing was started. */
export async function openSale(p: Partner, c: any, ask: SaleAsk, d: RampDeps): Promise<{ tx: any; replayed?: boolean } | { refusal: Refusal }> {
  const prev = await d.replay(p, ask.idempotency_key);
  if (prev) return prev.kind === "crypto_sell" ? { tx: prev, replayed: true } : refuse(409, "idempotency_conflict");
  if (!c?.quidax_user_id) return refuse(409, "customer_has_no_crypto_account");
  if (!mainAccount() || !process.env["QUIDAX_MASTER_USER_ID"]) return refuse(503, "crypto_sell_not_configured");
  const no = await d.level(p, c);
  if (no) { const body = await no.json().catch(() => ({})); return refuse(no.status, String(body?.error ?? "not_allowed"), typeof body?.message === "string" ? body.message : undefined); }

  // Naira is paid only to an account in the customer's own name: theirs with us, or one they name at another bank.
  let destination: Record<string, unknown>;
  if (ask.destination) {
    const found = await d.resolveBank(ask.destination.bank_code, ask.destination.account_number);
    if (!found) return refuse(422, "destination_not_found", "That bank account could not be found.");
    if (!sameHolder(c, found.name)) return refuse(422, "destination_name_mismatch", "Naira from a sale is paid only to an account in the customer's own name.");
    destination = { bank_code: ask.destination.bank_code, account_number: ask.destination.account_number, holder: found.name, bank_name: null };
  } else if (c.safehaven_account_number) destination = { bank_code: SAFE_HAVEN, account_number: c.safehaven_account_number, bank_name: "Safe Haven MFB", own: true };
  else return refuse(409, "no_payout_account", "This customer has no bank account to be paid into. Send `destination` with an account in their own name.");

  const priced = await priceSale(p, ask.coin, ask.amount, ask.min_rate);
  if ("refusal" in priced) return priced;
  if (ask.min_naira && priced.price.naira < toUnits(ask.min_naira)) return refuse(422, "below_auto_minimum");
  const have = await coinBalance(c.quidax_user_id, ask.coin);
  if (have === null) return refuse(503, "crypto_unavailable");
  if (have < toUnits(ask.amount)) return refuse(402, "insufficient_funds", "The wallet does not hold that much.");

  const sb = await d.db(), dec = decimalsFor(ask.coin), coins = fromUnits(toUnits(ask.amount), dec), rate = fromUnits(priced.rate, 2);
  let tx: any;
  try {
    tx = await d.record(p, {
      kind: "crypto_sell", provider: "quidax", customer_id: c.id, currency: "ngn", amount: fromUnits(priced.price.naira, 2), fee: priced.price.spread, partner_fee: priced.price.partnerFee, idempotency_key: ask.idempotency_key, status: "pending",
      details: { stage: "opened", coin: ask.coin, coins, rate, market_rate: priced.bid, gross_ngn: fromUnits(priced.price.gross, 2), destination, exchange_fee: { bps: priced.own, usdt: priced.usdt, amount: fromUnits(priced.price.partnerFee, 2) }, ...(ask.checkout_id ? { checkout_id: ask.checkout_id } : {}), ...(ask.deposit_id ? { deposit_id: ask.deposit_id } : {}), public: saleFacts(ask.coin, coins, rate, ask.checkout_id, ask.deposit_id) },
    });
  } catch (e) {
    const again = await d.replay(p, ask.idempotency_key);
    if (again) return { tx: again, replayed: true };
    throw e;
  }
  const taken = await take(sb, tx, c);
  return { tx: saleStage(taken) === "taken" && taken.status === "pending" ? await pay(sb, taken, d) : taken };
}

/** The partner routes: a price, a sale, one sale, and a customer's sales. */
export async function handleCryptoSales(req: Request, m: string, seg: string[], p: Partner, d: RampDeps): Promise<Response> {
  const c = await d.customerOf(p, seg[1]!);
  if (!c) return d.err(404, "not_found");
  const sb = await d.db();
  if (m === "GET" && seg[3] === "sales" && seg.length === 4) {
    const { data } = await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("customer_id", c.id).eq("kind", "crypto_sell").order("created_at", { ascending: false }).limit(20);
    return d.json({ data: (data ?? []).map(publicSale) });
  }
  if (m === "GET" && seg[3] === "sales" && seg.length === 5) {
    const { data } = /^[0-9a-f-]{36}$/i.test(seg[4]!) ? await sb.from("rails_transactions").select("*").eq("partner_id", p.id).eq("customer_id", c.id).eq("kind", "crypto_sell").eq("id", seg[4]!).maybeSingle() : { data: null };
    return data ? d.json({ sale: publicSale(data) }) : d.err(404, "not_found");
  }
  if (m !== "POST" || seg[3] !== "sell" || (seg.length !== 4 && !(seg.length === 5 && seg[4] === "quote"))) return d.err(404, "not_found");
  if (!c.quidax_user_id) return d.err(409, "customer_has_no_crypto_account");

  if (seg.length === 5) {
    const b = await d.body(req, SellQuoteInput);
    if (b instanceof Response) return b;
    const priced = await priceSale(p, b.coin, b.amount, undefined);
    if ("refusal" in priced) return answer(d, priced.refusal);
    return d.json({ coin: b.coin, give: fromUnits(toUnits(b.amount), decimalsFor(b.coin)), rate: fromUnits(priced.rate, 2), get: fromUnits(priced.price.naira, 2), exchange_fee: { pct: priced.own / 100, usdt: priced.usdt, amount: fromUnits(priced.price.partnerFee, 2), currency: "ngn" } });
  }
  const b = await d.body(req, SellInput);
  if (b instanceof Response) return b;
  const r = await openSale(p, c, b, d);
  if ("refusal" in r) return answer(d, r.refusal);
  // A sale whose coins could not be moved never started: the coins are still in the wallet.
  if (r.tx.status === "failed") return d.json({ error: "coins_not_taken", message: "The crypto could not be moved, so nothing was sold and nothing was taken.", sale: publicSale(r.tx) }, 422);
  return d.json({ sale: publicSale(r.tx), ...(r.replayed ? { replayed: true } : {}) }, r.replayed ? 200 : r.tx.status === "successful" ? 201 : 202);
}

export type SaleSweep = { checked: number; completed: number; waiting: number; short_naira: string; alerted: boolean };
/** One pass over the waiting sales, least recently looked-at first. Safe to run as often as wanted and alongside live requests. */
export async function settleCryptoSales(sb: any, d: Pick<RampDeps, "resolveBank" | "sendBank">, origin?: string): Promise<SaleSweep> {
  const { data } = await sb.from("rails_transactions").select("*").eq("kind", "crypto_sell").eq("status", "pending").order("updated_at", { ascending: true }).limit(50);
  const rows: any[] = data ?? [], ends: any[] = [];
  const known: { balance: bigint | null } = { balance: null };
  let read = false, completed = 0;
  for (const tx of rows) {
    let end = tx;
    try {
      const step = saleStep(saleStage(tx));
      const customer = step === "take" || step === "check_take" ? (await sb.from("rails_customers").select("id, quidax_user_id").eq("id", tx.customer_id).maybeSingle()).data : null;
      // A sale younger than a few seconds may still be inside the request that placed it.
      if (step === "take" && old(tx, 20)) end = await take(sb, tx, customer);
      else if (step === "check_take") end = await checkTake(sb, tx, customer);
      else if (step === "check_pay") end = await checkPay(sb, tx);
      if (saleStage(end) === "taken" && end.status === "pending" && old(end, end === tx ? 20 : 0)) {
        // The main account is read once a pass; each payment made comes off what is known to be there.
        if (!read) { known.balance = (await ownAccount(mainAccount()))?.balance ?? null; read = true; }
        end = await pay(sb, end, d, known);
      }
      if (end.status === "successful") completed++;
    } catch { /* this sale is tried again on the next pass */ }
    ends.push(end);
  }
  const short = ends.filter((tx) => tx.status === "pending" && saleStage(tx) === "taken" && tx.details?.waiting_on === "naira");
  const need = short.reduce((a, tx) => a + toUnits(String(tx.amount ?? "0")), 0n);
  const alerted = await alertOwner(sb, origin, short).catch(() => false);
  return { checked: rows.length, completed, waiting: rows.length - completed, short_naira: fromUnits(need, 2), alerted };
}

const ALERT_KEY = "rails_crypto_sales_alert";
/** One email to the owner when sales wait for naira; armed again once none do. */
async function alertOwner(sb: any, origin: string | undefined, short: any[]): Promise<boolean> {
  const { data } = await sb.from("system_settings").select("value").eq("key", ALERT_KEY).maybeSingle();
  const at = typeof data?.value?.alerted_at === "string" ? Date.parse(data.value.alerted_at) : NaN;
  const save = (value: Record<string, unknown>) => sb.from("system_settings").upsert({ key: ALERT_KEY, value, description: "Rails: when the owner was last told about crypto sales waiting for naira", updated_at: now() }, { onConflict: "key" });
  if (short.length === 0) { if (Number.isFinite(at)) await save({ alerted_at: null }); return false; }
  if (Number.isFinite(at) && Date.now() - at < 6 * 3_600_000) return false;
  const secret = process.env["BUILDER_SHARED_SECRET"];
  if (!origin || !secret) return false;
  const coins = new Map<string, bigint>();
  for (const tx of short) { const c = String(tx.details?.coin ?? ""), a = plain(tx.details?.coins); if (a) coins.set(c, (coins.get(c) ?? 0n) + toUnits(a)); }
  const naira = short.reduce((a, tx) => a + toUnits(String(tx.amount ?? "0")), 0n);
  const { PARTNER_ALERT_RECIPIENT } = await import("@/server/balance-alert.server");
  const stamp = now();
  const res = await fetch(new URL("/lovable/email/transactional/send", origin).toString(), {
    method: "POST", headers: { "Content-Type": "application/json", "x-petal-internal-secret": secret },
    body: JSON.stringify({ templateName: "crypto-sales-waiting", recipientEmail: PARTNER_ALERT_RECIPIENT, idempotencyKey: `crypto-sales-${stamp.slice(0, 13)}`, templateData: { count: String(short.length), naira: `₦${Number(fromUnits(naira, 2)).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`, coins: [...coins].map(([c, u]) => `${fromUnits(u, decimalsFor(c))} ${c.toUpperCase()}`).join(", ") } }),
  }).catch(() => null);
  if (!res?.ok) return false;
  await save({ alerted_at: stamp });
  return true;
}

const Resolve = z.object({ action: z.enum(["taken", "not_taken", "paid", "retry"]), note: z.string().max(300).optional() });
/** Owner-only: what is waiting and on what, what the platform holds, and settling a sale the code could not prove either way. */
export async function adminCryptoSales(req: Request, m: string, seg: string[], d: Pick<RampDeps, "json" | "err" | "body" | "db" | "resolveBank" | "sendBank">): Promise<Response> {
  const sb = await d.db();
  if (m === "GET" && seg.length === 2) {
    const { data } = await sb.from("rails_transactions").select("*").eq("kind", "crypto_sell").eq("status", "pending").order("created_at", { ascending: true }).limit(200);
    const t = Date.now(), rows: any[] = data ?? [], sales = rows.map((x) => ownerSale(x, t));
    const owed = rows.filter((x) => ["taken", "paying"].includes(saleStage(x))), held: Record<string, string> = {};
    for (const coin of SELL_COINS) held[coin] = fromUnits(owed.filter((x) => x.details?.coin === coin).reduce((a, x) => a + toUnits(plain(x.details?.coins) ?? "0"), 0n), decimalsFor(coin));
    const main = await ownAccount(mainAccount());
    const naira = owed.filter((x) => saleStage(x) === "taken").reduce((a, x) => a + toUnits(String(x.amount ?? "0")), 0n);
    return d.json({ waiting: sales.length, overdue: sales.filter((s) => s.overdue).length, naira_owed: fromUnits(naira, 2), main_balance: main ? fromUnits(main.balance, 2) : null, naira_short: main ? fromUnits(naira > main.balance ? naira - main.balance : 0n, 2) : null, coins_to_convert: held, data: sales });
  }
  if (m === "POST" && seg.length === 3 && seg[2] === "settle") return d.json(await settleCryptoSales(sb, d, new URL(req.url).origin));
  if (m === "POST" && seg.length === 4 && seg[3] === "resolve") {
    const b = await d.body(req, Resolve);
    if (b instanceof Response) return b;
    const { data: tx } = await sb.from("rails_transactions").select("*").eq("id", seg[2]!).eq("kind", "crypto_sell").maybeSingle();
    if (!tx) return d.err(404, "not_found");
    const stage = saleStage(tx), by = { resolved_by: "owner", ...(b.note ? { note: b.note } : {}) };
    const untaken = stage === "opened" || stage === "taking";
    const next = b.action === "taken" && untaken ? await move(sb, tx, stage, "taken", { ...by, waiting_on: null, taken_at: now(), fee_collection: "collected" })
      : b.action === "not_taken" && untaken ? await move(sb, tx, stage, stage, { ...by, take: "failed" }, "failed")
      : b.action === "paid" && stage === "paying" ? await move(sb, tx, stage, "paid", { ...by, waiting_on: null, paid_at: now() }, "successful")
      : b.action === "retry" && stage === "paying" ? await move(sb, tx, stage, "taken", { ...by, pay_attempted: false, attempt: (Math.floor(Number(tx.details?.attempt)) || 0) + 1, waiting_on: "bank" })
      : null;
    return next ? d.json({ sale: ownerSale(next, Date.now()) }) : d.err(409, "not_allowed_now", `This sale is ${tx.status === "pending" ? `at "${stage}"` : tx.status}; that action does not apply.`);
  }
  return d.err(404, "not_found");
}

// ───────────────────────── deposits and payment requests ─────────────────────────

/** Turns the coins of a paid request into naira for its customer, once. A refusal is noted and tried again later. */
async function settleCheckout(sb: any, k: any, p: Partner, d: RampDeps): Promise<any> {
  if (k.settle !== "ngn" || k.sale_id || toUnits(String(k.received ?? "0")) <= 0n) return k;
  const c = await d.customerOf(p, k.customer_id);
  const r = c ? await openSale(p, c, { coin: k.coin, amount: fromUnits(toUnits(String(k.received)), decimalsFor(k.coin)), idempotency_key: `checkout-${k.id}`, checkout_id: k.id }, d).catch(() => refuse(503, "unavailable")) : refuse(404, "customer_not_found");
  const patch = "tx" in r ? { sale_id: r.tx.id, settle_note: null } : { settle_note: r.refusal.code };
  const { data } = await sb.from("rails_crypto_checkouts").update({ ...patch, checked_at: now(), updated_at: now() }).eq("id", k.id).is("sale_id", null).select("*").maybeSingle();
  return data ?? k;
}

/**
 * Books one deposit on the ledger, once (the provider's own id is the key), and counts it toward the payment
 * request whose address it arrived on. Safe to call for the same deposit from an alert and from a re-read.
 */
export async function bookDeposit(sb: any, raw: unknown, source: "webhook" | "reread", d: RampDeps): Promise<{ tx: any; checkout: any | null } | null> {
  const dep = readDeposit(raw);
  if (!dep) return null;
  // Pooled customers are skipped: their account is the platform's own.
  const { data: c } = await sb.from("rails_customers").select("id, partner_id").eq("quidax_user_id", dep.userId).eq("pooled", false).maybeSingle();
  if (!c) return null;
  const p = await d.partnerOf(c.partner_id);
  if (!p) return null;
  const { data: list } = dep.address ? await sb.from("rails_crypto_checkouts").select("*").eq("customer_id", c.id).eq("coin", dep.coin).not("address", "is", null).order("created_at", { ascending: false }).limit(200) : { data: [] };
  const k = checkoutFor(dep, list ?? []);
  const find = async () => (await sb.from("rails_transactions").select("*").eq("provider", "quidax").eq("kind", "crypto_deposit").eq("provider_ref", dep.id).maybeSingle()).data;
  const facts = (status: Deposit["status"]) => ({ coin: dep.coin, network: k?.network ?? dep.network, txid: dep.txid, ...(k ? { checkout: checkoutFacts(k, toUnits(String(k.received ?? "0")) + (status === "successful" ? toUnits(dep.amount) : 0n)) } : {}) });
  let tx = await find();
  if (!tx) {
    try {
      tx = await d.record(p, { kind: "crypto_deposit", provider: "quidax", customer_id: c.id, currency: dep.coin, amount: dep.amount, fee: computeFee(dep.amount, ruleFor("crypto_deposit", p.fee_schedule)), provider_ref: dep.id, status: dep.status, details: { source, network: k?.network ?? dep.network, txid: dep.txid, address: dep.address, ...(k ? { checkout_id: k.id } : {}), public: facts(dep.status) } });
    } catch { tx = await find(); }
    if (!tx) return null;
  } else if (tx.status === "pending" && dep.status !== "pending") {
    // A deposit first seen unconfirmed has now settled: the row moves once, and only from pending.
    const { data: moved } = await sb.from("rails_transactions").update({ status: dep.status, details: { ...(tx.details ?? {}), public: facts(dep.status) }, updated_at: now() }).eq("id", tx.id).eq("status", "pending").select("*").maybeSingle();
    if (moved) { tx = moved; if (moved.status === "successful") await (await import("./customer-alert.server")).emailCustomerAlert(sb, moved).catch(() => undefined); }
  }
  // Crypto that arrived on the customer's own address (not for a payment request) is sold for naira when they or their business asked for that.
  if (!k && tx.status === "successful") tx = await autoConvert(sb, tx, p, d).catch(() => tx);
  if (!k || tx.status !== "successful") return { tx, checkout: k };
  const { data: applied } = await sb.rpc("rails_crypto_checkout_apply", { p_checkout: k.id });
  const row = Array.isArray(applied) ? applied[0] : applied;
  return { tx, checkout: row?.id ? await settleCheckout(sb, row, p, d) : k };
}

/** Re-reads the provider's deposits for one request's customer and coin, and books the ones that arrived on its address. */
async function syncCheckout(sb: any, k: any, d: RampDeps): Promise<void> {
  const { data: c } = await sb.from("rails_customers").select("quidax_user_id").eq("id", k.customer_id).maybeSingle();
  if (!c?.quidax_user_id || !k.address) return;
  const r = await quidax("GET", `/users/${encodeURIComponent(c.quidax_user_id)}/deposits?currency=${encodeURIComponent(k.coin)}`);
  if (!r.ok || !Array.isArray(r.data?.data)) return;
  const since = Date.parse(k.created_at) - 60_000;
  for (const raw of r.data.data) {
    const dep = readDeposit(raw);
    if (!dep?.address || dep.coin !== k.coin || !(dep.at && Date.parse(dep.at) >= since)) continue;
    if (sameAddress(dep.address, String(k.address))) await bookDeposit(sb, raw, "reread", d);
  }
}

const fresh = async (sb: any, p: Partner, id: string) => (await sb.from("rails_crypto_checkouts").select("*").eq("partner_id", p.id).eq("id", id).maybeSingle()).data;
/** The partner routes for payment requests: open one, read one (which re-reads the provider), and list them. */
export async function handleCryptoCheckouts(req: Request, m: string, seg: string[], p: Partner, d: RampDeps): Promise<Response> {
  const sb = await d.db();
  if (m === "POST" && seg.length === 2) {
    const b = await d.body(req, CheckoutInput);
    if (b instanceof Response) return b;
    const { data: prev } = await sb.from("rails_crypto_checkouts").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
    if (prev) return d.json({ checkout: publicCheckout(prev), replayed: true });
    const c = await d.customerOf(p, b.customer_id);
    if (!c) return d.err(404, "customer_not_found");
    if (!c.quidax_user_id) return d.err(409, "customer_has_no_crypto_account");
    { const no = await d.level(p, c); if (no) return no; }
    const w = await quidax("GET", `/users/${encodeURIComponent(c.quidax_user_id)}/wallets/${b.coin}`);
    if (!w.ok || !w.data?.data) return d.err(503, "crypto_unavailable");
    const net = receiveNetwork(w.data.data, b.network);
    if ("refused" in net) return d.err(422, net.refused === "deposits_off" ? "network_deposits_off" : "unsupported_network", net.refused === "deposits_off" ? "Deposits on that network are switched off for this coin right now." : "That coin cannot be received on that network.");
    // Each request gets an address of its own, so a deposit can only belong to one of them.
    const made = await newAddress(c.quidax_user_id, b.coin, net.network);
    if (made === "unavailable" || made === null) return d.err(503, "address_unavailable", "The address could not be made right now. Ask again with the same idempotency_key.");
    if (made === "wrong_network") return d.err(502, "address_network_mismatch", "The address made was not on the network asked for, so it was not used.");
    const dec = decimalsFor(b.coin);
    const { data: row, error } = await sb.from("rails_crypto_checkouts").insert({
      partner_id: p.id, customer_id: c.id, coin: b.coin, network: net.network, address: made.address, address_id: made.id, destination_tag: made.tag,
      amount: b.amount ? fromUnits(toUnits(b.amount), dec) : null, reference: b.reference ?? null, metadata: b.metadata ?? {}, settle: b.settle,
      expires_at: new Date(Date.now() + b.expires_in_minutes * 60_000).toISOString(), idempotency_key: b.idempotency_key,
    }).select("*").single();
    if (error || !row) {
      const { data: again } = await sb.from("rails_crypto_checkouts").select("*").eq("partner_id", p.id).eq("idempotency_key", b.idempotency_key).maybeSingle();
      // The same address is already waiting for another payment: two requests must never share one.
      return again ? d.json({ checkout: publicCheckout(again), replayed: true }) : d.err(503, "address_unavailable", "The address could not be made right now. Ask again with a new idempotency_key.");
    }
    return d.json({ checkout: publicCheckout(row) }, 201);
  }
  if (m === "GET" && seg.length === 3) {
    if (!/^[0-9a-f-]{36}$/i.test(seg[2]!)) return d.err(404, "not_found");
    let k = await fresh(sb, p, seg[2]!);
    if (!k) return d.err(404, "not_found");
    // Still waiting, or ended within a day: the provider is asked again, so a missed alert never hides a payment.
    if ((k.status === "pending" || k.status === "expired") && Date.parse(k.expires_at) > Date.now() - 86_400_000) {
      await syncCheckout(sb, k, d).catch(() => undefined);
      k = (await fresh(sb, p, k.id)) ?? k;
    }
    if (k.settle === "ngn" && !k.sale_id && k.status !== "pending" && k.status !== "expired") k = await settleCheckout(sb, k, p, d);
    const { data: sale } = k.sale_id ? await sb.from("rails_transactions").select("*").eq("id", k.sale_id).maybeSingle() : { data: null };
    return d.json({ checkout: publicCheckout(k), ...(sale ? { sale: publicSale(sale) } : {}) });
  }
  if (m === "GET" && seg.length === 2) {
    const q = new URL(req.url).searchParams, page = Math.max(1, Math.floor(Number(q.get("page")) || 1)), size = Math.min(100, Math.max(1, Math.floor(Number(q.get("page_size")) || 25)));
    let query = sb.from("rails_crypto_checkouts").select("*", { count: "exact" }).eq("partner_id", p.id);
    const status = q.get("status"), customer = q.get("customer_id"), reference = q.get("reference");
    if (status && ["pending", "paid", "underpaid", "expired"].includes(status)) query = query.eq("status", status);
    if (customer && /^[0-9a-f-]{36}$/i.test(customer)) query = query.eq("customer_id", customer);
    if (reference) query = query.eq("reference", reference.slice(0, 120));
    const { data, count, error } = await query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * size, page * size - 1);
    if (error) return d.err(503, "checkouts_unavailable");
    return d.json({ data: (data ?? []).map((k: any) => publicCheckout(k)), page, page_size: size, total: count ?? 0 });
  }
  return d.err(404, "not_found");
}

/** One pass over the requests still waiting: re-read the provider, end the ones out of time, and retry naira settlement. */
export async function sweepCryptoCheckouts(sb: any, d: RampDeps): Promise<{ checked: number; ended: number; settled: number }> {
  const day = new Date(Date.now() - 86_400_000).toISOString();
  const { data } = await sb.from("rails_crypto_checkouts").select("*").in("status", ["pending", "expired"]).gt("expires_at", day).order("checked_at", { ascending: true }).limit(20);
  let ended = 0, settled = 0;
  for (const k of data ?? []) {
    try {
      await sb.from("rails_crypto_checkouts").update({ checked_at: now() }).eq("id", k.id);
      await syncCheckout(sb, k, d);
      if (k.status === "pending" && Date.parse(k.expires_at) <= Date.now()) {
        const { data: done } = await sb.from("rails_crypto_checkouts").update({ status: "expired", updated_at: now() }).eq("id", k.id).eq("status", "pending").eq("received", 0).select("id").maybeSingle();
        if (done) ended++;
      }
    } catch { /* looked at again on the next pass */ }
  }
  const { data: owed } = await sb.from("rails_crypto_checkouts").select("*").eq("settle", "ngn").is("sale_id", null).in("status", ["paid", "underpaid"]).order("checked_at", { ascending: true }).limit(10);
  for (const k of owed ?? []) {
    try { const p = await d.partnerOf(k.partner_id); if (p && (await settleCheckout(sb, k, p, d)).sale_id) settled++; } catch { /* next pass */ }
  }
  return { checked: (data ?? []).length, ended, settled };
}

// ───────────────────────── auto-convert ─────────────────────────

/** Writes where a deposit stands with auto-convert; null when another attempt got there first. */
async function markAuto(sb: any, tx: any, from: "due" | null, auto: Record<string, unknown>) {
  let q = sb.from("rails_transactions").update({ details: { ...(tx.details ?? {}), auto }, updated_at: now() }).eq("id", tx.id).eq("kind", "crypto_deposit");
  q = from === null ? q.is("details->auto", null) : q.eq("details->auto->>state", from);
  const { data } = await q.select("*").maybeSingle();
  return data ?? null;
}
/**
 * Sells a deposit that arrived on the customer's own address, once. The choice is made when the deposit is first
 * seen settled (switching auto-convert on later never reaches back), the sale is opened under the deposit's own
 * key, and a deposit that cannot be sold stays in the wallet as crypto: nothing here can take coins without a sale.
 */
export async function autoConvert(sb: any, tx: any, p: Partner, d: RampDeps): Promise<any> {
  const state = autoState(tx);
  if (state !== null && state !== "due") return tx;
  const c = tx.customer_id ? await d.customerOf(p, tx.customer_id) : null;
  let mine = tx;
  if (state === null) {
    // A customer on hold can move nothing, so nothing of theirs is sold by itself either: the coins stay where they are.
    const wanted = Boolean(c) && !c.held_at && autoConvertOn(p, c) && (SELL_COINS as readonly string[]).includes(String(tx.currency)) && freshDeposit(tx.created_at, Date.now());
    const first = await markAuto(sb, tx, null, wanted ? { state: "due", since: now(), tries: 0 } : { state: "off" });
    if (!first || !wanted) return first ?? tx;
    mine = first;
  }
  if (c?.held_at) return (await markAuto(sb, mine, "due", { ...mine.details.auto, state: "kept", reason: "not_allowed" })) ?? mine;
  if (!c?.quidax_user_id) return (await markAuto(sb, mine, "due", { ...mine.details.auto, state: "kept", reason: "not_available" })) ?? mine;
  const coin = String(mine.currency), have = await coinBalance(c.quidax_user_id, coin);
  const since = mine.details?.auto?.since, tries = (Math.floor(Number(mine.details?.auto?.tries)) || 0) + 1;
  const settle = async (refusal: Refusal) => {
    const after = autoAfterRefusal(refusal.status, refusal.code, since, Date.now());
    return (await markAuto(sb, mine, "due", after.next === "retry" ? { state: "due", since, tries, note: refusal.code } : { state: "kept", since, tries, reason: after.reason })) ?? mine;
  };
  if (have === null) return settle({ status: 503, code: "crypto_unavailable" });
  const amount = autoAmount(String(mine.amount), mine.fee, have, coin);
  if (!amount) return settle({ status: 402, code: "insufficient_funds" });
  const to = payoutOf(c);
  if (!to) return settle({ status: 409, code: "no_payout_account" });
  const r = await openSale(p, c, { coin, amount, idempotency_key: autoKey(mine.id), deposit_id: mine.id, min_naira: AUTO_CONVERT_MIN_NGN, ...(to.own ? {} : { destination: { bank_code: to.bank_code!, account_number: to.account_number } }) }, d).catch(() => refuse(503, "unavailable"));
  if ("refusal" in r) return settle(r.refusal);
  // A sale whose coins the provider refused to move took nothing: the coins are still the customer's, as crypto.
  if (r.tx.status === "failed") return (await markAuto(sb, mine, "due", { state: "kept", since, tries, reason: "not_available", sale_id: r.tx.id })) ?? mine;
  return (await markAuto(sb, mine, "due", { state: "sold", since, tries, sale_id: r.tx.id })) ?? mine;
}
/** One pass over the deposits still waiting to be sold (no price yet, the provider not answering), least recently tried first. */
export async function sweepAutoConvert(sb: any, d: RampDeps): Promise<{ checked: number; sold: number; kept: number }> {
  const { data } = await sb.from("rails_transactions").select("*").eq("kind", "crypto_deposit").eq("status", "successful").eq("details->auto->>state", "due").order("updated_at", { ascending: true }).limit(15);
  let sold = 0, kept = 0;
  for (const tx of data ?? []) {
    try {
      const p = await d.partnerOf(tx.partner_id);
      if (!p) continue;
      const end = autoState(await autoConvert(sb, tx, p, d));
      if (end === "sold") sold++; else if (end === "kept") kept++;
    } catch { /* tried again on the next pass */ }
  }
  return { checked: (data ?? []).length, sold, kept };
}

/** The partner routes for one customer's auto-convert choice: read it, or change it and the account the naira is paid into. */
export async function handleAutoConvert(req: Request, m: string, seg: string[], p: Partner, d: RampDeps): Promise<Response> {
  const c = await d.customerOf(p, seg[1]!);
  if (!c) return d.err(404, "not_found");
  if (m === "GET") return d.json({ auto_convert: publicAutoConvert(p, c) });
  if (m !== "PUT") return d.err(404, "not_found");
  const b = await d.body(req, AutoConvertInput);
  if (b instanceof Response) return b;
  const patch: Record<string, unknown> = {};
  if (b.destination === null) Object.assign(patch, { payout_bank_code: null, payout_account_number: null, payout_account_name: null, payout_bank_name: null });
  else if (b.destination) {
    // Naira from a sale is paid only to an account in the customer's own name, checked with the bank now and again at every sale.
    const found = await d.resolveBank(b.destination.bank_code, b.destination.account_number);
    if (!found) return d.err(422, "destination_not_found", "That bank account could not be found.");
    if (!sameHolder(c, found.name)) return d.err(422, "destination_name_mismatch", "Naira from a sale is paid only to an account in the customer's own name.");
    Object.assign(patch, { payout_bank_code: b.destination.bank_code, payout_account_number: b.destination.account_number, payout_account_name: found.name, payout_bank_name: b.destination.bank_name || null });
  }
  if (b.enabled !== undefined) patch["auto_convert"] = b.enabled;
  const next = { ...c, ...patch };
  if (b.enabled === true) {
    if (!c.quidax_user_id) return d.err(409, "customer_has_no_crypto_account");
    if (!payoutOf(next)) return d.err(409, "no_payout_account", "Send `destination` with a bank account in the customer's own name, so there is somewhere to pay the naira.");
  }
  const sb = await d.db();
  const { data, error } = await sb.from("rails_customers").update(patch).eq("id", c.id).eq("partner_id", p.id).select("*").maybeSingle();
  if (error || !data) return d.err(503, "not_saved");
  return d.json({ auto_convert: publicAutoConvert(p, data) });
}
