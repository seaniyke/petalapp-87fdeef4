/**
 * What a business's own built app may do with Quarter, in one place. A built app can READ its signed-in
 * customer's details with a short-lived view-only pass, and it can ASK for a change; nothing changes until the
 * customer approves it with their PIN on Quarter's own screen. Sign-in, the PIN, cards and identity never pass
 * through a built app. The builder's instructions, the helper file a built app ships with, the server's
 * allow-list and the words on the approval screen are all made from this file.
 */
import { z } from "zod";
import { AkawoCreateInput, SavingsAddInput, SavingsCreateInput } from "./quarter-savings";
import { ThriftCreateInput, ThriftJoinInput } from "./quarter-thrift";

/** How long a view-only pass lasts; the app asks for a new one through the sealed screen after that. */
export const PASS_MINUTES = 15;
/** Reads one pass may make in its life. */
export const PASS_READS = 600;
/** How long the one-time code that hands a sign-in over may take to be used. */
export const ENTRY_SECONDS = 60;
/** How long a proposed change waits for the customer's approval. */
export const PROPOSAL_MINUTES = 10;
/** Proposals one customer may have waiting at once. */
export const OPEN_PROPOSALS = 5;
export const PRACTICE_HOURS = 24;
/** Practice customers one testing business may have alive at once. */
export const PRACTICE_SESSIONS = 200;
/** The PIN of every practice customer. It is said on the practice screens; no real money is behind it. */
export const PRACTICE_PIN = "2580";
/** The sealed address remembers a practice customer with this cookie; the built app never sees it. */
export const PRACTICE_COOKIE = "qb_p";

/** What the business has switched on, which decides what its app is offered. */
export type Offers = { kind: string | null; thrift: boolean; savings: boolean; akawo: boolean; rewards: boolean; cards: boolean; crypto: boolean; dollars: boolean };
const always = () => true;

