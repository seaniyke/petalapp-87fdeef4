/**
 * The crypto wallet a business builds on — pure rules, no I/O. Four things live here:
 *  - which network a coin is received on, and which of a wallet's addresses belongs to it;
 *  - selling crypto for naira: the customer's coins move to the platform first, then naira is paid to their bank.
 *    A sale that has taken the coins is never failed or reversed by code; when the platform is short of naira it
 *    waits as "processing" and is paid as soon as the money is there (owner decision 24 Dec 2026);
 *  - payment requests: one address for one request, so a deposit can be matched to what it paid for;
 *  - auto-convert: crypto arriving on a customer's own permanent address is sold for naira by itself, when the
 *    business or the customer has asked for that (owner decision 24 Dec 2026: every coin that can be sold).
 */
import { z } from "zod";
import { customerRate, decimalsFor, fromUnits, markupRate, toUnits } from "./economics";

export const SELL_COINS = ["usdt", "usdc", "btc", "eth"] as const;
export type SellCoin = (typeof SELL_COINS)[number];
export const RECEIVE_COINS = ["usdt", "usdc", "btc", "eth"] as const;
/** How far the live price may be below the price shown before the customer is asked to look again (0.5%). */
export const PRICE_TOLERANCE_BPS = 50;
export const OVERDUE_MINUTES = 15;
export const RECHECK_SECONDS = 180;

const ONE = 10n ** 8n;
const floorTo = (u: bigint, decimals: number) => { const drop = 10n ** BigInt(8 - decimals); return (u / drop) * drop; };
const Coins = z.string().regex(/^\d{1,12}(\.\d{1,8})?$/, 'an amount of coins like "25.5"').refine((v) => Number(v) > 0, "more than zero");
const Rate = z.string().regex(/^\d{1,12}(\.\d{1,8})?$/).refine((v) => Number(v) > 0);
const Key = z.string().min(8).max(100);
const NetworkId = z.string().trim().toLowerCase().regex(/^[a-z0-9]{2,20}$/);

// ───────────────────────── networks and addresses ─────────────────────────

export type Network = { id: string; name: string; deposits: boolean; withdrawals: boolean };
/** The networks the provider lists for a wallet, by their own ids (each once). */
export function networksOf(wallet: any): Network[] {
  const seen = new Set<string>(), out: Network[] = [];
  for (const n of Array.isArray(wallet?.networks) ? wallet.networks : []) {
    const id = String(n?.id ?? "").toLowerCase();
    if (!/^[a-z0-9]{2,20}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: typeof n?.name === "string" && n.name.trim() ? n.name.trim().slice(0, 60) : id, deposits: n?.deposits_enabled === true, withdrawals: n?.withdraws_enabled === true });
  }
  return out;
}
export const defaultNetwork = (wallet: any): string | null => { const d = String(wallet?.default_network ?? "").toLowerCase(); return /^[a-z0-9]{2,20}$/.test(d) ? d : null; };
/**
 * The network a request means: the one named, or the wallet's own. Refused when the wallet does not list it or
 * deposits on it are switched off, so nobody is ever shown an address their coins cannot arrive on.
 */
