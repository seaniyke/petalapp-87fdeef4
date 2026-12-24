/**
 * The crypto autopilot, with I/O (rules in crypto-treasury.ts). Run from the watchdog tick before waiting sales
 * are paid. Every move is claimed in `rails_treasury_moves` before the crypto account is asked for anything (one
 * swap per sale, one top-up in flight), and an answer that is not clear is looked up, never sent again by code.
 */
import {
  MAX_SWAP_TRIES, SWAP_UNCLEAR_MINUTES, SWAP_WINDOW_DAYS, TOPUP_BANK_CODE, TOPUP_REST_MINUTES, TOPUP_UNCLEAR_MINUTES, findSwap, minutesSince, owedOf, payoutState, publicMove,
  quoteNaira, sameOwnAccount, swapReceived, swapRef, swapState, topupAmount, topupRef, worthSwapping,
} from "./crypto-treasury";
import { SELL_COINS, definiteRefusal, findMove, saleStage } from "./crypto-ramp";
import { fromUnits, toUnits } from "./economics";
import { quidax } from "./providers.server";

const KEY = "rails_crypto_autopilot";
const now = () => new Date().toISOString();
const mainAccount = () => process.env["SAFEHAVEN_REVENUE_ACCOUNT"] || null;
export type Autopilot = { on: boolean; since: string; note: string | null };

async function save(sb: any, value: Autopilot, by?: string) {
  await sb.from("system_settings").upsert({ key: KEY, value, description: "Rails: whether sold crypto is swapped to naira and the main account topped up by itself", updated_at: now(), ...(by ? { updated_by: by } : {}) }, { onConflict: "key" });
}
/** Whether the autopilot is on. It starts on the first time it is asked (owner decision 24 Dec 2026), from that moment forward only. */
export async function autopilot(sb: any): Promise<Autopilot> {
  const { data, error } = await sb.from("system_settings").select("value").eq("key", KEY).maybeSingle();
  const v = data?.value;
  if (v && typeof v.since === "string") return { on: v.on === true, since: v.since, note: typeof v.note === "string" ? v.note : null };
  // A setting that could not be read is never taken as "start now": that would move the starting line.
  if (error) return { on: false, since: now(), note: null };
  const first: Autopilot = { on: true, since: now(), note: null };
  await save(sb, first);
  return first;
}
/** Switches the autopilot. Switching it on again starts from now: sales from while it was off stay with the owner. */
export async function setAutopilot(sb: any, on: boolean, by: string): Promise<Autopilot> {
  const cur = await autopilot(sb), next: Autopilot = { on, since: on && !cur.on ? now() : cur.since, note: null };
  await save(sb, next, by);
  return next;
}
/** Keeps the pass's note beside the switch as it is now, so a switch changed during the pass is never written back. */
const remember = async (sb: any, note: string | null) => { const cur = await autopilot(sb); if (cur.on && cur.note !== note) await save(sb, { ...cur, note }); };

async function cryptoBalance(coin: string): Promise<bigint | null> {
  const r = await quidax("GET", `/users/me/wallets/${coin}`);
  const b = r.data?.data?.balance;
  return r.ok && b != null && Number.isFinite(Number(b)) && Number(b) >= 0 ? toUnits(Number(b).toFixed(8)) : null;
}
const patchMove = async (sb: any, m: any, from: string[], patch: Record<string, unknown>) =>
  (await sb.from("rails_treasury_moves").update({ ...patch, updated_at: now() }).eq("id", m.id).in("state", from).select("*").maybeSingle()).data ?? null;

