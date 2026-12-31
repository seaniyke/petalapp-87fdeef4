/**
 * Money from abroad: someone at home asks for money, shares a link, and a sender anywhere pays it in digital
 * dollars (USDC), by card or bank through a licensed payment partner or straight from a wallet or exchange.
 * The dollars are sold for naira and paid into the asker's own bank account. Pure rules, shared by the server,
 * the customer app, the sender's page and practice mode.
 *
 * Nothing new moves money here. A request is an ordinary crypto payment request with an address of its own that
 * settles to naira, so the price, the fees, the one-sale-per-request rule and "naira only to the customer's own
 * account" all stay with the crypto wallet. Quarter never takes a card or a foreign bank payment itself.
 */
import { z } from "zod";

/** The coin and network a request is paid in: the one both the payment partner delivers and the wallet receives. */
export const REMIT_COIN = "usdc";
export const REMIT_NETWORK = "polygon";
export const REMIT_NETWORK_NAME = "Polygon";
/** The mark every request carries on its payment request, so it is told apart from a business's own checkouts. */
export const REMIT_REFERENCE = "remit";
export const REMIT_MIN_USD = 10;
export const REMIT_MAX_USD = 10_000;
/** How long a link stays open. */
export const REMIT_DAYS = 7;
/** Quarter's public id with the payment partner that takes cards and bank payments abroad. Not a secret. */
export const ONRAMP_APP_ID = "1192437";
/** The payment partner's own name for the Polygon network. */
const ONRAMP_NETWORK = "matic20";