export function receiveNetwork(wallet: any, asked: string | null | undefined): { network: string } | { refused: "unknown_network" | "deposits_off" | "no_network" } {
  const nets = networksOf(wallet), want = (asked ?? "").trim().toLowerCase() || defaultNetwork(wallet);
  if (!want) return nets.length ? { refused: "no_network" } : { network: "" };
  const hit = nets.find((n) => n.id === want);
  if (!hit) return { refused: "unknown_network" };
  return hit.deposits ? { network: hit.id } : { refused: "deposits_off" };
}
export type Address = { id: string | null; address: string; network: string; tag: string | null };
const addressOf = (a: any): Address | null => {
  const address = typeof a?.address === "string" ? a.address.trim() : "";
  if (address.length < 12 || address.length > 200) return null;
  return { id: a?.id == null ? null : String(a.id), address, network: String(a?.network ?? "").toLowerCase(), tag: typeof a?.destination_tag === "string" && a.destination_tag ? a.destination_tag : null };
};
/** A wallet's ready address on one network (the newest), from the provider's list; null when it has none there. */
export function addressOn(list: unknown, network: string): Address | null {
  const rows = (Array.isArray(list) ? list : []).map(addressOf).filter((a): a is Address => a !== null && a.network === network.toLowerCase());
  return rows[rows.length - 1] ?? null;
}
export const readAddress = (a: unknown): Address | null => addressOf(a);
/** Two addresses are the same place. Addresses that start 0x ignore letter case; every other kind is exact. */
export const sameAddress = (a: string, b: string) => (/^0x/i.test(a) && /^0x/i.test(b) ? a.toLowerCase() === b.toLowerCase() : a === b);

// ───────────────────────── selling crypto for naira ─────────────────────────

const Destination = z.object({ bank_code: z.string().regex(/^\d{3,6}$/), account_number: z.string().regex(/^\d{10}$/) });
export const SellQuoteInput = z.object({ coin: z.enum(SELL_COINS), amount: Coins });
export const SellInput = SellQuoteInput.extend({ min_rate: Rate.optional(), destination: Destination.optional(), idempotency_key: Key });

export type SellPrice = { rate: bigint; naira: bigint; partnerFee: bigint; spread: bigint; gross: bigint };
/**
 * What `coins` sell for at a customer price (naira per coin). The customer gets exactly `naira`; the business's
 * own exchange fee is its share of what is left after the platform's margin, the rest below the market value is
 * the platform's margin. Null when a fixed fee would swallow the sale.
 */
export function sellAt(coins: string, rate: bigint, market: string, spreadBps: number, partnerBps: number, partnerFlat = 0n): SellPrice | null {
  const c = toUnits(coins), m = toUnits(market), flat = partnerFlat > 0n ? partnerFlat : 0n;
  if (c <= 0n || rate <= 0n || m <= 0n) return null;
  const naira = floorTo((c * rate) / ONE, 2) - flat;
  if (naira <= 0n) return null;
  const gross = (c * m) / ONE, afterMargin = (c * markupRate(market, "sell", spreadBps)) / ONE;
  const f = BigInt(Math.min(9_999, Math.max(0, Math.round(partnerBps))));
  const partnerFee = (afterMargin * f) / 10_000n + flat;
  const spread = gross - naira - partnerFee;
  return { rate, naira, partnerFee, spread: spread > 0n ? spread : 0n, gross };
}
/** The customer price for a sale: the market's bid with the platform's margin and the business's fee taken off. */
export const sellRate = (bid: string, spreadBps: number, partnerBps: number): bigint => customerRate(bid, "sell", spreadBps, partnerBps);
/**
 * The price a sale is fixed at: the higher of the price shown and the live price, so the customer never gets less
 * than they saw. Null when the live price has dropped below what they saw by more than the tolerance: nothing is
 * taken and they are shown the new price. With no price shown (a sale made for a payment request) it is the live one.
 */
export function lockedSellRate(live: bigint, shown: string | undefined): bigint | null {
  if (live <= 0n) return null;
  if (shown === undefined) return live;
  const s = toUnits(shown);
  if (s <= 0n) return null;
  if (live < (s * BigInt(10_000 - PRICE_TOLERANCE_BPS)) / 10_000n) return null;
  return live > s ? live : s;
}

/**
 * Where a sale is. `opened`: nothing asked of the provider yet. `taking`: the coins are being moved to the
 * platform. `taken`: the platform holds the coins and owes the naira. `paying`: a bank payment was started.
 * `paid`: the customer has the naira.
 */
