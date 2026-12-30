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
export function cardLink(address: unknown, amount: string | null): string | null {
  if (typeof address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  const q = new URLSearchParams({ appId: ONRAMP_APP_ID, walletAddress: address, coinCode: REMIT_COIN, network: ONRAMP_NETWORK });
  if (amount && Number(amount) > 0) q.set("coinAmount", amount);
  return `https://onramp.money/main/buy/?${q.toString()}`;
}

/** What a sender's page shows. Nothing about the person being paid beyond their short name. */
export type SenderPage = {
  business: { name: string; color: string | null; on_color: string | null; logo: string | null };
  payee: string; amount: string | null; note: string | null;
  state: RemitState; step: 1 | 2 | 3 | 4; message: string; received: string | null;
  /** Shown only while the link is waiting. */
  pay: { address: string; coin: "USDC"; network: string; card: string | null } | null;
  /** About how much naira each dollar becomes today; the real figure is fixed when the dollars arrive. */
  rate: string | null; expires_at: string | null;
};

/** Whether a founder's own words describe a remittance product. */
export const wantsRemit = (text: string): boolean => /\b(remit\w*|diaspora|send money home|money from abroad|from abroad|cross.?border|international (transfer|payment)s?)\b/i.test(text);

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