const Words = (max: number) => z.string().trim().max(max).regex(/^[\p{L}\p{N} .,'&()-]*$/u, "Use letters and numbers only.");
export const RemitCreateInput = z.object({
  amount: z.string().regex(/^\d{1,5}(\.\d{1,2})?$/, "Use an amount in dollars, like 100.").refine((v) => Number(v) >= REMIT_MIN_USD && Number(v) <= REMIT_MAX_USD, `Use an amount between $${REMIT_MIN_USD} and $${REMIT_MAX_USD.toLocaleString("en-US")}.`).optional(),
  from: Words(60).optional(),
  note: Words(80).optional(),
  key: z.string().regex(/^[A-Za-z0-9-]{16,64}$/),
}).strict();

export type RemitState = "waiting" | "processing" | "paid" | "held" | "ended";
export type RemitRequest = {
  id: string; /** Dollars asked for; null when the sender chooses. */ amount: string | null; from: string | null; note: string | null;
  state: RemitState; step: 1 | 2 | 3 | 4; message: string;
  /** Dollars that arrived, and the naira they became once sold. */ received: string | null; naira: string | null;
  link: string | null; created_at: string | null; expires_at: string | null;
};

const clean = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const positive = (v: unknown): string | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n.toFixed(2) : null; };

/**
 * Where a request stands, from its payment request and the sale made for it. Once dollars have arrived it is
 * never "failed": it is being processed until the naira is in the bank, or held as dollars in the wallet when
 * the sale could not start.
 */
export function remitState(checkout: { status?: unknown; received?: unknown; sale_id?: unknown }, sale: { status?: unknown; progress?: { step?: unknown } | null } | null): { state: RemitState; step: 1 | 2 | 3 | 4; message: string } {
  const arrived = Number(checkout.received) > 0;
  if (!arrived) return checkout.status === "expired" ? { state: "ended", step: 1, message: "This link has ended and nothing was sent to it." } : { state: "waiting", step: 1, message: "Waiting for the money to be sent." };
  if (sale?.status === "completed") return { state: "paid", step: 4, message: "The money is in the bank account." };
  if (sale?.status === "failed") return { state: "held", step: 2, message: "The dollars arrived and are kept safely in the wallet. They were not turned into naira yet." };
  const step = sale?.progress?.step === 3 ? 3 : 2;
  return { state: "processing", step, message: step === 3 ? "The naira is on its way to the bank account." : "The dollars have arrived and are being turned into naira." };
}

export const remitLink = (origin: string, id: string) => `${origin.replace(/\/+$/, "")}/send/${id}`;

/** A request as the person who asked sees it. */
export function remitView(checkout: any, sale: any | null, origin: string): RemitRequest {
  const meta = checkout?.metadata && typeof checkout.metadata === "object" ? checkout.metadata : {};
  const at = remitState(checkout ?? {}, sale);
  return {
    id: String(checkout?.id ?? ""), amount: positive(checkout?.amount), from: clean(meta.from, 60), note: clean(meta.note, 80), ...at,
    received: positive(checkout?.received), naira: sale && sale.status !== "failed" ? positive(sale.naira) : null,
    link: at.state === "waiting" && checkout?.id ? remitLink(origin, String(checkout.id)) : null, created_at: checkout?.created_at ?? null, expires_at: checkout?.expires_at ?? null,
  };
}

/** How the person being paid is named to a sender: first name and the first letter of the last. Never more. */
export function payeeName(first: unknown, last: unknown): string {
  const f = clean(first, 40), l = clean(last, 40);
  return f ? `${f}${l ? ` ${l.slice(0, 1).toUpperCase()}.` : ""}` : "your contact";
}

/**
 * The payment partner's page for paying by card or bank, opened with the request's own address so the dollars
 * can only arrive there. The address is checked first: a link is never built around something that is not one.
 */
export function cardLink(address: unknown, amount: string | null, back?: string | null): string | null {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  const q = new URLSearchParams({ appId: ONRAMP_APP_ID, walletAddress: address, coinCode: REMIT_COIN, network: ONRAMP_NETWORK });
  if (amount && Number(amount) > 0) q.set("coinAmount", amount);
  // Where the sender lands after paying: this link's own page, which then watches for the money by itself.
  if (back && /^https:\/\/[a-z0-9.-]+\/send\/[0-9a-f-]{36}\?paid=1$/i.test(back)) q.set("redirectUrl", back);
  return `https://onramp.money/main/buy/?${q.toString()}`;
}

/** What a sender's page shows. Nothing about the person being paid beyond their short name. */
export type SenderPage = {
  business: { name: string; color: string | null; on_color: string | null; logo: string | null };
  /** What the link is for: money sent home from abroad, or a payment to a merchant. Only the words differ. */
  kind?: "remit" | "pay";
  payee: string; amount: string | null; note: string | null;
  state: RemitState; step: 1 | 2 | 3 | 4; message: string; received: string | null;
  /** Shown only while the link is waiting. */
  pay: { address: string; coin: "USDC"; network: string; card: string | null } | null;
  /** About how much naira each dollar becomes today; the real figure is fixed when the dollars arrive. */
  rate: string | null; expires_at: string | null;
  /** The receipt, once paid out: the naira that reached the bank account, when, and a short reference. */
  naira: string | null; paid_at: string | null; ref: string;
};

/** A short reference both sides can quote: the first eight characters of the id. */
export const remitRef = (id: unknown) => String(id ?? "").replace(/-/g, "").slice(0, 8).toUpperCase();
const money2 = (v: unknown) => Number(v ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayOf = (v: unknown) => { const t = Date.parse(String(v ?? "")); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; };
/** A receipt in plain words, to share or keep. It says only what happened: nothing is added that the page does not show. */
export function receiptText(r: { side: "sender" | "receiver" | "sent"; business?: string | null; who?: string | null; dollars: string | null; naira?: string | null; at?: string | null; ref: string }): string {
  const lines = [
    r.business ? `${r.business} receipt` : "Receipt",
    r.side === "sender" ? `$${money2(r.dollars)} sent to ${r.who || "your contact"}` : r.side === "receiver" ? `$${money2(r.dollars)} received${r.who ? ` from ${r.who}` : ""}` : `${money2(r.dollars)} USDT sent${r.who ? ` to ${r.who}` : ""}`,
    r.naira && Number(r.naira) > 0 ? (r.side === "sent" ? `₦${money2(r.naira)} paid` : `₦${money2(r.naira)} paid into ${r.side === "sender" ? "their" : "my"} bank account`) : null,
    [dayOf(r.at), `Ref ${r.ref}`].filter(Boolean).join(" · "),
  ];
  return lines.filter(Boolean).join("\n");
}

/** Whether a founder's own words describe a remittance product. */
export const wantsRemit = (text: string): boolean => /\b(remit\w*|diaspora|send money home|money from abroad|from abroad|cross.?border|international (transfer|payment)s?)\b/i.test(text);

// ───────────────────────── sending abroad ─────────────────────────

/**
 * Money going out: naira from the customer's bank balance buys digital dollars (USDT), which are sent to a wallet
 * abroad. Both halves are the crypto wallet's own tested steps (a buy, then a send); a send abroad only remembers
 * that the two belong together, so the customer approves once and the second half follows by itself.
 */
export const SEND_COIN = "usdt";
export const SEND_MIN_USD = 5;
export const SEND_MAX_USD = 5_000;
/** How many sends one customer may have in flight. */
export const MAX_MOVING = 3;
/** The networks a send can travel on; the first is the default. Kept equal to the wallet's own list by test. */
export const SEND_NETS = [{ id: "trc20", label: "Tron (TRC20)" }, { id: "bep20", label: "BNB (BEP20)" }, { id: "erc20", label: "Ethereum (ERC20)" }] as const;
export type SendNet = (typeof SEND_NETS)[number]["id"];
const netLabel = (id: unknown) => SEND_NETS.find((n) => n.id === id)?.label ?? "";

const SendUsd = z.string().regex(/^\d{1,4}(\.\d{1,2})?$/, "Use an amount in dollars, like 50.").refine((v) => Number(v) >= SEND_MIN_USD && Number(v) <= SEND_MAX_USD, `Use an amount between $${SEND_MIN_USD} and $${SEND_MAX_USD.toLocaleString("en-US")}.`);
const SendNetwork = z.enum(["trc20", "bep20", "erc20"]);
export const RemitSendQuoteInput = z.object({ amount: SendUsd, network: SendNetwork }).strict();
export const RemitSendInput = z.object({
  amount: SendUsd, network: SendNetwork,
  address: z.string().trim().min(20, "Check the wallet address.").max(120).regex(/^[A-Za-z0-9]+$/, "Check the wallet address."),
  to: Words(60).optional(),
  /** What the customer was shown and approved: the naira taken and the price it was worked out at. */
  naira: z.string().regex(/^\d{3,9}$/), rate: z.string().regex(/^\d{1,12}(\.\d{1,8})?$/),
  key: z.string().regex(/^[A-Za-z0-9-]{16,64}$/),
}).strict();

export type SendQuote = { amount: string; network: SendNet; naira: string; rate: string; network_fee: string; service_fee: string };
export type SendState = "buying" | "sending" | "sent" | "kept" | "ended";
export type RemitSend = {
  id: string; to: string | null; /** The end of the wallet address, enough to recognise it. */ address_end: string; network: string;
  /** Dollars asked for, what really left once sent, and the naira paid. */ amount: string; sent: string | null; naira: string;
  state: SendState; step: 1 | 2 | 3 | 4; message: string; ref: string; created_at: string | null;
};

/** Where a send abroad stands. Once the naira is taken it is never "failed": it is moving, sent, or kept as dollars in the wallet. */
export function sendState(row: { state?: unknown; send_tx_id?: unknown }): { state: SendState; step: 1 | 2 | 3 | 4; message: string } {
  const s = row.state;
  if (s === "sent") return { state: "sent", step: 4, message: "Sent to their wallet." };
  if (s === "kept") return { state: "kept", step: 2, message: "The digital dollars were not sent. They are safe in your wallet." };
  if (s === "ended") return { state: "ended", step: 1, message: "This did not go ahead and nothing was taken." };
  if (s === "sending") return row.send_tx_id ? { state: "sending", step: 3, message: "On its way to their wallet." } : { state: "sending", step: 2, message: "Your digital dollars are ready and are being sent." };
  return { state: "buying", step: 1, message: "Your payment is being changed to digital dollars." };
}
export function sendView(row: any): RemitSend {
  return {
    id: String(row?.id ?? ""), to: clean(row?.to_name, 60), address_end: String(row?.address ?? "").slice(-6), network: netLabel(row?.network),
    amount: positive(row?.amount) ?? "0.00", sent: positive(row?.sent_amount), naira: positive(row?.naira) ?? "0.00",
    ...sendState(row ?? {}), ref: remitRef(row?.id), created_at: row?.created_at ?? null,
  };
}

/** The naira to take so that at least `need` coins are bought: the coins at the price, a fixed charge on top, rounded up to a whole naira. */
export function nairaFor(needCoins: number, rate: number, fixed = 0): number {
  return Math.ceil(needCoins * rate + Math.max(0, fixed)) + 1;
}

// ───────────────────────── the business's own view ─────────────────────────

export type DeskSummary = {
  in_total: number; in_waiting: number; in_moving: number; in_paid: number; in_usd: string; in_naira: string;
  out_total: number; out_moving: number; out_sent: number; out_usd: string; out_naira: string; earned: string;
};
export type DeskRow = { id: string; customer_id: string | null; customer: string; side: "in" | "out"; state: RemitState | SendState; label: string; dollars: string | null; naira: string | null; who: string | null; note: string | null; message: string; ref: string; created_at: string | null };
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
export function deskSummary(v: any): DeskSummary {
  const whole = (k: string) => Math.trunc(num(v?.[k])), two = (k: string) => num(v?.[k]).toFixed(2);
  return {
    in_total: whole("in_total"), in_waiting: whole("in_waiting"), in_moving: whole("in_moving"), in_paid: whole("in_paid"), in_usd: two("in_usd"), in_naira: two("in_naira"),
    out_total: whole("out_total"), out_moving: whole("out_moving"), out_sent: whole("out_sent"), out_usd: two("out_usd"), out_naira: two("out_naira"), earned: two("earned"),
  };
}
export const STATE_WORD: Record<RemitState | SendState, string> = { waiting: "Waiting", processing: "Processing", paid: "Paid", held: "Arrived", ended: "Ended", buying: "Processing", sending: "On its way", sent: "Sent", kept: "Kept" };
const person = (c: any) => [clean(c?.first_name, 40), clean(c?.last_name, 40)].filter(Boolean).join(" ") || "A customer";
export function deskIn(view: RemitRequest, checkout: any, customer: any): DeskRow {
  return { id: view.id, customer_id: checkout?.customer_id ?? null, customer: person(customer), side: "in", state: view.state, label: STATE_WORD[view.state], dollars: view.received ?? view.amount, naira: view.naira, who: view.from, note: view.note, message: view.message, ref: remitRef(view.id), created_at: view.created_at };
}
export function deskOut(view: RemitSend, row: any, customer: any): DeskRow {
  return { id: view.id, customer_id: row?.customer_id ?? null, customer: person(customer), side: "out", state: view.state, label: STATE_WORD[view.state], dollars: view.sent ?? view.amount, naira: view.naira, who: view.to, note: `${view.network} · …${view.address_end}`, message: view.message, ref: view.ref, created_at: view.created_at };
}

// ───────────────────────── practice mode ─────────────────────────

/** A made-up rate for practice only. */
export const PRACTICE_RATE = 1500;
export type PracticeRemit = RemitRequest;
/**
 * The same screens with nothing real behind them: a practice request has no link and no address, and "arrive"
 * plays the money landing so a founder sees the whole journey. Returns the naira to add to the practice balance.
 */
export function practiceRemit(list: PracticeRemit[], fn: string, input: Record<string, unknown>, ctx: { now: string; id: () => string }): { list: PracticeRemit[]; result: unknown; credit?: { amount: number; note: string } } {
  if (fn === "remit.home") return { list, result: { ok: true, requests: list, practice: true } };
  if (fn === "remit.create") {
    const b = RemitCreateInput.safeParse(input);
    if (!b.success) return { list, result: { ok: false, explained: { title: "Check the details", body: b.error.issues[0]?.message ?? "Something is missing.", nothingMoved: true, actions: [] } } };
    const row: PracticeRemit = { id: ctx.id(), amount: b.data.amount ? Number(b.data.amount).toFixed(2) : null, from: b.data.from || null, note: b.data.note || null, state: "waiting", step: 1, message: "Waiting for the money to be sent.", received: null, naira: null, link: null, created_at: ctx.now, expires_at: new Date(Date.parse(ctx.now) + REMIT_DAYS * 86_400_000).toISOString() };
    return { list: [row, ...list].slice(0, 30), result: { ok: true, id: row.id } };
  }
  if (fn === "remit.arrive") {
    const hit = list.find((r) => r.id === input["id"] && r.state === "waiting");
    if (!hit) return { list, result: { ok: false } };
    const usd = Number(hit.amount ?? 100), ngn = usd * PRACTICE_RATE;
    const paid: PracticeRemit = { ...hit, state: "paid", step: 4, message: "The money is in the bank account.", received: usd.toFixed(2), naira: ngn.toFixed(2), link: null };
    return { list: list.map((r) => (r.id === hit.id ? paid : r)), result: { ok: true }, credit: { amount: ngn, note: `From abroad${hit.from ? ` · ${hit.from}` : ""}` } };
  }
  return { list, result: { ok: false } };
}

/**
 * Sending abroad in practice: the same screens, a made-up price, and practice money only. A practice send is
 * shown as sent at once, so a founder sees the whole journey; nothing leaves anywhere.
 */
export function practiceRemitSend(list: RemitSend[], fn: string, input: Record<string, unknown>, ctx: { now: string; id: () => string; balance: number }): { list: RemitSend[]; result: unknown; debit?: { amount: number; note: string } } {
  const no = (title: string, body: string) => ({ ok: false, explained: { title, body, nothingMoved: true, actions: [] } });
  if (fn === "remit.send_quote") {
    const b = RemitSendQuoteInput.safeParse(input);
    if (!b.success) return { list, result: no("Check the details", b.error.issues[0]?.message ?? "Something is missing.") };
    const fee = 1, naira = nairaFor(Number(b.data.amount) + fee, PRACTICE_RATE);
    const quote: SendQuote = { amount: Number(b.data.amount).toFixed(2), network: b.data.network, naira: String(naira), rate: PRACTICE_RATE.toFixed(2), network_fee: fee.toFixed(2), service_fee: "0.00" };
    return { list, result: { ok: true, quote } };
  }
  if (fn === "remit.send") {
    const { pin: _pin, ...rest } = input;
    const b = RemitSendInput.safeParse(rest);
    if (!b.success) return { list, result: no("Check the details", b.error.issues[0]?.message ?? "Something is missing.") };
    const naira = Number(b.data.naira);
    if (naira > ctx.balance) return { list, result: no("Not enough money", "Add practice money from your home screen. Nothing was moved.") };
    const row = sendView({ id: ctx.id(), to_name: b.data.to ?? null, address: b.data.address, network: b.data.network, amount: b.data.amount, sent_amount: b.data.amount, naira, state: "sent", send_tx_id: "practice", created_at: ctx.now });
    return { list: [row, ...list].slice(0, 30), result: { ok: true, id: row.id, state: "sent" }, debit: { amount: naira, note: `Sent abroad${row.to ? ` · ${row.to}` : ""}` } };
  }
  return { list, result: { ok: false } };
}