export const SALE_STAGES = ["opened", "taking", "taken", "paying", "paid"] as const;
export type SaleStage = (typeof SALE_STAGES)[number];
export const saleStage = (tx: { details?: any }): SaleStage => (SALE_STAGES.includes(tx?.details?.stage) ? tx.details.stage : "opened");
export function saleStep(stage: SaleStage): "take" | "check_take" | "pay" | "check_pay" | null {
  if (stage === "opened") return "take";
  if (stage === "taking") return "check_take";
  if (stage === "taken") return "pay";
  return stage === "paying" ? "check_pay" : null;
}
const nth = (base: string, attempt: unknown) => { const n = Math.floor(Number(attempt)); return n > 0 ? `${base}-${n}` : base; };
export const takeRef = (txId: string) => `cst-${txId}`;
export const payoutRef = (txId: string, attempt: unknown) => nth(`csp-${txId}`, attempt);
export const minutesWaiting = (createdAt: unknown, now: number) => { const t = Date.parse(String(createdAt ?? "")); return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60_000)) : 0; };
export const isOverdue = (createdAt: unknown, now: number) => minutesWaiting(createdAt, now) >= OVERDUE_MINUTES;

/** What the crypto provider says about one move of coins: only "done" means it happened. */
export function moveState(w: any): "done" | "failed" | "pending" {
  const v = String(w?.status ?? w?.state ?? "").toLowerCase();
  if (/^(done|success|successful|completed|confirmed|accepted)$/.test(v)) return "done";
  return /(fail|reject|cancel|declin)/.test(v) ? "failed" : "pending";
}
/** Looks for our move in a list from the provider. Not finding it proves nothing, so the answer is then "unknown". */
export function findMove(list: unknown, ref: string): { state: "done" | "failed" | "pending"; id: string | null } | "unknown" {
  const hit = Array.isArray(list) ? list.find((w) => w && typeof w === "object" && (w as any).reference === ref) : null;
  return hit ? { state: moveState(hit), id: (hit as any).id == null ? null : String((hit as any).id) } : "unknown";
}
/** A plain refusal from a provider: nothing happened. Timeouts, rate limits and server errors are not refusals. */
export const definiteRefusal = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

/** The four steps a customer watches. Never "failed" once the coins have been taken. */
export const SALE_STEPS = ["received", "converting", "sending", "completed"] as const;
export type SaleProgress = { step: 1 | 2 | 3 | 4; of: 4; name: (typeof SALE_STEPS)[number]; message: string };
export function saleProgress(tx: any): SaleProgress {
  const stage = saleStage(tx);
  if (tx?.status === "successful" || stage === "paid") return { step: 4, of: 4, name: "completed", message: "The money is in your bank account." };
  if (stage === "paying") return { step: 3, of: 4, name: "sending", message: "Your money is on its way to your bank." };
  if (stage === "taken") return { step: 2, of: 4, name: "converting", message: "We have your crypto and are turning it into naira." };
  return { step: 1, of: 4, name: "received", message: "We have your request and are moving your crypto." };
}
const lastFour = (v: unknown) => { const s = String(v ?? "").replace(/\D/g, ""); return s.length >= 4 ? s.slice(-4) : null; };
/** A sale as the customer and the business see it: never the stage names, the market value or the margin. */
export function publicSale(tx: any) {
  const d = tx?.details ?? {};
  const status = tx?.status === "successful" ? "completed" : tx?.status === "failed" ? "failed" : "processing";
  return {
    id: String(tx?.id ?? ""), coin: String(d.coin ?? ""), coins: String(d.coins ?? "0"), naira: fromUnits(toUnits(String(tx?.amount ?? "0")), 2), rate: String(d.rate ?? ""), status,
    progress: status === "failed" ? null : saleProgress(tx), paid_to: { bank: typeof d.destination?.bank_name === "string" ? d.destination.bank_name : null, account_ending: lastFour(d.destination?.account_number) },
    ...(typeof d.checkout_id === "string" ? { checkout_id: d.checkout_id } : {}), ...(typeof d.deposit_id === "string" ? { deposit_id: d.deposit_id, auto_convert: true } : {}), created_at: tx?.created_at ?? null,
  };
}
/** What a business is told about a sale in its signed alert. */
export const saleFacts = (coin: string, coins: string, rate: string, checkoutId?: string | null, depositId?: string | null) => ({ coin, coins, rate, ...(checkoutId ? { checkout_id: checkoutId } : {}), ...(depositId ? { deposit_id: depositId, auto_convert: "true" } : {}) });
/** The same sale for the owner: what is waiting on what. */
export function ownerSale(tx: any, now: number) {
  const d = tx?.details ?? {};
  return { ...publicSale(tx), partner_id: tx?.partner_id ?? null, customer_id: tx?.customer_id ?? null, stage: saleStage(tx), waiting_on: d.waiting_on ?? null, minutes_waiting: minutesWaiting(tx?.created_at, now), overdue: tx?.status === "pending" && isOverdue(tx?.created_at, now), market_value_ngn: String(d.gross_ngn ?? "") };
}

