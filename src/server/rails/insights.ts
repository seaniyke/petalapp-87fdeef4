/**
 * What the product tells people without being asked, and how it explains a refusal. Pure rules, no I/O: every
 * line is worked out from figures already held, so nothing here can be wrong in the way a guess can.
 */
import { fromUnits, toUnits } from "./economics";

type Limits = { single_transfer: string | null; daily_transfer: string | null; max_balance: string | null };
type Rung = { level: number; name: string; unlocks: readonly string[]; limits: Limits };
export type InsightAction = "upgrade" | "set_pin" | "send" | "airtime";
export type Insight = { id: string; tone: "info" | "warn" | "good"; title: string; body: string; action: InsightAction | null };

const naira = (v: string | bigint) => `₦${fromUnits(typeof v === "bigint" ? v : toUnits(v), 2).replace(/\.00$/, "").replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
const UNLOCK: Record<string, string> = { ngn_card: "a naira card", crypto: "crypto", usd_account: "a dollar account", usd_card: "a dollar card", bank_transfer: "transfers", bill_payments: "bills and airtime", bank_account: "a bank account" };
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** What the next level adds over this one, in words. */
export function nextLevelGain(now: Rung, next: Rung): string {
  const parts: string[] = [];
  if (next.limits.daily_transfer === null) parts.push("send with no daily limit");
  else if (now.limits.daily_transfer === null || toUnits(next.limits.daily_transfer) > toUnits(now.limits.daily_transfer)) parts.push(`send up to ${naira(next.limits.daily_transfer)} a day`);
  const added = next.unlocks.filter((u) => !now.unlocks.includes(u)).map((u) => UNLOCK[u] ?? u);
  if (added.length) parts.push(`get ${list(added)}`);
  if (next.limits.max_balance === null && now.limits.max_balance !== null) parts.push("hold any balance");
  return list(parts);
}

export type CustomerFacts = {
  balance: string | null;
  level: Rung | null;
  next: Rung | null;
  /** Whether the customer can start the next level from this page right now. */
  canUpgrade: boolean;
  sentToday: string;
  month: { transfers: { count: number; total: string }; bills: { count: number; total: string } };
  cards: { currency: string; status: string; frozen_reason?: string | null }[];
  payments: boolean;
  hasPin: boolean;
};

/** The few things worth telling this customer now, most pressing first. Nothing is shown when there is nothing to say. */
export function customerInsights(f: CustomerFacts): Insight[] {
  const out: Insight[] = [];
  const up = f.next && f.level && f.canUpgrade ? nextLevelGain(f.level, f.next) : "";
  if (f.payments && !f.hasPin) out.push({ id: "pin", tone: "info", title: "Set your PIN", body: "Create a 4-digit PIN to send money and buy airtime from here.", action: "set_pin" });
  if (f.cards.some((c) => c.frozen_reason === "zero_balance")) out.push({ id: "card-empty", tone: "warn", title: "Your dollar card is paused", body: "It ran out of money, so it was paused to protect you from decline charges. Load it and it works again." , action: null });

  const daily = f.level?.limits.daily_transfer ?? null;
  if (daily !== null && f.level && toUnits(daily) > 0n) {
    const cap = toUnits(daily), sent = toUnits(f.sentToday);
    if (sent * 100n >= cap * 80n) {
      const left = cap > sent ? cap - sent : 0n;
      out.push({ id: "daily", tone: "warn", title: left > 0n ? `${naira(left)} left to send today` : "You've reached today's limit", body: `Level ${f.level.level} sends up to ${naira(cap)} a day and ${naira(sent)} has gone out.${up ? ` Upgrade to ${up}.` : " It resets at midnight."}`, action: up ? "upgrade" : null });
    }
  }
  const maxBal = f.level?.limits.max_balance ?? null;
  if (maxBal !== null && f.balance !== null && f.level && toUnits(maxBal) > 0n && toUnits(f.balance) * 100n >= toUnits(maxBal) * 80n) {
    out.push({ id: "balance", tone: "warn", title: "Your balance is close to its limit", body: `Level ${f.level.level} holds up to ${naira(maxBal)}. Money sent to you above that can be returned to the sender.${up ? ` Upgrade to ${up}.` : ""}`, action: up ? "upgrade" : null });
  }
  if (up && !out.some((i) => i.action === "upgrade")) out.push({ id: "upgrade", tone: "info", title: `Level ${f.next!.level} is two minutes away`, body: `Verify once to ${up}.`, action: "upgrade" });

  const t = f.month.transfers, b = f.month.bills;
  if (t.count + b.count > 0) {
    const bits = [t.count ? `${naira(t.total)} sent in ${t.count} transfer${t.count === 1 ? "" : "s"}` : "", b.count ? `${naira(b.total)} on airtime and bills` : ""].filter(Boolean);
    out.push({ id: "month", tone: "good", title: "This month so far", body: `${list(bits)}.`, action: null });
  }
  return out.slice(0, 4);
}

export type Explained = { title: string; body: string; nothingMoved: boolean; actions: ({ kind: "send"; amount: string; label: string } | { kind: "upgrade"; label: string } | { kind: "set_pin"; label: string })[] };
type Ctx = { amount?: string; balance?: string | null; fee?: string; level: Rung | null; ladder: Rung[]; sentToday?: string; canUpgrade: boolean };

/**
 * Turns a refused or failed payment into what happened and what to do next. Only a definite refusal says "nothing
 * was sent"; an unclear answer from the bank says so, and tells the customer to look before trying again.
 */
export function explainRefusal(status: number, data: any, c: Ctx): Explained {
  const code = String(data?.error ?? "");
  if (["crypto_below_minimum", "crypto_amount_precision", "crypto_network_unavailable", "crypto_amount_plus_fee", "crypto_limits_unavailable"].includes(code)) return {
    title: code === "crypto_below_minimum" ? "This amount is too small" : code === "crypto_network_unavailable" ? "Choose another network" : code === "crypto_limits_unavailable" ? "We couldn't check this yet" : "Check the crypto amount",
    body: typeof data?.message === "string" ? data.message.slice(0, 240) : "Nothing has been started. Your crypto stays in your wallet.", nothingMoved: true, actions: [],
  };
  const need = typeof data?.required_level === "number" ? c.ladder.find((r) => r.level === data.required_level) ?? null : null;
  const upgrade = need && c.canUpgrade ? [{ kind: "upgrade" as const, label: `Upgrade to level ${need.level}` }] : [];
  const gain = need && c.level ? nextLevelGain(c.level, need) : "";
  if (code === "level_required") return { title: need ? `This needs level ${need.level} (${need.name})` : "This isn't available on your level", body: need ? `You're on level ${c.level?.level ?? 0}. ${c.canUpgrade ? `Verify once to ${gain || "unlock it"}.` : "Go back to the app to upgrade."}` : "Nothing was done.", nothingMoved: true, actions: upgrade };
  if (code === "transfer_limit_exceeded" && c.level?.limits.single_transfer) {
    const cap = c.level.limits.single_transfer;
    return { title: `Level ${c.level.level} sends up to ${naira(cap)} at a time`, body: `You asked to send ${naira(c.amount ?? "0")}. Nothing was sent. You can send ${naira(cap)} now${need ? `, or upgrade to ${gain || `level ${need.level}`}` : ""}.`, nothingMoved: true, actions: [{ kind: "send", amount: fromUnits(toUnits(cap), 2), label: `Send ${naira(cap)} instead` }, ...upgrade] };
  }
  if (code === "daily_limit_exceeded" && c.level?.limits.daily_transfer) {
    const cap = toUnits(c.level.limits.daily_transfer), sent = toUnits(c.sentToday ?? "0"), left = cap > sent ? cap - sent : 0n;
    return { title: left > 0n ? `You have ${naira(left)} left to send today` : "You've reached today's limit", body: `Level ${c.level.level} sends up to ${naira(cap)} a day and ${naira(sent)} has gone out. Nothing was sent.${need ? ` Upgrade to ${gain || `level ${need.level}`}.` : " It resets at midnight."}`, nothingMoved: true, actions: [...(left > 0n ? [{ kind: "send" as const, amount: fromUnits(left, 2), label: `Send ${naira(left)} instead` }] : []), ...upgrade] };
  }
  // Money set aside in savings stays in the account but cannot be spent until it opens.
  if (code === "savings_locked") return { title: "Part of your balance is in savings", body: typeof data?.message === "string" && data.message ? data.message.slice(0, 260) : "What you have set aside in savings can't be spent until it opens. Nothing was sent.", nothingMoved: true, actions: [] };
  if (code === "savings_check_unavailable") return { title: "We couldn't check your savings", body: "Nothing was sent. Please try again in a moment.", nothingMoved: true, actions: [] };
  if (code === "insufficient_funds") {
    const total = toUnits(c.amount ?? "0") + toUnits(c.fee ?? "0");
    return { title: "Not enough money for this", body: `This needs ${naira(total)}${c.fee && toUnits(c.fee) > 0n ? ` (${naira(c.amount ?? "0")} plus a ${naira(c.fee)} fee)` : ""} and you have ${naira(c.balance ?? "0")}. Nothing was sent.`, nothingMoved: true, actions: [] };
  }
  if (code === "customer_has_no_bank_account") return { title: "Your bank account isn't open yet", body: "Add your BVN or NIN in the app first. Nothing was sent.", nothingMoved: true, actions: [] };
  if (code === "approval_required" || code === "partner_inactive") return { title: "Payments aren't open here yet", body: "This business is still being set up. Nothing was sent.", nothingMoved: true, actions: [] };
  if (code === "limit_check_unavailable") return { title: "We couldn't check your limit", body: "Nothing was sent. Please try again in a moment.", nothingMoved: true, actions: [] };
  const said = typeof data?.message === "string" ? data.message.trim().slice(0, 160) : "";
  if (/insufficient/i.test(said)) return { title: "Not enough money for this", body: `You have ${naira(c.balance ?? "0")}. Nothing was sent.`, nothingMoved: true, actions: [] };
  // The bank said no in so many words. A timeout, a clash or "slow down" proves nothing either way.
  if (code === "provider_error" && [400, 401, 403, 404, 422].includes(Number(data?.provider_status))) return { title: "The bank didn't accept this", body: `${said ? `${said}. ` : ""}Nothing was sent.`, nothingMoved: true, actions: [] };
  if (code !== "provider_error" && status >= 400 && status < 500 && status !== 408 && status !== 409 && status !== 429) return { title: "This couldn't be done", body: "Check the details and try again. Nothing was sent.", nothingMoved: true, actions: [] };
  return { title: "We couldn't confirm this payment", body: "The bank didn't answer clearly. Check your recent activity before trying again, so it isn't sent twice.", nothingMoved: false, actions: [] };
}