/** `gives` is the answer as the app is told it (TypeScript, written into the helper file); `takes` the input, when there is one. */
type Read = { says: string; gives: string; takes?: string; when: (o: Offers) => boolean; input?: z.ZodType };
/** Everything a built app may read. Each name is answered for the pass's own customer only. */
export const READS = {
  home: { gives: `{ business: string; practice: boolean; first_name: string | null; username: string | null; level: { level: number; name: string } | null; has_bank: boolean; has_pin: boolean; account: { account_number: string | null; account_name: string | null; bank: string | null; balance: string | null; currency: "ngn" } | null }`, says: "first name, username, level, account number, bank and spendable balance", when: always },
  "activity.list": { gives: `{ lines: Array<{ direction: "credit" | "debit"; amount: string; narration: string; at: string | null; type?: string; reference?: string; balance_after?: string }> | null; more?: boolean }`, takes: `{ page?: number }`, says: "money in and out, newest first, a page at a time ({ page })", when: always, input: z.object({ page: z.number().int().min(0).max(1000).default(0) }).strict() },
  banks: { gives: `Array<{ code: string; name: string }>`, says: "the banks money can be sent to ({ code, name })", when: always },
  "beneficiaries.list": { gives: `{ ok: boolean; items: Array<{ id: string; bank_code: string; bank_name: string; account_number: string; account_name: string; last_sent_at: string }> }`, says: "people this customer has sent money to before", when: always },
  "bills.catalog": { gives: `{ options: Array<{ id: string; name: string; logo: string | null }> }`, takes: `{ kind: "airtime" | "data" | "tv" | "power" }`, says: "who can be paid for airtime, data, tv or power ({ kind })", when: always, input: z.object({ kind: z.enum(["airtime", "data", "tv", "power"]) }).strict() },
  "bills.plans": { gives: `{ plans: Array<{ code: string; name: string; amount: string }> }`, takes: `{ category_id: string }`, says: "the plans one of them sells ({ category_id })", when: always, input: z.object({ category_id: z.string().regex(/^[a-f0-9]{24}$/i) }).strict() },
  "thrift.home": { gives: `{ ok: boolean; groups?: Array<{ id: string; name: string; amount: string; frequency: "daily" | "weekly" | "monthly"; slots: number; status: "open" | "running" | "closed"; order: "joined" | "random"; code: string | null; mine: boolean; starts_on: string | null; fee?: string; members: Array<{ id: string; name: string; position: number | null; me: boolean; owner: boolean }>; rounds: Array<{ round: number; due: string; open: boolean; to: string; yours: boolean; paid: number; state: "yours" | "paid" | "processing" | "due" | "upcoming" }> }> }`, says: "the customer's thrift groups: members, rounds, whose turn, what is due", when: (o) => o.thrift },
  "savings.home": { gives: `{ ok: boolean; locked?: string; paused_cards?: number; goals?: Array<{ id: string; name: string; target: string; saved: string; release_on: string; every: "daily" | "weekly" | "monthly" | null; step: string | null; started_on: string; status: "saving" | "released"; adds: number; kind?: "goal" | "akawo"; keep?: string | null; auto?: boolean; breaking?: boolean; early_fee?: string | null }> }`, says: "the customer's savings goals and daily cards, and what is set aside", when: (o) => o.savings || o.akawo },
  "savings.break_quote": { gives: `{ ok: boolean; saved?: string; fee?: string; get?: string }`, takes: `{ goal: string }`, says: "what opening a goal early would cost ({ goal })", when: (o) => o.savings || o.akawo, input: z.object({ goal: z.string().uuid() }).strict() },
  "rewards.home": { gives: `{ ok: boolean; program?: { cashback: { rules: Array<{ group: string; label: string; mode: string; value: number }>; first_boost: number } | null; streak: { days: number; bonus: string } | null; referral: { you: string; friend: string; min_payment: string } | null; promo: boolean; min_redeem: string }; streak?: { done: number; of: number; paid_today: boolean; bonus: string } | null; balance?: { available: string; waiting: string; moving: string; earned: string; moved: string }; can_move?: boolean; invite?: { code: string; invited: number; joined: number } | null; entries?: Array<{ id: string; kind: string; amount: string; state: string; title: string; at: string }> }`, says: "rewards earned, what can be moved, the invite code, and what the business is giving now (its cashback rules, streak bonus, invite reward and whether a promo code can be entered)", when: (o) => o.rewards },
  "cards.home": { gives: `{ cards: Array<{ id: string; currency: string; brand: string | null; last4: string | null; name: string | null; expiry: string | null; status: string; balance: string | null; linked: boolean }> }`, says: "the customer's cards: last four digits, status and balance, never the full number", when: (o) => o.cards },
  "cards.controls": { gives: `{ ok: boolean; channels?: { atm: boolean; pos: boolean; web: boolean; mobile: boolean }; daily?: string; monthly?: string }`, takes: `{ card_id: string }`, says: "where one naira card works and its own daily and monthly limits, \"\" when it has none ({ card_id })", when: (o) => o.cards, input: z.object({ card_id: z.string().uuid() }).strict() },
  "cards.activity": { gives: `{ items: Array<{ what: string; direction: "debit" | "credit"; amount: string; currency: string; at: string | null; refused: string | null }> | null }`, takes: `{ card_id: string }`, says: "one card's latest payments and money added, with the reason when one was refused ({ card_id })", when: (o) => o.cards, input: z.object({ card_id: z.string().uuid() }).strict() },
  "crypto.home": { gives: `{ open: boolean; wallets: Array<{ coin: string; balance: string }> | null; prices: Array<{ coin: string; buy: string; sell: string; market: string }> }`, says: "the customer's coins and what they are worth", when: (o) => o.crypto },
  "dollars.home": { gives: `{ state: string; balance?: string | null }`, says: "the customer's dollar account", when: (o) => o.dollars },
  "activity.year": { gives: `{ ok: boolean; year?: number; complete?: boolean; payments?: number; money_in?: string; money_out?: string; months?: Array<{ month: string; money_in: string; money_out: string }>; busiest_month?: string | null; top?: { label: string; amount: string; count: number } | null; biggest?: { amount: string; narration: string; at: string | null } | null }`, takes: `{ last_year?: boolean }`, says: "the customer's year in a few figures: money in and out, each month, the busiest month, what most was spent on and the biggest payment ({ last_year? }); complete is false when the year had more payments than were counted", when: always, input: z.object({ last_year: z.boolean().optional() }).strict() },
  proposal: { gives: `{ ok: boolean; id?: string; ask?: string; state?: "pending" | "working" | "done" | "refused" | "unclear" | "cancelled" | "expired"; title?: string; body?: string }`, takes: `{ id: string }`, says: "how a change the app asked for ended ({ id })", when: always, input: z.object({ id: z.string().uuid() }).strict() },
} as const satisfies Record<string, Read>;
export type ReadName = keyof typeof READS;
export const isRead = (v: unknown): v is ReadName => typeof v === "string" && Object.prototype.hasOwnProperty.call(READS, v);