// ───────────────────────── payment requests ─────────────────────────

const metaValue = z.union([z.string().max(300), z.number().finite(), z.boolean()]);
export const CheckoutInput = z.object({
  customer_id: z.string().uuid(), coin: z.enum(RECEIVE_COINS), network: NetworkId, amount: Coins.optional(),
  reference: z.string().trim().min(1).max(120).optional(),
  metadata: z.record(z.string().regex(/^[A-Za-z0-9_.-]{1,40}$/), metaValue).refine((m) => Object.keys(m).length <= 20, "at most 20 entries").optional(),
  settle: z.enum(["hold", "ngn"]).default("hold"), expires_in_minutes: z.number().int().min(5).max(10_080).default(60), idempotency_key: Key,
});
export const CHECKOUT_STATES = ["pending", "paid", "underpaid", "expired"] as const;
/** What a request's state will be once `received` coins have arrived. */
export function checkoutState(asked: unknown, received: bigint): "paid" | "underpaid" | "pending" {
  if (received <= 0n) return "pending";
  const want = asked == null || asked === "" ? null : toUnits(String(asked));
  return want === null || received >= want ? "paid" : "underpaid";
}
/** A request as the business sees it. */
export function publicCheckout(k: any, now = Date.now()) {
  const dec = decimalsFor(String(k?.coin ?? ""));
  const ended = k?.status === "pending" && Date.parse(String(k?.expires_at ?? "")) <= now;
  return {
    id: String(k?.id ?? ""), customer_id: k?.customer_id ?? null, coin: String(k?.coin ?? ""), network: String(k?.network ?? ""),
    address: k?.address ?? null, destination_tag: k?.destination_tag ?? null, address_status: k?.address ? "ready" : "generating",
    amount: k?.amount == null ? null : fromUnits(toUnits(String(k.amount)), dec), received: fromUnits(toUnits(String(k?.received ?? "0")), dec),
    status: ended ? "expired" : String(k?.status ?? "pending"), settle: k?.settle === "ngn" ? "ngn" : "hold", sale_id: k?.sale_id ?? null,
    reference: k?.reference ?? null, metadata: k?.metadata && typeof k.metadata === "object" ? k.metadata : {}, expires_at: k?.expires_at ?? null, paid_at: k?.paid_at ?? null, created_at: k?.created_at ?? null,
  };
}
/** What a business is told about the request a deposit paid for, in its signed alert. */
export function checkoutFacts(k: any, receivedAfter: bigint) {
  const dec = decimalsFor(String(k?.coin ?? ""));
  return { id: String(k.id), reference: k.reference ?? null, metadata: k.metadata ?? {}, amount: k.amount == null ? null : fromUnits(toUnits(String(k.amount)), dec), received: fromUnits(receivedAfter, dec), status: checkoutState(k.amount, receivedAfter) };
}

// ───────────────────────── deposits ─────────────────────────