/** Books what the crypto account says about a swap it knows. */
async function settleSwap(sb: any, m: any, s: any) {
  const state = swapState(s), id = s?.id == null ? m.provider_id ?? null : String(s.id), got = swapReceived(s);
  if (state === "done") return patchMove(sb, m, ["claimed", "sent"], { state: "done", provider_id: id, ...(got !== null ? { naira: fromUnits(got, 2) } : {}) });
  if (state === "failed") return patchMove(sb, m, ["claimed", "sent"], { state: "failed", provider_id: id, note: "swap_failed" });
  return patchMove(sb, m, ["claimed", "sent"], { state: "sent", provider_id: id });
}
/** Swaps the coins of one sale for naira at the crypto account. Returns what happened, for the pass's count. */
async function swapSale(sb: any, sale: any, failedBefore: number): Promise<"swapped" | "sent" | "held_for_price" | "skipped"> {
  const coin = String(sale.details?.coin ?? ""), coins = String(sale.details?.coins ?? "");
  if (!(SELL_COINS as readonly string[]).includes(coin) || !/^\d+(\.\d+)?$/.test(coins) || !(Number(coins) > 0)) return "skipped";
  const have = await cryptoBalance(coin);
  if (have === null || have < toUnits(coins)) return "skipped";
  const q = await quidax("POST", "/users/me/swap_quotation", { from_currency: coin, to_currency: "ngn", from_amount: coins });
  const quote = q.ok ? quoteNaira(q.data?.data) : null;
  if (!quote) return "skipped";
  // Never swapped for less than the sale owes: it waits for a better price, or for the owner.
  if (!worthSwapping(quote.naira, owedOf(sale))) return "held_for_price";
  const { data: m, error } = await sb.from("rails_treasury_moves").insert({ kind: "swap", sale_id: sale.id, coin, coins, naira: fromUnits(quote.naira, 2), reference: swapRef(sale.id, failedBefore), quotation_id: quote.id, state: "claimed" }).select("*").single();
  if (error || !m) return "skipped"; // another pass has this sale
  const r = await quidax("POST", `/users/me/swap_quotation/${encodeURIComponent(quote.id)}/confirm`);
  if (r.ok && r.data?.data) return (await settleSwap(sb, m, r.data.data))?.state === "done" ? "swapped" : "sent";
  // A plain refusal swapped nothing. Anything else is looked up on a later pass.
  if (definiteRefusal(r.status)) { await patchMove(sb, m, ["claimed"], { state: "failed", note: "swap_refused" }); return "skipped"; }
  await patchMove(sb, m, ["claimed"], { state: "sent" });
  return "sent";
}
/** Looks again at swaps that were sent without a clear answer. */
async function checkSwaps(sb: any): Promise<void> {
  const { data } = await sb.from("rails_treasury_moves").select("*").eq("kind", "swap").in("state", ["claimed", "sent"]).order("updated_at", { ascending: true }).limit(10);
  let list: unknown = undefined;
  for (const m of data ?? []) {
    const age = minutesSince(m.created_at, Date.now());
    if (m.state === "claimed" && age < 3) continue; // may still be inside the pass that made it
    if (m.provider_id) {
      const r = await quidax("GET", `/users/me/swap_transactions/${encodeURIComponent(String(m.provider_id))}`);
      if (r.ok && r.data?.data) await settleSwap(sb, m, r.data.data);
      continue;
    }
    if (list === undefined) { const r = await quidax("GET", "/users/me/swap_transactions"); list = r.ok ? r.data?.data : null; }
    const hit = m.quotation_id ? findSwap(list, String(m.quotation_id)) : null;
    if (hit) await settleSwap(sb, m, hit);
    // Not finding it is not proof it never happened: after a while only the owner may say.
    else if (age >= SWAP_UNCLEAR_MINUTES) await patchMove(sb, m, ["claimed", "sent"], { state: "unclear" });
  }
}