const Naira = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, "an amount in naira");
const Goal = z.object({ goal: z.string().uuid() }).strict();
const Group = z.object({ group: z.string().uuid() }).strict();
const money = (v: unknown) => `₦${Number(v ?? 0).toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const BILL_NAME: Record<string, string> = { airtime: "Airtime", data: "Data", tv: "TV", power: "Electricity" };

export type Line = { label: string; value: string };
export type Summary = { title: string; lines: Line[]; /** Said under the lines when the change costs or locks money. */ note?: string };
/** Facts Quarter looked up itself for the approval screen: the real name behind an account number, a group's own amount. */
export type Facts = Record<string, string>;
type Ask = { says: string; /** The input as the app is told it (TypeScript, written into the helper file). */ takes: string; when: (o: Offers) => boolean; input: z.ZodType; /** Whether money leaves the customer's reach. */ money: boolean; summary: (input: any, facts: Facts) => Summary };

/** Everything a built app may ask for. None of these shapes has a PIN, a code or a card number in it. */
export const ASKS = {
  "transfer.send": {
    takes: `{ bank_code: string; account_number: string; amount: string; narration?: string }`, says: "send money to a bank account ({ bank_code, account_number, amount, narration? })", when: always, money: true,
    input: z.object({ bank_code: z.string().regex(/^\d{3,10}$/), account_number: z.string().regex(/^\d{10}$/, "a 10-digit account number"), amount: Naira, narration: z.string().trim().max(60).optional() }).strict(),
    summary: (i, f) => ({ title: `Send ${money(i.amount)}`, lines: [{ label: "To", value: f["name"] ?? "" }, { label: "Account", value: `${i.account_number}${f["bank"] ? ` · ${f["bank"]}` : ""}` }, ...(f["fee"] ? [{ label: "Fee", value: money(f["fee"]) }] : []), ...(f["total"] ? [{ label: "Total", value: money(f["total"]) }] : [])] }),
  },
  "bills.pay": {
    takes: `{ kind: "airtime" | "data" | "tv" | "power"; category_id: string; amount: string; phone?: string; bundle_code?: string; number?: string; vend_type?: "PREPAID" | "POSTPAID" }`, says: "buy airtime or data, or pay a tv or power bill ({ kind, category_id, amount, phone?, bundle_code?, number?, vend_type? })", when: always, money: true,
    input: z.object({ kind: z.enum(["airtime", "data", "tv", "power"]), category_id: z.string().regex(/^[a-f0-9]{24}$/i), amount: Naira, phone: z.string().regex(/^0\d{10}$/).optional(), bundle_code: z.string().min(1).max(50).optional(), number: z.string().regex(/^[A-Za-z0-9]{5,30}$/).optional(), vend_type: z.enum(["PREPAID", "POSTPAID"]).optional() }).strict(),
    summary: (i) => ({ title: `${BILL_NAME[i.kind] ?? "Bill"} · ${money(i.amount)}`, lines: [{ label: "For", value: String(i.phone ?? i.number ?? "") }] }),
  },
  "thrift.create": {
    takes: `{ name: string; amount: string; frequency: "daily" | "weekly" | "monthly"; slots: number; order?: "joined" | "random" }`, says: "start a thrift group ({ name, amount, frequency, slots, order? })", when: (o) => o.thrift, money: false, input: ThriftCreateInput,
    summary: (i) => ({ title: `Start “${i.name}”`, lines: [{ label: "Each round", value: money(i.amount) }, { label: "How often", value: String(i.frequency) }, { label: "People", value: String(i.slots) }] }),
  },
  "thrift.join": {
    takes: `{ code: string }`, says: "join a thrift group by its code ({ code })", when: (o) => o.thrift, money: false, input: ThriftJoinInput,
    summary: (i) => ({ title: "Join a thrift group", lines: [{ label: "Code", value: String(i.code) }], note: "Once a group starts, nobody joins or leaves until everyone has had their turn." }),
  },
  "thrift.start": {
    takes: `{ group: string }`, says: "start a group the customer made ({ group })", when: (o) => o.thrift, money: false, input: Group,
    summary: (_i, f) => ({ title: `Start “${f["group"] ?? "your group"}”`, lines: f["amount"] ? [{ label: "Each round", value: money(f["amount"]) }] : [], note: "Once it starts, nobody joins or leaves until everyone has had their turn." }),
  },
  "thrift.leave": {
    takes: `{ group: string }`, says: "leave a group that has not started ({ group })", when: (o) => o.thrift, money: false, input: Group,
    summary: (_i, f) => ({ title: `Leave “${f["group"] ?? "this group"}”`, lines: [] }),
  },
  "thrift.pay": {
    takes: `{ group: string; round: number }`, says: "pay a round that is due ({ group, round })", when: (o) => o.thrift, money: true, input: Group.extend({ round: z.number().int().min(1).max(30) }).strict(),
    summary: (i, f) => ({ title: `Pay round ${i.round}${f["amount"] ? ` · ${money(f["amount"])}` : ""}`, lines: [{ label: "Group", value: f["group"] ?? "" }, ...(f["to"] ? [{ label: "Goes to", value: f["to"] }] : [])] }),
  },
  "savings.create": {
    takes: `{ name: string; target: string; release_on: string; every?: "daily" | "weekly" | "monthly" | null; step?: string | null }`, says: "start a savings goal ({ name, target, release_on, every?, step? })", when: (o) => o.savings, money: false, input: SavingsCreateInput,
    summary: (i) => ({ title: `New goal “${i.name}”`, lines: [{ label: "Target", value: money(i.target) }, { label: "Opens on", value: String(i.release_on) }, ...(i.every && i.step ? [{ label: "Plan", value: `${money(i.step)} ${i.every}` }] : [])] }),
  },
  "akawo.create": {
    takes: `{ name?: string; amount: string; days?: number }`, says: "start a daily savings card ({ name?, amount, days? })", when: (o) => o.akawo, money: false, input: AkawoCreateInput,
    summary: (i) => ({ title: `New card “${i.name}”`, lines: [{ label: "Each day", value: money(i.amount) }, { label: "Days", value: String(i.days) }], note: "One day's amount is kept when the card closes." }),
  },
  "savings.add": {
    takes: `{ goal: string; amount: string }`, says: "set money aside in a goal or mark days on a card ({ goal, amount })", when: (o) => o.savings || o.akawo, money: true, input: Goal.extend({ amount: SavingsAddInput.shape.amount }).strict(),
    summary: (i, f) => ({ title: `Set aside ${money(i.amount)}`, lines: [{ label: "In", value: f["goal"] ?? "" }, ...(f["opens"] ? [{ label: "Opens on", value: f["opens"] }] : [])], note: "This money cannot be spent until the day it opens." }),
  },
  "savings.release": {
    takes: `{ goal: string }`, says: "open a goal or close a card on or after its day ({ goal })", when: (o) => o.savings || o.akawo, money: false, input: Goal,
    summary: (_i, f) => ({ title: `Open “${f["goal"] ?? "your goal"}”`, lines: f["saved"] ? [{ label: "Set aside", value: money(f["saved"]) }] : [] }),
  },
  "savings.break": {
    takes: `{ goal: string }`, says: "open a goal before its day for the business's fee ({ goal })", when: (o) => o.savings || o.akawo, money: true, input: Goal,
    summary: (_i, f) => ({ title: `Open “${f["goal"] ?? "your goal"}” early`, lines: [...(f["saved"] ? [{ label: "Set aside", value: money(f["saved"]) }] : []), ...(f["fee"] ? [{ label: "Fee", value: money(f["fee"]) }] : []), ...(f["get"] ? [{ label: "You get", value: money(f["get"]) }] : [])] }),
  },
  "savings.auto": {
    takes: `{ goal: string; on: boolean }`, says: "follow a goal's plan by itself, or stop ({ goal, on })", when: (o) => o.savings || o.akawo, money: true, input: Goal.extend({ on: z.boolean() }).strict(),
    summary: (i, f) => ({ title: i.on ? "Follow my plan for me" : "Stop following my plan", lines: [{ label: "Goal", value: f["goal"] ?? "" }], ...(i.on ? { note: "What the plan says is due will be set aside by itself, once a day." } : {}) }),
  },
  "rewards.move": {
    takes: `Record<string, never>`, says: "move earned rewards into the customer's own balance ({})", when: (o) => o.rewards, money: false, input: z.object({}).strict(),
    summary: () => ({ title: "Move my rewards to my balance", lines: [] }),
  },
  "rewards.promo": {
    takes: `{ code: string }`, says: "use a promo code the customer typed ({ code })", when: (o) => o.rewards, money: false, input: z.object({ code: z.string().trim().min(1).max(40) }).strict(),
    summary: (i) => ({ title: "Use a promo code", lines: [{ label: "Code", value: String(i.code) }] }),
  },
} as const satisfies Record<string, Ask>;
export type AskName = keyof typeof ASKS;
export const isAsk = (v: unknown): v is AskName => typeof v === "string" && Object.prototype.hasOwnProperty.call(ASKS, v);

/** What this business's app is offered: the names only. */
export function catalogueFor(o: Offers): { reads: ReadName[]; asks: AskName[] } {
  return {
    reads: (Object.keys(READS) as ReadName[]).filter((n) => READS[n].when(o)),
    asks: (Object.keys(ASKS) as AskName[]).filter((n) => ASKS[n].when(o)),
  };
}
/** The switches of a business as the catalogue reads them. Parts follow `cleanParts`: nothing saved means everything. */
export function offersOf(p: { product_type?: unknown; thrift?: unknown; savings?: unknown; akawo?: unknown; parts?: unknown } | null | undefined, rewards = false): Offers {
  const parts = Array.isArray(p?.parts) ? (p!.parts as unknown[]).filter((x): x is string => typeof x === "string") : null;
  const shows = (part: string) => parts === null || parts.includes(part);
  return { kind: typeof p?.product_type === "string" ? p.product_type : null, thrift: p?.thrift === true, savings: p?.savings === true, akawo: p?.akawo === true, rewards, cards: shows("cards"), crypto: shows("crypto"), dollars: shows("dollars") };
}

/** The checked input of an ask, or the first thing wrong with it in plain words. */
export function askInput(name: AskName, input: unknown): { ok: true; input: Record<string, unknown> } | { ok: false; message: string } {
  const r = (ASKS[name].input as z.ZodType).safeParse(input ?? {});
  return r.success ? { ok: true, input: r.data as Record<string, unknown> } : { ok: false, message: r.error.issues[0]?.message ?? "Something is missing." };
}
export function readInput(name: ReadName, input: unknown): Record<string, unknown> | null {
  const shape = (READS[name] as Read).input;
  if (!shape) return {};
  const r = shape.safeParse(input ?? {});
  return r.success ? (r.data as Record<string, unknown>) : null;
}
/** The approval screen's words. Values are trimmed, and a line with nothing to say is dropped. */
export function summaryOf(name: AskName, input: Record<string, unknown>, facts: Facts): Summary {
  const s: Summary = (ASKS[name] as Ask).summary(input, facts);
  return { title: s.title.slice(0, 80), lines: s.lines.filter((l) => l.value.trim() !== "").map((l) => ({ label: l.label.slice(0, 24), value: l.value.slice(0, 80) })), ...(s.note ? { note: s.note } : {}) };
}

// ───── Addresses and secrets ─────
export const PASS = /^qv_[A-Za-z0-9]{40}$/, ENTRY = /^qc_[A-Za-z0-9]{40}$/, PROPOSAL = /^qp_[A-Za-z0-9]{40}$/, PRACTICE = /^qt_[A-Za-z0-9]{40}$/;
/** The app's own proof that it asked for the sign-in: the SHA-256 of a secret it keeps, as 64 hex characters. */
export const CHALLENGE = /^[a-f0-9]{64}$/;
export const VERIFIER = /^[A-Za-z0-9_-]{43,128}$/;
/** An https address on one of the business's own product addresses, or nothing. Query and path are kept; the fragment is dropped. */
export function returnAddress(url: unknown, origins: readonly string[]): { url: string; origin: string } | null {
  if (typeof url !== "string" || url.length > 600) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || !origins.includes(u.origin)) return null;
  u.hash = "";
  return { url: u.toString(), origin: u.origin };
}
/** Where the customer lands after the sealed screen: the app's own page with the result in the fragment, which is never sent to a server. */
export const backWith = (returnUrl: string, fragment: Record<string, string>): string => `${returnUrl.split("#")[0]}#${new URLSearchParams(fragment).toString()}`;