export type Deposit = { id: string; userId: string; coin: string; amount: string; status: "successful" | "pending" | "failed"; address: string | null; network: string | null; txid: string | null; at: string | null };
/** One deposit as the crypto provider reports it, by alert or by list; null when it is not a usable deposit. */
export function readDeposit(d: any): Deposit | null {
  const id = d?.id == null ? "" : String(d.id), userId = String(d?.user?.id ?? d?.wallet?.user?.id ?? d?.user_id ?? "");
  const coin = String(d?.currency ?? "").toLowerCase(), amount = String(d?.amount ?? "");
  if (!id || !userId || !/^[a-z0-9]{2,10}$/.test(coin) || !/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0) return null;
  const state = String(d?.status ?? d?.state ?? "").toLowerCase();
  const status = /^(accepted|success|successful|completed|done|confirmed)$/.test(state) ? "successful" : /(fail|reject|cancel|declin)/.test(state) ? "failed" : "pending";
  const address = typeof d?.payment_address?.address === "string" && d.payment_address.address ? d.payment_address.address : typeof d?.wallet?.deposit_address === "string" && d.wallet.deposit_address ? d.wallet.deposit_address : null;
  const network = typeof d?.payment_address?.network === "string" && d.payment_address.network ? d.payment_address.network.toLowerCase() : null;
  return { id, userId, coin, amount: fromUnits(toUnits(Number(amount).toFixed(8)), decimalsFor(coin)), status, address, network, txid: typeof d?.txid === "string" && d.txid ? d.txid.slice(0, 120) : null, at: typeof d?.created_at === "string" ? d.created_at : null };
}
/** The request a deposit paid for: the open one on that address, otherwise the newest one that used it. */
export function checkoutFor(dep: Deposit, checkouts: any[]): any | null {
  if (!dep.address) return null;
  const mine = checkouts.filter((k) => typeof k?.address === "string" && k.coin === dep.coin && sameAddress(k.address, dep.address!));
  return mine.find((k) => k.status === "pending") ?? mine.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null;
}

// ───────────────────────── auto-convert ─────────────────────────

/** A deposit worth less than this in naira is left in the wallet as crypto: too small to be worth a bank payment. */
export const AUTO_CONVERT_MIN_NGN = "1000";
/** How long a deposit that could not be sold yet (no price, the provider not answering) keeps being tried. */
export const AUTO_CONVERT_TRY_HOURS = 24;
/** A deposit older than this when first seen is never sold by itself: switching auto-convert on does not reach back. */
export const AUTO_CONVERT_FRESH_HOURS = 24;

/** Whether arriving crypto is sold for this customer: their own choice when they made one, otherwise the business's. */
export function autoConvertOn(partner: { auto_convert?: unknown } | null | undefined, customer: { auto_convert?: unknown } | null | undefined): boolean {
  if (customer?.auto_convert === true || customer?.auto_convert === false) return customer.auto_convert;
  return partner?.auto_convert === true;
}
/** Where a deposit stands with auto-convert. `due`: to be sold. `sold`: a sale was opened for it. `kept`: left as crypto. `off`: nobody asked. */
export type AutoState = "due" | "sold" | "kept" | "off";
export const autoState = (tx: { details?: any }): AutoState | null => (["due", "sold", "kept", "off"].includes(tx?.details?.auto?.state) ? tx.details.auto.state : null);
/** The one key a deposit's sale is opened under, so one deposit can only ever be sold once. */
export const autoKey = (depositTxId: string) => `auto-${depositTxId}`;
/**
 * The coins of a deposit to sell: what arrived less the fee taken for receiving it, and never more than the wallet
 * holds now (the customer may have moved some). Null when nothing is left to sell.
 */