/** Looks again at the top-up in flight; true while one still is. */
async function checkTopup(sb: any): Promise<boolean> {
  const { data: m, error } = await sb.from("rails_treasury_moves").select("*").eq("kind", "topup").in("state", ["claimed", "sent", "unclear"]).maybeSingle();
  if (error) return true;
  if (!m) return false;
  if (m.state === "unclear") return true; // only the owner's explicit resolution releases this hold
  const age = minutesSince(m.created_at, Date.now());
  if (m.state === "claimed" && age < 3) return true;
  let seen: any = null;
  if (m.provider_id) {
    const r = await quidax("GET", `/users/me/withdraws/${encodeURIComponent(String(m.provider_id))}`);
    seen = r.ok ? r.data?.data ?? null : null;
  } else {
    const r = await quidax("GET", "/users/me/withdraws?currency=ngn");
    seen = r.ok && Array.isArray(r.data?.data) ? r.data.data.find((w: any) => w?.reference === m.reference) ?? null : null;
    if (r.ok && !seen && findMove(r.data?.data, m.reference) === "unknown" && age >= TOPUP_UNCLEAR_MINUTES) { await patchMove(sb, m, ["claimed", "sent"], { state: "unclear" }); return true; }
  }
  if (!seen) return true;
  const state = payoutState(seen), id = seen.id == null ? m.provider_id ?? null : String(seen.id);
  if (state === "done") return !(await patchMove(sb, m, ["claimed", "sent"], { state: "done", provider_id: id }));
  if (state === "failed") return !(await patchMove(sb, m, ["claimed", "sent"], { state: "failed", provider_id: id, note: "payout_failed" }));
  if (id && !m.provider_id) await patchMove(sb, m, ["claimed", "sent"], { state: "sent", provider_id: id });
  return true;
}
/** Moves naira from the crypto account to the main bank account when sales are waiting for it. Returns a note when it could not. */
async function topUp(sb: any, owed: bigint, main: { number: string; name: string | null; balance: bigint }): Promise<{ sent: string | null; note: string | null }> {
  if (owed <= main.balance) return { sent: null, note: null };
  const { data: last } = await sb.from("rails_treasury_moves").select("updated_at").eq("kind", "topup").eq("state", "done").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (last && minutesSince(last.updated_at, Date.now()) < TOPUP_REST_MINUTES) return { sent: null, note: null };
  const held = await cryptoBalance("ngn");
  if (held === null) return { sent: null, note: "crypto_account_unreadable" };
  const amount = topupAmount(owed - main.balance, held);
  if (!amount) return { sent: null, note: "crypto_account_short" };
  // The money may only go to the platform's own main account: the name the crypto account finds must be the bank's own name for it.
  const v = await quidax("POST", "/banks/verify_account", { fund_uid: main.number, fund_uid2: TOPUP_BANK_CODE, currency: "ngn" });
  const name = v.ok ? v.data?.data?.account_name : null;
  if (typeof name !== "string" || !name.trim()) return { sent: null, note: "main_account_not_found" };
  if (!sameOwnAccount(name, main.name)) return { sent: null, note: "main_account_name_differs" };
  const reference = topupRef(Date.now());
  const { data: m, error } = await sb.from("rails_treasury_moves").insert({ kind: "topup", naira: amount, reference, state: "claimed" }).select("*").single();
  if (error || !m) return { sent: null, note: null }; // one is already in flight
  const r = await quidax("POST", "/users/me/withdraws", { currency: "ngn", amount, fund_uid: main.number, fund_uid2: TOPUP_BANK_CODE, reference, narration: "Quarter top up", transaction_note: "Quarter top up" });
  if (r.ok && r.data?.data) {
    const w = r.data.data, fee = (Number(w.fee) || 0) + (Number(w.stamp_duty_fee) || 0);
    // Accepted is not arrived: it is marked done only when the crypto account says so on a later look.
    await patchMove(sb, m, ["claimed"], { state: "sent", provider_id: w.id == null ? null : String(w.id), fee: fee > 0 ? fee.toFixed(2) : "0" });
    return { sent: amount, note: null };
  }
  if (definiteRefusal(r.status)) { await patchMove(sb, m, ["claimed"], { state: "failed", note: "payout_refused" }); return { sent: null, note: "payout_refused" }; }
  await patchMove(sb, m, ["claimed"], { state: "sent" });
  return { sent: amount, note: null };
}