// ───── What the builder is told, and the helper a built app ships with ─────
/** Where the signed-in part of a built product lives. The finished-product check signs in and walks everything under it. */
export const APP_PATH = "/app";
/** The helper file's place in a built product. Quarter writes it; the builder only imports it. */
export const HELPER_PATH = "src/lib/quarter.ts";

/** What the customer app is built around, for each kind of product Quarter has an engine for. */
const LEADS: Record<string, string> = {
  thrift: "Build it around the group: what the customer must pay now and to whom, whose turn it is, each group's members in their order and its rounds with their days. Starting a group and joining one by its code are one tap away. The balance, sending money and bills sit beneath.",
  akawo: "Build it around the daily card: a box for every day of the card, the days already marked, today's box ready to mark, and what comes back when the card closes (everything marked, less one day's amount). Starting a new card is one tap away. The balance, sending money and bills sit beneath.",
  savings: "Build it around the customer's goals: each with how far it is towards its target and the day it opens, setting money aside in one tap, and starting a new goal. The balance, sending money and bills sit beneath.",
  wallet: "Build it as an everyday bank: the balance and the account number to copy, sending again to people sent to before, airtime, data, TV and electricity, and the month's money in and out.",
  crypto: "Build it around what the customer's coins are worth today. Buying, selling and receiving coins happen in the secure area (`quarter.secure()`); the app shows the coins, their prices, the naira balance, sending money and bills.",
  remittance: "Build it around the naira account money from abroad is paid into: the balance, what has arrived, sending money on and bills. Making a link for someone abroad happens in the secure area (`quarter.secure()`).",
};