export type PartnerFacts = {
  /** Working with real customers and money. A business still testing has its steps on Home instead. */
  live: boolean;
  /** Whether its customers get crypto at all. */
  crypto: boolean;
  levels: Record<number, number>;
  week: { kind: string; currency: string; partner_share: string; count: number }[];
  lastWeek: { kind: string; currency: string; partner_share: string; count: number }[];
  pendingChecks: number;
  exchangeFeeBps: number;
  exchangeFeeCapBps: number;
  hasSite: boolean;
  hasPayoutAccount: boolean;
  availableNgn: string;
};
const KIND: Record<string, string> = { bank_transfer: "transfers", vas_airtime: "airtime", vas_data: "data", vas_cable_tv: "TV subscriptions", vas_utility: "electricity", conversion: "crypto swaps", card_issuance: "cards", card_topup: "card top-ups", card_withdrawal: "card withdrawals" };

/** What a business should know about its own numbers this week, with the one thing to do about each. */
export function partnerInsights(f: PartnerFacts): { id: string; title: string; body: string }[] {
  const out: { id: string; title: string; body: string }[] = [];
  if (!f.live) return out;
  const sum = (rows: PartnerFacts["week"]) => rows.filter((r) => r.currency === "ngn").reduce((a, r) => a + toUnits(r.partner_share), 0n);
  const now = sum(f.week), before = sum(f.lastWeek);
  if (now > 0n || before > 0n) {
    const best = [...f.week].filter((r) => r.currency === "ngn" && toUnits(r.partner_share) > 0n).sort((a, b) => (toUnits(b.partner_share) > toUnits(a.partner_share) ? 1 : -1))[0];
    const change = before > 0n ? Number(((now - before) * 100n) / before) : null;
    out.push({ id: "earnings", title: `You earned ${naira(now)} in the last 7 days`, body: `${change === null ? "That's your first week with earnings." : change === 0 ? "The same as the week before." : `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than the week before.`}${best ? ` Most came from ${KIND[best.kind] ?? best.kind}.` : ""}` });
  }
  const one = f.levels[1] ?? 0, total = Object.values(f.levels).reduce((a, n) => a + n, 0);
  if (one > 0) out.push({ id: "level1", title: `${one} of your ${total} customers are still on level 1`, body: "They can't get cards or crypto yet, and they send less each day. Open each one their account page from Customers and they can upgrade in about two minutes." });
  if (f.pendingChecks > 0) out.push({ id: "checks", title: `${f.pendingChecks} identity check${f.pendingChecks === 1 ? " was" : "s were"} started and not finished`, body: "These customers began an upgrade and stopped. A reminder from you usually brings them back." });
  const swaps = f.week.find((r) => r.kind === "conversion");
  if (f.crypto && f.exchangeFeeBps === 0 && f.exchangeFeeCapBps > 0) out.push({ id: "exchange-fee", title: "You aren't charging an exchange fee on crypto", body: `Quarter takes no fee on swaps, so anything you add is yours: up to ${f.exchangeFeeCapBps / 100}%.${swaps ? ` Your customers made ${swaps.count} swap${swaps.count === 1 ? "" : "s"} this week.` : ""} Set it in Set up, under Prices.` });
  if (!f.hasSite) out.push({ id: "site", title: "Give your customers their own banking address", body: "Pick a name in Set up and your customers can sign in, send money and buy airtime on a page with your name and colour, with no app to build." });
  if (toUnits(f.availableNgn) > 0n && !f.hasPayoutAccount) out.push({ id: "payout", title: `${naira(f.availableNgn)} is waiting for a bank account`, body: "Add the account your earnings should be paid into, in Money, under Cash out." });
  return out.slice(0, 5);
}