export type TreasurySweep = { on: boolean; swapped: number; held_for_price: number; topped_up: string | null; note: string | null };
/** One pass of the autopilot. Safe to run as often as wanted. */
export async function sweepTreasury(sb: any, readMain: (n: string | null) => Promise<{ number: string; name: string | null; balance: bigint } | null>): Promise<TreasurySweep> {
  const cur = await autopilot(sb);
  // Moves already made are still followed to their end when the autopilot is off.
  await checkSwaps(sb).catch(() => undefined);
  const flying = await checkTopup(sb).catch(() => true);
  if (!cur.on) return { on: false, swapped: 0, held_for_price: 0, topped_up: null, note: null };

  let swapped = 0, heldForPrice = 0;
  const from = new Date(Math.max(Date.parse(cur.since), Date.now() - SWAP_WINDOW_DAYS * 86_400_000)).toISOString();
  const { data: sales } = await sb.from("rails_transactions").select("*").eq("kind", "crypto_sell").in("details->>stage", ["taken", "paying", "paid"]).gte("updated_at", from).order("updated_at", { ascending: false }).limit(60);
  const due = (sales ?? []).filter((tx: any) => tx.status !== "failed" && ["taken", "paying", "paid"].includes(saleStage(tx)) && typeof tx.details?.taken_at === "string" && Date.parse(tx.details.taken_at) > Date.parse(cur.since));
  if (due.length) {
    const { data: moves } = await sb.from("rails_treasury_moves").select("sale_id, state").eq("kind", "swap").in("sale_id", due.map((tx: any) => tx.id));
    let made = 0;
    for (const sale of due.reverse()) {
      if (made >= 5) break;
      const mine = (moves ?? []).filter((m: any) => m.sale_id === sale.id), failed = mine.filter((m: any) => m.state === "failed").length;
      if (mine.some((m: any) => m.state !== "failed") || failed >= MAX_SWAP_TRIES) continue;
      try {
        const out = await swapSale(sb, sale, failed);
        if (out !== "skipped") made++;
        if (out === "swapped") swapped++; else if (out === "held_for_price") heldForPrice++;
      } catch { /* looked at again on the next pass */ }
    }
  }

  let toppedUp: string | null = null, note: string | null = flying ? "topup_unconfirmed" : null;
  if (!flying) {
    // The bank is only asked what the main account holds when a sale is actually waiting for naira.
    const { data: waiting } = await sb.from("rails_transactions").select("amount, details").eq("kind", "crypto_sell").eq("status", "pending").eq("details->>stage", "taken").limit(200);
    const owed = (waiting ?? []).reduce((a: bigint, tx: any) => a + toUnits(String(tx.amount ?? "0")), 0n);
    const main = owed > 0n ? await readMain(mainAccount()).catch(() => null) : null;
    if (main) { const t = await topUp(sb, owed, main).catch(() => ({ sent: null, note: null })); toppedUp = t.sent; note = t.note; }
  }
  if (!note && heldForPrice > 0) note = "waiting_for_price";
  await remember(sb, note).catch(() => undefined);
  return { on: true, swapped, held_for_price: heldForPrice, topped_up: toppedUp, note };
}

/** The autopilot as the owner sees it: whether it is on, what the crypto account holds in naira, and what it did lately. */
export async function treasuryDesk(sb: any) {
  const [cur, held, { data }] = await Promise.all([autopilot(sb), cryptoBalance("ngn").catch(() => null), sb.from("rails_treasury_moves").select("*").order("created_at", { ascending: false }).limit(12)]);
  const t = Date.now(), moves = (data ?? []).map((m: any) => publicMove(m, t));
  return { on: cur.on, since: cur.since, note: cur.on ? cur.note : null, crypto_naira: held === null ? null : fromUnits(held, 2), moves, unclear: moves.filter((m: { state: string }) => m.state === "unclear").length };
}
/** Owner-only: says what really happened to a move the crypto account never answered clearly about. */
export async function resolveMove(sb: any, id: string, happened: boolean): Promise<boolean> {
  const { data } = await sb.from("rails_treasury_moves").update({ state: happened ? "done" : "failed", note: "owner", updated_at: now() }).eq("id", id).eq("state", "unclear").select("id").maybeSingle();
  return Boolean(data);
}