/**
 * Small interactions that make an app feel made rather than assembled. Each is offered only where this product
 * has what it shows, and each is an invitation: the builder uses the ones that suit the business.
 */
function touches(c: { reads: ReadName[]; asks: AskName[] }): string[] {
  const has = (n: ReadName) => c.reads.includes(n);
  return [
    "TOUCHES THAT SUIT A MONEY APP. Use the ones that fit this business, in its own style; none is required, and none may show a figure that was not read:",
    "- Sending money: a keypad of your own for the amount (large digits, no system keyboard), \"Balance after this\" updating as the amount is typed (the balance read from `home` less the amount; say plainly when it would not be enough), and a row of purpose chips such as Family, Rent, School fees or Business that fill the narration (60 characters at most).",
    ...(has("cards.controls") ? ["- A card: a bar showing how much of its monthly limit is used, from `cards.controls` (the limit) and this month's debits in `cards.activity`. With no limit set, show no bar; changing a limit is done in the secure area."] : []),
    ...(has("rewards.home") ? ["- A banner for what the business is giving now, written only from `rewards.home` (its cashback rules, streak and invite reward). Where `program.promo` is true, a box for a promo code that asks `rewards.promo`. Show no banner when nothing is on."] : []),
    "- A year in review from `activity.year`: a few full-screen cards the customer taps through (money in, money out, the busiest month, what most was spent on, the biggest payment). Offer it only when `payments` is above zero, and say \"your latest payments\" instead of \"your year\" when `complete` is false.",
  ];
}