export function autoAmount(arrived: string, fee: string | number | null | undefined, balance: bigint, coin: string): string | null {
  const net = toUnits(arrived) - toUnits(String(fee ?? "0") || "0"), have = balance > 0n ? balance : 0n;
  const sell = floorTo(net < have ? net : have, decimalsFor(coin));
  return sell > 0n ? fromUnits(sell, decimalsFor(coin)) : null;
}
/** Whether a deposit is recent enough to be sold by itself. */
export function freshDeposit(at: unknown, now: number): boolean {
  const t = Date.parse(String(at ?? ""));
  return Number.isFinite(t) && now - t < AUTO_CONVERT_FRESH_HOURS * 3_600_000;
}
const TRY_AGAIN = new Set(["fee_rate_unavailable", "crypto_unavailable", "crypto_limits_unavailable", "unavailable", "crypto_sell_not_configured"]);
/**
 * What to do with a deposit whose sale could not be opened. Something passing (no price, no answer) is tried again
 * until the time is up; anything else leaves the coins in the wallet as crypto, where the customer can still sell
 * them by hand. Nothing is ever taken for a sale that did not open.
 */
export function autoAfterRefusal(status: number, code: string, since: unknown, now: number): { next: "retry" } | { next: "kept"; reason: string } {
  const passing = TRY_AGAIN.has(code) || status === 408 || status === 429 || status >= 500;
  const t = Date.parse(String(since ?? "")), expired = !Number.isFinite(t) || now - t >= AUTO_CONVERT_TRY_HOURS * 3_600_000;
  if (passing && !expired) return { next: "retry" };
  const reason = code === "below_auto_minimum" || code === "amount_below_fee" || code === "crypto_below_minimum" || code === "crypto_amount_precision" ? "too_small" : code === "no_payout_account" || code === "destination_not_found" || code === "destination_name_mismatch" ? "no_bank_account"
    : code === "insufficient_funds" ? "already_moved" : passing ? "not_available" : status === 403 || code === "level_required" ? "not_allowed" : "not_available";
  return { next: "kept", reason };
}
const PayoutAccount = z.object({ bank_code: z.string().regex(/^\d{3,6}$/), account_number: z.string().regex(/^\d{10}$/), bank_name: z.string().trim().max(60).regex(/^[\p{L}\p{N} .,&'()-]*$/u).optional() });
/** A customer's auto-convert choice: on, off, or null to follow the business; and the bank account in their own name to be paid into. */
export const AutoConvertInput = z.object({ enabled: z.boolean().nullable().optional(), destination: PayoutAccount.nullable().optional() }).refine((v) => v.enabled !== undefined || v.destination !== undefined, "send `enabled`, `destination` or both");
/** Where a customer's converted naira goes: the account they named, otherwise their own account here; null when they have neither. */
export function payoutOf(c: any): { own: boolean; bank_code?: string; account_number: string; bank: string | null; name: string | null } | null {
  if (/^\d{10}$/.test(String(c?.payout_account_number ?? "")) && /^\d{3,6}$/.test(String(c?.payout_bank_code ?? ""))) return { own: false, bank_code: String(c.payout_bank_code), account_number: String(c.payout_account_number), bank: typeof c.payout_bank_name === "string" && c.payout_bank_name ? c.payout_bank_name : null, name: typeof c.payout_account_name === "string" && c.payout_account_name ? c.payout_account_name : null };
  if (/^\d{10}$/.test(String(c?.safehaven_account_number ?? ""))) return { own: true, account_number: String(c.safehaven_account_number), bank: null, name: null };
  return null;
}
/** A customer's auto-convert setting as the customer and the business see it: never the full account number. */
export function publicAutoConvert(partner: { auto_convert?: unknown } | null, c: any) {
  const to = payoutOf(c);
  return {
    enabled: autoConvertOn(partner, c), choice: c?.auto_convert === true || c?.auto_convert === false ? (c.auto_convert as boolean) : null, business_default: partner?.auto_convert === true,
    coins: [...SELL_COINS], minimum_ngn: AUTO_CONVERT_MIN_NGN,
    pays_into: to ? { own_account: to.own, bank: to.bank, account_name: to.name, account_ending: lastFour(to.account_number) } : null,
  };
}
