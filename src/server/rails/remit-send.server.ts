/**
 * Sending abroad, with I/O (rules in src/lib/quarter-remit.ts).
 *
 * A send abroad is two steps the crypto wallet already makes safely: naira from the customer's bank balance buys
 * USDT (the crypto order), and the USDT is sent to a wallet (the crypto send). This file only remembers that the
 * two belong together, in private `rails_remit_sends`, and starts the second when the first is complete. It never
 * talks to the bank or the crypto provider about money itself: both steps go through the business's own routes
 * under a key made from the send's id (`rsb-<id>` to buy, `rss-<id>` to send), so each happens at most once and
 * an unclear answer is only ever looked up by those routes, never sent again.
 */
import { MAX_MOVING, RemitSendInput, RemitSendQuoteInput, SEND_COIN, nairaFor, sendView, type SendQuote } from "@/lib/quarter-remit";
import { SEND_NETWORKS, addressProblem } from "./bank";
import { computeFee, decimalsFor, fromUnits, ruleFor, toUnits, type FeeSchedule } from "./economics";
import type { RampDeps } from "./crypto-ramp.server";

type Partner = { id: string; name: string; fee_schedule?: FeeSchedule };
type Reply = { status: number; data: any };
const origin = () => (process.env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
const ask = async (partnerId: string, method: "GET" | "POST", path: string, body?: unknown): Promise<Reply> => (await import("./bank.server")).call(partnerId, origin(), method, path, body);
const now = () => new Date().toISOString();
const ONE = 10n ** 8n;
const DEC = decimalsFor(SEND_COIN);
/** A plain refusal: the request was understood and turned down, so nothing was started. */
const refused = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;
const buyKey = (id: string) => `rsb-${id}`;
const sendKey = (id: string) => `rss-${id}`;
/** A send that got no answer about its purchase is looked for only after this long, so the first request can finish. */
const SETTLE_SECONDS = 120;
/** A send waiting on the wallet is asked about at most this often. */
const RECHECK_SECONDS = 30;

const serviceFee = (p: Partner, amount: string) => { try { return computeFee(amount, ruleFor("crypto_withdrawal", p.fee_schedule)); } catch { return 0n; } };

/** What it costs, in naira, for this many dollars to arrive: the dollars, the network's charge and the sending fee, at today's price. */
async function quote(p: Partner, customerId: string, amount: string, network: string): Promise<{ ok: true; quote: SendQuote } | { ok: false; reply: Reply }> {
  const { cryptoSendCharge } = await import("./crypto-limits.server");
  const net = await cryptoSendCharge(SEND_COIN, amount, SEND_NETWORKS[SEND_COIN]?.find((n) => n.id === network)?.send ?? network);
  if (net === null) return { ok: false, reply: { status: 503, data: { error: "crypto_unavailable" } } };
  const service = serviceFee(p, amount), need = toUnits(amount) + toUnits(net) + service;
  const price = (naira: number) => ask(p.id, "POST", `/customers/${customerId}/crypto/buy/quote`, { coin: SEND_COIN, amount: String(naira) });
  // One look at the price tells the rate and any fixed charge; the naira is then worked out and checked against a real quote.
  const probe = await price(100_000);
  if (probe.status !== 200 || !(Number(probe.data?.rate) > 0)) return { ok: false, reply: probe };
  const rate = Number(probe.data.rate), fixed = Math.max(0, 100_000 - Number(probe.data.get) * rate), want = Number(fromUnits(need, DEC));
  let naira = nairaFor(want, rate, fixed);
  for (let i = 0; i < 3; i++) {
    if (naira > 999_999_999) break;
    const q = await price(naira);
    if (q.status !== 200) return { ok: false, reply: q };
    const got = toUnits(String(q.data?.get ?? "0"));
    if (got >= need) return { ok: true, quote: { amount: Number(amount).toFixed(2), network: network as SendQuote["network"], naira: String(naira), rate: String(q.data.rate), network_fee: fromUnits(toUnits(net), DEC), service_fee: fromUnits(service, DEC) } };
    naira += Math.ceil(Number(fromUnits(need - got, DEC)) * rate) + 1;
  }
  return { ok: false, reply: { status: 503, data: { error: "fee_rate_unavailable" } } };
}

const set = async (sb: any, row: any, from: string, patch: Record<string, unknown>) =>
  (await sb.from("rails_remit_sends").update({ ...patch, updated_at: now() }).eq("id", row.id).eq("state", from).select("*").maybeSingle()).data ?? null;
const txOf = async (sb: any, id: unknown) => (id ? (await sb.from("rails_transactions").select("id, status, amount, details").eq("id", id).maybeSingle()).data ?? null : null);

/**
 * Moves one send on by at most one step, and only when there is proof for it: the purchase's own ledger row
 * says the dollars are in the wallet, or the send's own ledger row says what happened to them.
 */
export async function advance(sb: any, row: any, p: Partner): Promise<any> {
  if (row.state === "buying") {
    if (!row.buy_tx_id) {
      if (Date.now() - Date.parse(row.created_at) < SETTLE_SECONDS * 1000) return row;
      // The purchase is written to the ledger before the bank is asked for anything: no ledger row means nothing was taken.
      const { data: found, error } = await sb.from("rails_transactions").select("id").eq("partner_id", row.partner_id).eq("idempotency_key", buyKey(row.id)).maybeSingle();
      if (error) return row;
      return (await set(sb, row, "buying", found ? { buy_tx_id: found.id } : { state: "ended", kept_reason: "not_started" })) ?? row;
    }
    const buy = await txOf(sb, row.buy_tx_id);
    if (!buy) return row;
    if (buy.status === "failed") return (await set(sb, row, "buying", { state: "ended", kept_reason: "payment_failed" })) ?? row;
    if (buy.status !== "successful") return row;
    const next = await set(sb, row, "buying", { state: "sending", checked_at: null });
    if (!next) return row;
    row = next;
  }
  if (row.state !== "sending") return row;
  if (row.send_tx_id) {
    const sent = await txOf(sb, row.send_tx_id);
    if (sent?.status === "successful") return (await set(sb, row, "sending", { state: "sent" })) ?? row;
    // A send the wallet marked failed left the dollars where they were.
    if (sent?.status === "failed") return (await set(sb, row, "sending", { state: "kept", kept_reason: "send_failed" })) ?? row;
    return row;
  }
  if (row.checked_at && Date.now() - Date.parse(row.checked_at) < RECHECK_SECONDS * 1000) return row;
  // One caller at a time asks the wallet to send; everyone else is answered from what is saved.
  const claim = sb.from("rails_remit_sends").update({ checked_at: now() }).eq("id", row.id).eq("state", "sending").is("send_tx_id", null);
  const { data: mine } = await (row.checked_at ? claim.eq("checked_at", row.checked_at) : claim.is("checked_at", null)).select("*").maybeSingle();
  if (!mine) return row;
  const buy = await txOf(sb, mine.buy_tx_id), bought = /^\d+(\.\d+)?$/.test(String(buy?.details?.coins)) ? toUnits(String(buy.details.coins)) : 0n;
  const net = SEND_NETWORKS[SEND_COIN]?.find((n) => n.id === mine.network)?.send ?? String(mine.network);
  const asked = toUnits(Number(mine.amount).toFixed(DEC));
  const { cryptoSendCharge } = await import("./crypto-limits.server");
  const charge = await cryptoSendCharge(SEND_COIN, fromUnits(asked, DEC), net);
  if (charge === null) return mine;
  // Never more than was asked for, and never more than this purchase brought in once the charges are kept back.
  const room = bought - toUnits(charge) - serviceFee(p, fromUnits(asked, DEC));
  const drop = 10n ** BigInt(8 - DEC), amount = ((room < asked ? room : asked) / drop) * drop;
  if (amount <= 0n) return (await set(sb, mine, "sending", { state: "kept", kept_reason: "too_small" })) ?? mine;
  const r = await ask(p.id, "POST", "/transfers/crypto", { customer_id: mine.customer_id, currency: SEND_COIN, amount: fromUnits(amount, DEC), address: mine.address, network: net, idempotency_key: sendKey(mine.id) }).catch(() => null);
  const tx = r?.data?.transaction;
  if (tx?.id) {
    const state = tx.status === "successful" ? "sent" : tx.status === "failed" ? "kept" : "sending";
    return (await set(sb, mine, "sending", { state, send_tx_id: tx.id, sent_amount: String(tx.amount ?? fromUnits(amount, DEC)), ...(state === "kept" ? { kept_reason: "send_failed" } : {}) })) ?? mine;
  }
  // Turned down on the spot: nothing left the wallet, so the dollars stay there for the customer. Anything unclear is asked again later under the same key.
  if (r && refused(r.status)) return (await set(sb, mine, "sending", { state: "kept", kept_reason: String(r.data?.error ?? "refused").slice(0, 60) })) ?? mine;
  // The wallet's own refusal is passed on as a provider error: it too left the dollars where they were. A busy or broken provider is asked again.
  const said = Number(r?.data?.provider_status);
  if (r?.data?.error === "provider_error" && Number.isFinite(said) && said > 0 && said < 500 && said !== 408 && said !== 409 && said !== 429) return (await set(sb, mine, "sending", { state: "kept", kept_reason: "provider_refused" })) ?? mine;
  return mine;
}

/** The customer's sends abroad, newest first; those in flight are moved on while they are being read. */
export async function listSends(sb: any, p: Partner, customerId: string) {
  const { data } = await sb.from("rails_remit_sends").select("*").eq("partner_id", p.id).eq("customer_id", customerId).neq("state", "ended").order("created_at", { ascending: false }).limit(40);
  const rows: any[] = data ?? [];
  const moved = await Promise.all(rows.map((r, i) => (i < 6 && (r.state === "buying" || r.state === "sending") ? advance(sb, r, p).catch(() => r) : r)));
  return moved.filter((r) => r.state !== "ended").map(sendView);
}

/** The customer routes under `/customers/:id/remit/sends`: a price (`…/quote`) and a new send. */
export async function handleRemitSends(req: Request, m: string, seg: string[], p: Partner, c: any, d: RampDeps): Promise<Response> {
  const sb = await d.db();
  if (m !== "POST" || (seg.length !== 4 && !(seg.length === 5 && seg[4] === "quote"))) return d.err(404, "not_found");
  if (c.held_at) return d.err(403, "customer_on_hold");
  if (c.pooled) return d.err(403, "not_allowed");
  if (!/^\d{10}$/.test(String(c.safehaven_account_number ?? ""))) return d.err(409, "verify_first", "Open your bank account first, so there is a balance to send from.");
  if (!c.quidax_user_id) return d.err(409, "customer_has_no_crypto_account");

  if (seg.length === 5) {
    const b = await d.body(req, RemitSendQuoteInput);
    if (b instanceof Response) return b;
    const q = await quote(p, c.id, b.amount, b.network);
    return q.ok ? d.json({ quote: q.quote }) : d.json(q.reply.data ?? { error: "remit_unavailable" }, q.reply.status >= 400 ? q.reply.status : 503);
  }

  const b = await d.body(req, RemitSendInput);
  if (b instanceof Response) return b;
  const wrong = addressProblem(SEND_COIN, b.network, b.address);
  if (wrong) return d.err(422, "bad_address", wrong);
  const mine = () => sb.from("rails_remit_sends").select("*").eq("partner_id", p.id).eq("customer_id", c.id);
  const before = (await mine().eq("key", b.key).maybeSingle()).data;
  if (before) return d.json({ send: sendView(await advance(sb, before, p).catch(() => before)), replayed: true });
  const { count, error: busy } = await sb.from("rails_remit_sends").select("id", { count: "exact", head: true }).eq("partner_id", p.id).eq("customer_id", c.id).in("state", ["buying", "sending"]);
  if (busy) return d.err(503, "remit_unavailable");
  if ((count ?? 0) >= MAX_MOVING) return d.err(429, "too_many_moving", "Wait for one of your sends to finish before starting another.");

  // The send is written down first, so the purchase and the send that follow are tied to it and can never be made twice.
  const { data: row, error } = await sb.from("rails_remit_sends").insert({ partner_id: p.id, customer_id: c.id, key: b.key, coin: SEND_COIN, network: b.network, address: b.address, to_name: b.to ?? null, amount: b.amount, naira: b.naira, rate: b.rate }).select("*").maybeSingle();
  if (error || !row) {
    const again = (await mine().eq("key", b.key).maybeSingle()).data;
    return again ? d.json({ send: sendView(again), replayed: true }) : d.err(503, "remit_unavailable");
  }
  const buy = await ask(p.id, "POST", `/customers/${c.id}/crypto/buy`, { coin: SEND_COIN, amount: b.naira, max_rate: b.rate, idempotency_key: buyKey(row.id) }).catch(() => null);
  const tx = buy?.data?.transaction;
  if (tx?.id) {
    const kept = (await set(sb, row, "buying", { buy_tx_id: tx.id })) ?? row;
    return d.json({ send: sendView(await advance(sb, kept, p).catch(() => kept)) }, 201);
  }
  // Turned down before anything was taken (not enough money, the price moved, a limit): the send is removed and the reason passed on.
  if (buy && refused(buy.status)) {
    await sb.from("rails_remit_sends").delete().eq("id", row.id).eq("state", "buying").is("buy_tx_id", null);
    return d.json(buy.data ?? { error: "remit_unavailable" }, buy.status);
  }
  // A price or limit that could not be read stops the purchase before anything is written or taken: the send is removed and the customer told.
  if (buy && ["fee_rate_unavailable", "crypto_limits_unavailable", "crypto_buy_not_configured"].includes(String(buy.data?.error))) {
    const { data: started, error: unread } = await sb.from("rails_transactions").select("id").eq("partner_id", p.id).eq("idempotency_key", buyKey(row.id)).maybeSingle();
    if (!unread && !started) {
      await sb.from("rails_remit_sends").delete().eq("id", row.id).eq("state", "buying").is("buy_tx_id", null);
      return d.err(503, "crypto_unavailable");
    }
  }
  // No clear answer: the send stays, and the next look finds out from the ledger whether the purchase was ever started.
  return d.json({ send: sendView(row) }, 202);
}

/** The watchdog's pass: sends in flight whose customer is not looking are moved on, least recently looked-at first. */
export async function sweepRemitSends(sb: any, partnerOf: RampDeps["partnerOf"], limit = 20): Promise<{ checked: number; moved: number }> {
  const { data } = await sb.from("rails_remit_sends").select("*").in("state", ["buying", "sending"]).order("updated_at", { ascending: true }).limit(limit);
  let moved = 0;
  const partners = new Map<string, Partner | null>();
  for (const row of (data ?? []) as any[]) {
    if (!partners.has(row.partner_id)) partners.set(row.partner_id, await partnerOf(row.partner_id).catch(() => null));
    const p = partners.get(row.partner_id);
    if (!p) continue;
    const after = await advance(sb, row, p).catch(() => row);
    if (after.state !== row.state || after.send_tx_id !== row.send_tx_id || after.buy_tx_id !== row.buy_tx_id) moved++;
    // Looked at: it goes to the back of the line whether or not it moved.
    else await sb.from("rails_remit_sends").update({ updated_at: now() }).eq("id", row.id).eq("state", row.state);
  }
  return { checked: (data ?? []).length, moved };
}