/** The builder's instructions for the signed-in part of a product, for this business's switches. */
export function builderBrief(o: Offers): string {
  const c = catalogueFor(o);
  const lead = o.kind ? LEADS[o.kind] : null;
  return [
    "THE CUSTOMER APP",
    `This product is the public website and the customers' own app, designed as one. Everything a signed-in customer sees lives under ${APP_PATH} (${APP_PATH}, ${APP_PATH}/...), in the same project, with its own navigation made for a phone first. Every "Open an account", "Sign in" or "Get started" button on the website goes to ${APP_PATH}.`,
    lead ?? "There is no ready engine for this kind of product yet. Build the app around what is listed below (the account, sending money, bills) and build nothing pretend for the rest: no screen, button or figure for a feature that is not listed.",
    "The screens are yours to design: layout, navigation, motion, cards, charts, empty states. What makes them work is not yours to write. It comes only from `@/lib/quarter`, a file already in the project that you never edit, replace or copy:",
    `- Start: the ${APP_PATH} layout calls \`await quarter.returned()\` once before anything else. It finishes a sign-in that just came back, and gives \`{ id, result }\` when the customer has just come back from approving a change (result is "done", "refused", "unclear" or "cancelled").`,
    `- Signed out (\`quarter.signedIn()\` is false, or a read throws "signed_out"): ${APP_PATH} shows a welcome screen with one button that calls \`quarter.signIn()\`. New and returning customers use the same button: the account is opened and checked on the secure screen it leads to, and the customer comes back signed in. No email box, password box, code box or PIN box is ever drawn.`,
    "- Read: `await quarter.read(name, input)` answers for the signed-in customer only. Amounts are naira as text (\"1500.00\"); show them with ₦. Show a skeleton while reading and an honest empty state when there is nothing. What this product can read, with the exact shape of each answer (also typed in `@/lib/quarter`):",
    ...c.reads.map((n) => `    ${n}: ${READS[n].says}. Answers ${READS[n].gives}`),
    "- Change: `await quarter.ask(name, input)` takes the customer to the secure approval screen, which shows the real details, takes their PIN and brings them back. Nothing changes until they approve there, so collect what is needed (an amount, a bank and account number, a group's name) in your own form and then ask. When `quarter.returned()` gives a result, read again and say how it went: \"done\" as done, \"unclear\" as being processed, \"refused\" with the words from `quarter.read(\"proposal\", { id })`. What this product can ask for:",
    ...c.asks.map((n) => `    ${n}: ${ASKS[n].says.replace(/ \(\{.*\}\)$/, "")}. Takes ${ASKS[n].takes}`),
    "- Everything else about the account (the PIN, identity checks, cards, and anything not listed above) is opened with `quarter.secure()`, which takes the customer to the secure area. Offer it as one plain entry, such as \"Account and security\".",
    "- Never call the network yourself (no fetch, no other client), never keep anything about the customer in the browser's storage, and never show a balance, a name, a group, a goal or a payment that did not come from `quarter.read`. No sample figures in the app, and no button that does nothing.",
    "- A list shows four lines at a time and pages to the rest. Money on its way is shown as being processed, never as failed.",
    ...touches(c),
  ].join("\n");
}

const readTypes = () => (Object.keys(READS) as ReadName[]).map((n) => `  ${JSON.stringify(n)}: ${READS[n].gives};`).join("\n");
const readInputs = () => (Object.keys(READS) as ReadName[]).flatMap((n) => { const t = (READS[n] as Read).takes; return t ? [`  ${JSON.stringify(n)}: ${t};`] : []; }).join("\n");
const askTypes = () => (Object.keys(ASKS) as AskName[]).map((n) => `  ${JSON.stringify(n)}: ${ASKS[n].takes};`).join("\n");

/**
 * The helper file a built app ships with (`src/lib/quarter.ts`). It is the only code that talks to Quarter: it
 * keeps the view-only pass for this tab only, and it has no way to approve anything. The builder is given it
 * with no addresses; the real ones are written in when the product goes online.
 */
export function helperSource(cfg: { site: string; api: string; sealed: string }): string {
  const api = cfg.api ? `${cfg.api.replace(/\/+$/, "")}/api/public/quarter/app/${cfg.site}` : "";
  return `// Sealed file. Do not edit: the build replaces this file.
const API = ${JSON.stringify(api)};
const SEALED = ${JSON.stringify(cfg.sealed)};
const PASS = "quarter:pass", PROOF = "quarter:proof";
type Pass = { token: string; until: number; practice: boolean };

/** What each read answers with. */
export type QuarterReads = {
${readTypes()}
};
/** What the reads that take something take. */
export type QuarterReadInput = {
${readInputs()}
};
/** What each change needs. Amounts are naira as text, such as "1500" or "1500.50". */
export type QuarterAsks = {
${askTypes()}
};
export type QuarterResult = { id: string; result: "done" | "refused" | "unclear" | "cancelled" | "expired" };

const store = () => window.sessionStorage;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
function pass(): Pass | null {
  try { const p = JSON.parse(store().getItem(PASS) ?? "null") as Pass | null; return p && p.until > Date.now() + 5000 ? p : null; } catch { return null; }
}
async function post(op: string, body: unknown, token?: string): Promise<{ ok: boolean; data: any }> {
  if (!API) throw new Error("unavailable");
  const res = await fetch(\`\${API}/\${op}\`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: \`Bearer \${token}\` } : {}) }, body: JSON.stringify(body) });
  if (res.status === 401) { store().removeItem(PASS); throw new Error("signed_out"); }
  return { ok: res.ok, data: await res.json().catch(() => null) };
}
const here = () => window.location.href.split("#")[0] ?? window.location.origin;
export const quarter = {
  /** Whether a customer is signed in on this tab. */
  signedIn: (): boolean => pass() !== null,
  /** Sends the customer to the secure sign-in (new and returning customers alike) and brings them back here. */
  async signIn(): Promise<void> {
    if (!SEALED) return;
    const proof = b64(crypto.getRandomValues(new Uint8Array(32)));
    store().setItem(PROOF, proof);
    const challenge = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof)));
    const to = new URL(SEALED);
    to.searchParams.set("enter", here()); to.searchParams.set("c", challenge);
    window.location.assign(to.toString());
  },
  /**
   * Call once when the app starts, before anything else. Finishes a sign-in that just came back, and tells what
   * a change the customer was sent to approve came to.
   */
  async returned(): Promise<QuarterResult | null> {
    const f = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = f.get("qcode"), done = f.get("qdone");
    if (!code && !done) return null;
    window.history.replaceState(null, "", here());
    if (code) {
      const proof = store().getItem(PROOF) ?? "";
      store().removeItem(PROOF);
      const r = await post("enter", { code, proof }).catch(() => null);
      if (r?.ok && r.data?.ok) store().setItem(PASS, JSON.stringify({ token: r.data.pass, until: Date.now() + r.data.seconds * 1000, practice: r.data.practice === true }));
      return null;
    }
    const result = f.get("r");
    return { id: String(done), result: result === "done" || result === "refused" || result === "cancelled" || result === "expired" ? result : "unclear" };
  },
  /** Reads something about the signed-in customer. Throws "signed_out" when nobody is signed in, and "unavailable" when it could not be read. */
  async read<K extends keyof QuarterReads>(name: K, input?: K extends keyof QuarterReadInput ? QuarterReadInput[K] : Record<string, never>): Promise<QuarterReads[K]> {
    const p = pass();
    if (!p) throw new Error("signed_out");
    const r = await post("read", { name, input: input ?? {} }, p.token);
    if (!r.ok || r.data === null) throw new Error("unavailable");
    return r.data as QuarterReads[K];
  },
  /** Asks for a change. The customer approves it on the secure screen and is brought back here; an answer comes back only when it could not be started. */
  async ask<K extends keyof QuarterAsks>(name: K, input: QuarterAsks[K]): Promise<{ ok: false; message: string }> {
    const p = pass();
    if (!p) throw new Error("signed_out");
    const r = await post("propose", { name, input, return: here() }, p.token);
    if (!r.ok || !r.data?.ok || typeof r.data.approve !== "string") return { ok: false, message: String(r.data?.message ?? "That could not be started. Nothing was changed.") };
    window.location.assign(r.data.approve);
    return new Promise<never>(() => undefined);
  },
  /** Opens the secure area, where the customer manages everything this app does not, such as cards and identity checks. */
  secure(): void { if (SEALED) window.location.assign(SEALED); },
  /** Forgets this tab's pass. */
  signOut(): void { store().removeItem(PASS); },
};
`;
}

// ───── What a built app wrote, checked against the catalogue ─────
const KIT = /^src\/(integrations|components\/(ui|examples|blocks))\//;
/**
 * What a built product's own code does that it may not, found in what was written. Each finding names the file
 * and says the measure, so a correction can be made. `offers` is what this business has switched on.
 */
export function appProblems(files: Array<{ path: string; content: string }>, o: Offers): string[] {
  const out: string[] = [], c = catalogueFor(o);
  let signIn = false, returned = false, appRoute = false, uses = false;
  for (const f of files) {
    if (!/^src\/.+\.(tsx|ts)$/.test(f.path) || f.path === HELPER_PATH || KIT.test(f.path)) continue;
    const code = f.content.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/g, "$1");
    if (/quarter\.signIn\s*\(/.test(code)) signIn = true;
    if (/quarter\.returned\s*\(/.test(code)) returned = true;
    if (/["'`]\/app(?:\/[^"'`]*)?["'`]/.test(code)) appRoute = true;
    if (/from\s+["']@\/lib\/quarter["']/.test(code)) uses = true;
    for (const m of code.matchAll(/quarter\.(read|ask)\s*(?:<[^>]*>)?\(\s*["'`]([^"'`]+)["'`]/g)) {
      const kind = m[1] === "read" ? "reads" : "asks", name = m[2] ?? "";
      if (!(c[kind] as string[]).includes(name)) out.push(`${f.path}: app: the app ${m[1] === "read" ? "reads" : "asks for"} "${name}", which this product does not have. Use only the names listed for this product, and remove the screen or button that needs it.`);
    }
    if (/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(|\bnew\s+(XMLHttpRequest|WebSocket|EventSource)\b|from\s+["'](axios|@supabase\/supabase-js|@\/integrations\/backend\/[^"']+)["']/.test(code)) out.push(`${f.path}: app: the product calls the network or a database itself. Everything about a customer comes only from \`quarter.read\` and \`quarter.ask\` in @/lib/quarter.`);
    if (/quarter:(pass|proof)|(localStorage|sessionStorage|indexedDB|document\.cookie)[^\n;]{0,120}(balance|account|customer|token|pass)/i.test(code)) out.push(`${f.path}: app: the product keeps something about the customer or the sign-in in the browser's storage. Nothing about a customer is stored; read it again with \`quarter.read\`.`);
  }
  if (!uses || !appRoute) out.push(`src/App.tsx: app: the customers' app is missing. Everything a signed-in customer sees lives under ${APP_PATH} and works through @/lib/quarter.`);
  else {
    if (!signIn) out.push(`src/App.tsx: app: nothing calls \`quarter.signIn()\`. ${APP_PATH} shows a welcome screen with one button that calls it when nobody is signed in.`);
    if (!returned) out.push(`src/App.tsx: app: nothing calls \`quarter.returned()\`. The ${APP_PATH} layout calls it once before anything else, or a customer coming back from signing in or approving is never signed in.`);
  }
  return out.slice(0, 6);
}
