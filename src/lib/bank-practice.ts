/**
 * Practice mode for a business's own app, as pure rules. While a business is still testing, its app answers every
 * screen from this file, in the visitor's own browser: a practice customer, practice money and example prices.
 * Nothing here reaches a bank, a card maker, an exchange or Quarter's own records, and nothing is ever emailed or
 * texted. No address or account number that could receive real money is ever shown.
 */
import type { AppDesign } from "@/lib/quarter-app-design";
import { airtimeAmountAllowed, AIRTIME_MIN_MESSAGE } from "./airtime";
import { HISTORY_PAGE } from "./bank-history";
import { LIST_PAGE } from "./paging";
import { practiceThrift, type Lead, type PracticeThrift } from "./quarter-thrift";
import { practiceSavings, type EarlyPrice, type PracticeGoal } from "./quarter-savings";
import { practiceRemit, practiceRemitSend, type PracticeRemit, type RemitSend } from "./quarter-remit";
import { practiceBeneficiaries, reviewYear, yearReview, type Beneficiary } from "./quarter-neobank";
import { cashbackFor, type Cashback, type PublicProgram, type RewardGroup } from "./quarter-rewards";

export const PRACTICE_CODE = "123456";
export const PRACTICE_START_NGN = 250_000;
export const PRACTICE_TOPUP_NGN = 50_000;
export const PRACTICE_CARD_FEE_NGN = 500;
/** Example prices, in naira for one coin: what a customer pays to buy and gets when selling. */
export const PRACTICE_PRICES: Record<string, { buy: number; sell: number }> = {
  usdt: { buy: 1620, sell: 1580 }, usdc: { buy: 1620, sell: 1580 }, btc: { buy: 162_000_000, sell: 158_000_000 }, eth: { buy: 5_670_000, sell: 5_530_000 },
};
export const PRACTICE_USD_RATE = 1550;
const SEND_FEE: Record<string, number> = { usdt: 1, btc: 0.0001, eth: 0.001 };

export type Rung = { level: number; name: string; unlocks: string[]; limits: { single_transfer: string | null; daily_transfer: string | null; max_balance: string | null; currency: string }; requires: string[] };
/** What the server tells a testing business's page: the real levels and which parts the business switched on. */
export type PracticeSetup = { levels: Rung[]; parts: { cards: boolean; crypto: boolean; dollars: boolean }; /** The business's own reward rules, so its practice app earns the way its real one will. */ rewards?: PublicProgram | null; /** Whether the business offers thrift groups. */ thrift?: boolean; /** Whether the business offers savings goals. */ savings?: boolean; /** Whether the business offers Akawo daily savings cards. */ akawo?: boolean; /** Its own price for opening a goal early; none means goals stay locked until their day. */ savings_early?: EarlyPrice; /** What the business's product is built around; see `leadOf`. */ lead?: Lead | null };

type Line = { direction: "credit" | "debit"; amount: string; narration: string; at: string };
type Card = { id: string; currency: string; brand: string | null; last4: string | null; name: string | null; expiry: string | null; status: string; channels: { atm: boolean; pos: boolean; web: boolean; mobile: boolean }; daily: string; monthly: string };
type Message = { id: string; from: "customer" | "staff"; body: string; created_at: string };
type Reward = { id: string; kind: string; title: string; amount: number; at: string; moved: boolean };
export type PracticeAccount = {
  email: string; first: string; last: string; phone: string; username: string | null; signedIn: boolean;
  pin: string | null; firstPin: boolean; level: number; naira: number; activity: Line[];
  cards: Card[]; cardProfile: boolean;
  crypto: { open: boolean; coins: Record<string, number>; auto: boolean };
  dollars: { state: "none" | "active"; balance: number };
  messages: Message[]; keys: string[];
  quotes: Record<string, { from: string; to: string; give: number; get: number }>;
  /** Practice rewards; absent on accounts made before rewards existed. */
  rewards?: Reward[];
  /** Practice thrift groups; absent on accounts made before thrift existed. */
  thrift?: PracticeThrift[];
  /** Practice savings goals. */
  savings?: PracticeGoal[];
  /** Practice requests for money from abroad. */
  remit?: PracticeRemit[];
  /** Practice sends abroad. */
  remitOut?: RemitSend[];
  /** Practice saved transfer recipients. */
  beneficiaries?: Beneficiary[];
};
export type PracticeState = { v: 1; pending: { email: string; details?: { first: string; last: string; phone: string; username: string | null } } | null; account: PracticeAccount | null };
export const emptyPractice = (): PracticeState => ({ v: 1, pending: null, account: null });

/** A saved practice state read back; anything unexpected starts fresh. */
export function readPractice(raw: string | null): PracticeState {
  if (!raw) return emptyPractice();
  try {
    const s = JSON.parse(raw) as Partial<PracticeState> | null;
    if (!s || s.v !== 1) return emptyPractice();
    const a = s.account;
    if (a && (typeof a.email !== "string" || typeof a.naira !== "number" || !Array.isArray(a.activity) || !Array.isArray(a.cards) || !a.crypto || !a.dollars)) return emptyPractice();
    return { v: 1, pending: null, account: a ?? null };
  } catch { return emptyPractice(); }
}

export type Explained = { title: string; body: string; nothingMoved: boolean; actions: never[] };
const no = (title: string, body: string) => ({ ok: false as const, explained: { title, body, nothingMoved: true, actions: [] } satisfies Explained });
const two = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const cents = (n: number) => Math.round(n * 100) / 100;
const coinText = (n: number, coin: string) => String(Number(n.toFixed(coin === "usdt" || coin === "usdc" ? 2 : 8)));
const num = (v: unknown) => { const n = Number(typeof v === "string" ? v.replace(/,/g, "") : v); return Number.isFinite(n) && n > 0 ? n : 0; };
const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const naira = (n: number) => `₦${n.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** The example fee on a practice bank transfer, by size. */
export function practiceTransferFee(amount: number): number { return amount <= 5_000 ? 10 : amount <= 50_000 ? 25 : 50; }

const BANKS = [["000014", "Access Bank"], ["000016", "First Bank"], ["000013", "GTBank"], ["090267", "Kuda"], ["090405", "Moniepoint"], ["100004", "OPay"], ["000004", "UBA"], ["000015", "Zenith Bank"]] as const;
const NAMES = ["Chidi Eze", "Bisi Adeyemi", "Amina Bello", "Tunde Okoro", "Ngozi Obi", "Emeka Nwosu"];
const CATALOG: Record<string, string[]> = { airtime: ["MTN", "Airtel", "Glo", "9mobile"], data: ["MTN", "Airtel", "Glo", "9mobile"], tv: ["DStv", "GOtv", "StarTimes"], power: ["Ikeja Electric", "Eko Electric", "Abuja Electric", "Ibadan Electric"] };
const PLANS: Record<string, [string, number][]> = {
  data: [["1GB for 1 day", 350], ["2.5GB for 2 days", 600], ["10GB for 30 days", 3500], ["20GB for 30 days", 6000]],
  tv: [["Basic, 1 month", 4400], ["Standard, 1 month", 11000], ["Premium, 1 month", 19000]],
};
const BILL_WORD: Record<string, string> = { airtime: "Airtime", data: "Data", tv: "TV", power: "Electricity" };
const NETWORKS: Record<string, { id: string; label: string }[]> = {
  usdt: [{ id: "trc20", label: "Tron (TRC20)" }, { id: "bep20", label: "BNB Smart Chain (BEP20)" }], usdc: [{ id: "erc20", label: "Ethereum (ERC20)" }],
  btc: [{ id: "btc", label: "Bitcoin" }], eth: [{ id: "erc20", label: "Ethereum (ERC20)" }],
};
const kindOf = (id: string) => id.split(":")[0] ?? "";

export type PracticeCtx = { now: string; id: () => string; setup: PracticeSetup };
type Out = { state: PracticeState; result: unknown };

function rung(setup: PracticeSetup, level: number): Rung | null { return setup.levels.find((l) => l.level === level) ?? null; }

/** The account screen a practice customer sees, in the same shape the real one arrives in. */
export function practiceWallet(a: PracticeAccount, site: { id: string; name: string; color: string | null; on_color: string | null; logo: string | null; design?: AppDesign | null }, setup: PracticeSetup) {
  const now = rung(setup, a.level), next = rung(setup, a.level + 1);
  return {
    partner: { id: site.id, live: false, name: site.name, color: site.color, on_color: site.on_color, logo: site.logo, ...(site.design ? { design: site.design } : {}) },
    first_name: a.first, username: a.username, customer_id: "practice", return_url: null,
    level: now ? { level: now.level, name: now.name, unlocks: now.unlocks, limits: now.limits, next: next ? { level: next.level, name: next.name, requires: next.requires, via: "hosted_session" as const } : null } : null,
    upgrade: { state: next ? ("available" as const) : ("top" as const), verify_url: null },
    // All zeros: an account number nobody can pay real money into.
    account: { account_number: "0000000000", account_name: `${a.first} ${a.last}`.trim(), bank: "Practice account", balance: two(a.naira), currency: "ngn" },
    has_bank: true, activity: a.activity.slice(0, LIST_PAGE),
    ...(setup.parts.cards ? { cards: [] } : {}),
    support: null,
    payments: { has_pin: a.pin !== null, locked_minutes: 0, email_hint: `${a.email}. In practice mode the code is ${PRACTICE_CODE}`, first_pin: a.firstPin },
    insights: [], assistant: false, sections: { crypto: setup.parts.crypto, dollars: setup.parts.dollars }, lead: setup.lead ?? null, signed_in: true, help: { unread: false },
  };
}

function newAccount(p: NonNullable<PracticeState["pending"]>, now: string): PracticeAccount {
  const d = p.details ?? { first: "Ada", last: "Tester", phone: "", username: null };
  return {
    email: p.email, first: d.first, last: d.last, phone: d.phone, username: d.username, signedIn: true, pin: null, firstPin: true, level: 1,
    naira: PRACTICE_START_NGN, activity: [{ direction: "credit", amount: two(PRACTICE_START_NGN), narration: "Practice money", at: now }],
    cards: [], cardProfile: false, crypto: { open: false, coins: {}, auto: false }, dollars: { state: "none", balance: 0 }, messages: [], keys: [], quotes: {},
  };
}

/**
 * One request from a practice screen: the new state and the answer the screen expects. A repeated payment key is
 * answered as done without moving practice money twice, as the real app does.
 */
export function practiceAnswer(s: PracticeState, fn: string, input: Record<string, unknown>, ctx: PracticeCtx): Out {
  const out = (result: unknown, state: PracticeState = s): Out => ({ state, result });
  // ── Signing in and opening an account ──
  if (fn === "signin.request") return out({ ok: true });
  if (fn === "signin.verify") {
    const id = text(input["id"]).toLowerCase();
    if (text(input["code"]) !== PRACTICE_CODE) return out({ ok: false });
    const a = s.account;
    if (a && (a.email === id || (a.username !== null && a.username === id.replace(/^@/, "")))) return out({ ok: true, signup: null }, { ...s, pending: null, account: { ...a, signedIn: true } });
    if (!id.includes("@")) return out({ ok: false });
    return out({ ok: true, signup: `qn_${"practice".padEnd(40, "0")}` }, { ...s, pending: { email: id } });
  }
  if (fn === "signup.details") {
    if (!s.pending) return out({ ok: false, message: "This took a little too long. Start again with your email.", restart: true });
    const d = obj(input["details"]);
    return out({ ok: true }, { ...s, pending: { email: s.pending.email, details: { first: text(d["first_name"], 60), last: text(d["last_name"], 60), phone: text(d["phone"], 11), username: text(d["username"], 20).toLowerCase() || null } } });
  }
  if (fn === "signup.finish") {
    if (!s.pending?.details) return out({ ok: false, message: "This took a little too long. Start again with your email.", restart: true });
    if (text(obj(input["details"])["otp"]) !== PRACTICE_CODE) return out({ ok: false, message: `That code isn't right. In practice mode the code is ${PRACTICE_CODE}.` });
    return out({ ok: true }, { v: 1, pending: null, account: newAccount(s.pending, ctx.now) });
  }
  const a = s.account;
  if (!a || !a.signedIn) return out({ ok: false, expired: true, explained: { title: "Sign in again", body: "Your practice session has ended.", nothingMoved: true, actions: [] } });
  const save = (next: PracticeAccount, result: unknown): Out => ({ state: { ...s, account: next }, result });
  const line = (direction: Line["direction"], amount: number, narration: string): Line => ({ direction, amount: two(amount), narration, at: ctx.now });
  const badPin = input["pin"] !== undefined || /\.(pay|naira|secret|pin|controls_set|close|buy|sell|send|swap|convert)$|^transfer\.send$/.test(fn)
    ? (a.pin === null ? no("Set your PIN first", "Choose your PIN, then try again. Nothing was moved.") : text(input["pin"] ?? obj(input["payment"])["pin"]) !== a.pin ? no("That PIN isn't right", "Check it and try again. Nothing was moved.") : null) : null;
  const key = text(input["key"] ?? obj(input["payment"])["key"], 80);
  const seen = key !== "" && a.keys.includes(key);
  const keyed = (next: PracticeAccount): PracticeAccount => (key ? { ...next, keys: [...next.keys, key].slice(-50) } : next);
  const short = (need: number) => no("Not enough money", `This needs ${naira(need)} and your practice balance is ${naira(a.naira)}. Add practice money from your home screen. Nothing was moved.`);
  const coins = (c: string) => a.crypto.coins[c] ?? 0;
  const withCoin = (c: string, delta: number) => ({ ...a.crypto, coins: { ...a.crypto.coins, [c]: Math.max(0, Number((coins(c) + delta).toFixed(8))) } });
  const prog = ctx.setup.rewards?.on ? ctx.setup.rewards : null, mine = a.rewards ?? [];
  /** Practice cashback: the business's own rules on a pretend payment, as if the business earned 2% of it. */
  const earn = (next: PracticeAccount, group: RewardGroup, amount: number): PracticeAccount => {
    const rule = prog?.cashback?.rules.find((r) => r.group === group);
    if (!prog || !rule) return next;
    const rules = { on: true, rules: { [group]: { mode: rule.mode, value: rule.value } }, first_boost: prog.cashback?.first_boost ?? 1 } as Cashback;
    const got = cashbackFor(rules, { group, amount: Math.round(amount * 100), earned: Math.round(amount * 2), first: !mine.some((r) => r.kind === "cashback"), usedThisMonth: 0, level: a.level, now: Date.parse(ctx.now) });
    return got > 0 ? { ...next, rewards: [{ id: ctx.id(), kind: "cashback", title: `Cashback · ${rule.label}`, amount: got / 100, at: ctx.now, moved: false }, ...mine].slice(0, 60) } : next;
  };

  // ── Thrift groups: the business's own customers' screens, with made-up members ──
  if (fn.startsWith("thrift.")) {
    if (!ctx.setup.thrift) return out({ ok: false });
    if (fn === "thrift.pay" && badPin) return out(badPin);
    const mine = a.thrift ?? [];
    const r = practiceThrift(mine, fn, input, { today: ctx.now.slice(0, 10), id: ctx.id, me: `${a.first} ${a.last.slice(0, 1)}.`.trim(), balance: a.naira });
    const moved = r.debit ? { naira: cents(a.naira - r.debit.amount), activity: [line("debit", r.debit.amount, r.debit.note), ...a.activity] } : r.credit ? { naira: cents(a.naira + r.credit.amount), activity: [line("credit", r.credit.amount, r.credit.note), ...a.activity] } : {};
    // Reading changes nothing, so nothing is saved: a save would look like account activity and be read again.
    if (r.groups === mine && !r.debit && !r.credit) return out(r.result);
    return save({ ...a, ...moved, thrift: r.groups }, r.result);
  }

  // ── Target savings: the same screens, with practice money set aside and given back on the goal's day ──
  if (fn.startsWith("savings.") || fn === "akawo.create") {
    if (!ctx.setup.savings && !ctx.setup.akawo) return out({ ok: false });
    if ((fn === "akawo.create" && !ctx.setup.akawo) || (fn === "savings.create" && !ctx.setup.savings)) return out({ ok: false });
    if ((fn === "savings.add" || fn === "savings.break" || (fn === "savings.auto" && input["on"] === true)) && badPin) return out(badPin);
    // Closing an Akawo card on its day takes the kept day, so it asks the PIN like any payment.
    const mine = a.savings ?? [];
    if (fn === "savings.add" && seen) return out({ ok: true, saved: (mine.find((g) => g.id === input["goal"])?.saved ?? 0).toFixed(2) });
    const r = practiceSavings(mine, fn, input, { today: ctx.now.slice(0, 10), id: ctx.id, balance: a.naira, early: ctx.setup.savings_early ?? null });
    const moved = r.debit ? { naira: cents(a.naira - r.debit.amount), activity: [line("debit", r.debit.amount, r.debit.note), ...a.activity] } : r.credit ? { naira: cents(a.naira + r.credit.amount), activity: [line("credit", r.credit.amount, r.credit.note), ...a.activity] } : {};
    if (r.goals === mine && !r.debit && !r.credit) return out(r.result);
    return save(fn === "savings.add" ? keyed({ ...a, ...moved, savings: r.goals }) : { ...a, ...moved, savings: r.goals }, r.result);
  }

  // ── Money from abroad: the same screens, with no real link or address ──
  if (fn.startsWith("remit.")) {
    // A remittance product has links and sending abroad; a crypto exchange's customers have links to be paid.
    if (ctx.setup.lead !== "remittance" && ctx.setup.lead !== "crypto") return out({ ok: false });
    const mine = a.remit ?? [], gone = a.remitOut ?? [];
    if (fn === "remit.send_quote" || fn === "remit.send") {
      if (ctx.setup.lead !== "remittance") return out({ ok: false });
      if (fn === "remit.send" && badPin) return out(badPin);
      if (fn === "remit.send" && seen) return out({ ok: true, id: gone[0]?.id ?? "", state: "sent" });
      const o = practiceRemitSend(gone, fn, input, { now: ctx.now, id: ctx.id, balance: a.naira });
      if (!o.debit) return out(o.result);
      return save(keyed({ ...a, naira: cents(a.naira - o.debit.amount), activity: [line("debit", o.debit.amount, o.debit.note), ...a.activity], remitOut: o.list }), o.result);
    }
    if (fn === "remit.home") return out({ ok: true, requests: mine, sends: gone, practice: true, can_pay: true });
    const r = practiceRemit(mine, fn, input, { now: ctx.now, id: ctx.id });
    if (r.list === mine && !r.credit) return out(r.result);
    const moved = r.credit ? { naira: cents(a.naira + r.credit.amount), activity: [line("credit", r.credit.amount, r.credit.note), ...a.activity] } : {};
    return save({ ...a, ...moved, remit: r.list }, r.result);
  }

  switch (fn) {
    case "signout": return save({ ...a, signedIn: false }, { ok: true });
    case "topup": return save({ ...a, naira: cents(a.naira + PRACTICE_TOPUP_NGN), activity: [line("credit", PRACTICE_TOPUP_NGN, "Practice money"), ...a.activity] }, { ok: true });
    case "username": { const u = text(input["username"], 20).toLowerCase(); return /^[a-z][a-z0-9_]{2,19}$/.test(u) ? save({ ...a, username: u }, { ok: true }) : out({ ok: false, message: "Use 3 to 20 letters, numbers or underscores, starting with a letter." }); }
    case "upgrade": return rung(ctx.setup, a.level + 1) ? save({ ...a, level: a.level + 1 }, { ok: true }) : out({ ok: false });
    case "pin.code": return out({ ok: true });
    case "pin.first": case "pin.set": {
      if (fn === "pin.set" && text(input["code"]) !== PRACTICE_CODE) return out({ ok: false, message: `That code isn't right. In practice mode the code is ${PRACTICE_CODE}.` });
      const pin = text(input["pin"]);
      return /^\d{4}$/.test(pin) ? save({ ...a, pin, firstPin: false }, { ok: true }) : out({ ok: false, message: "Choose four digits." });
    }
    case "banks": return out(BANKS.map(([code, name]) => ({ code, name })));
    case "transfer.preview": case "transfer.send": {
      const p = obj(input["payment"]), amount = num(p["amount"]), account = text(p["account_number"], 10);
      if (!amount || account.length !== 10) return out(no("Check the details", "Enter a 10 digit account number and an amount. Nothing was sent."));
      const cap = rung(ctx.setup, a.level)?.limits.single_transfer ?? null;
      if (cap !== null && amount > Number(cap)) return out(no("That is above your limit", `Your level sends up to ${naira(Number(cap))} at a time. Upgrade your level under Account to send more. Nothing was sent.`));
      const fee = practiceTransferFee(amount), total = cents(amount + fee);
      const name = NAMES[Number(account.slice(-2)) % NAMES.length] ?? "Chidi Eze";
      if (fn === "transfer.preview") return out(a.naira < total ? short(total) : { ok: true, account_name: name, session_id: "practice", fee: two(fee), total: two(total) });
      if (badPin) return out(badPin);
      if (seen) return out({ ok: true, status: "successful" });
      if (a.naira < total) return out(short(total));
      const code = text(p["bank_code"], 10);
      const bankName = text(p["bank_name"], 80) || BANKS.find(([c]) => c === code)?.[1] || "Bank";
      const acctName = text(p["account_name"], 80) || name;
      const list = a.beneficiaries ?? practiceBeneficiaries(ctx.now);
      const nextBeneficiaries: Beneficiary[] = code
        ? [{ id: ctx.id(), bank_code: code, bank_name: bankName, account_number: account, account_name: acctName, last_sent_at: ctx.now }, ...list.filter((b) => !(b.bank_code === code && b.account_number === account))].slice(0, 20)
        : list;
      return save(keyed(earn({ ...a, naira: cents(a.naira - total), activity: [line("debit", total, `To ${name}`), ...a.activity], beneficiaries: nextBeneficiaries }, "transfers", amount)), { ok: true, status: "successful" });
    }
    case "people.find": case "people.send": {
      const who = text(input["who"], 120).replace(/^@/, ""), amount = num(input["amount"]);
      if (who.length < 3 || /@/.test(who)) return out(no("We couldn't find that person", "Enter their username, phone number or account number. Nothing was sent."));
      const name = NAMES[[...who].reduce((n, ch) => n + ch.charCodeAt(0), 0) % NAMES.length] ?? "Chidi Eze";
      if (fn === "people.find") return out({ ok: true, name, username: /^[a-z][a-z0-9_]{2,19}$/i.test(who) ? who.toLowerCase() : null, fee: "0.00" });
      if (!amount) return out(no("Check the details", "Enter an amount. Nothing was sent."));
      if (badPin) return out(badPin);
      if (seen) return out({ ok: true, status: "successful" });
      if (a.naira < amount) return out(short(amount));
      return save(keyed(earn({ ...a, naira: cents(a.naira - amount), activity: [line("debit", amount, `To ${name}`), ...a.activity] }, "transfers", amount)), { ok: true, status: "successful" });
    }
    case "bills.catalog": { const kind = text(input["kind"]); return out({ options: (CATALOG[kind] ?? []).map((name) => ({ id: `${kind}:${name}`, name, logo: null })) }); }
    case "bills.plans": return out({ plans: (PLANS[kindOf(text(input["category_id"]))] ?? []).map(([name, amount], i) => ({ code: `plan-${i}`, name, amount: String(amount) })) });
    case "bills.check": return out({ ok: true, name: `${a.first} ${a.last}`.trim() });
    case "bills.pay": {
      const amount = num(input["amount"]), kind = text(input["kind"]);
      if (!amount) return out(no("Check the amount", "Nothing was charged."));
      if (badPin) return out(badPin);
      const paid = { ok: true, status: "successful", ...(kind === "power" ? { token: "1234 5678 9012 3456 7890" } : {}) };
      if (seen) return out(paid);
      if (kind === "airtime" && !airtimeAmountAllowed(amount)) return out(no("Check the amount", AIRTIME_MIN_MESSAGE));
      if (a.naira < amount) return out(short(amount));
      return save(keyed(earn({ ...a, naira: cents(a.naira - amount), activity: [line("debit", amount, BILL_WORD[kind] ?? "Bill"), ...a.activity] }, kind === "airtime" ? "airtime" : kind === "data" ? "data" : "bills", amount)), paid);
    }
    // ── Cards ──
    case "cards.home": return out({ cards: a.cards.map((c) => ({ id: c.id, currency: c.currency, brand: c.brand, last4: c.last4, name: c.name, expiry: c.expiry, status: c.status, empty: false, balance: two(a.naira), linked: true })), naira_card_fee: two(PRACTICE_CARD_FEE_NGN), needs_profile: !a.cardProfile, has_bank: true, can_pay: true });
    case "cards.activity": return out({ items: [] });
    case "activity.list": { const p = Math.max(0, Math.floor(Number(input["page"]) || 0)); return out({ lines: a.activity.slice(p * HISTORY_PAGE, (p + 1) * HISTORY_PAGE), more: a.activity.length > (p + 1) * HISTORY_PAGE }); }
    case "activity.year": return out(yearReview(a.activity, reviewYear(input["last_year"] === true, Date.parse(ctx.now)), true));
    case "beneficiaries.list": return out({ ok: true, items: a.beneficiaries ?? practiceBeneficiaries(ctx.now) });
    case "beneficiaries.remove": {
      const id = text(input["id"], 80);
      const list = a.beneficiaries ?? practiceBeneficiaries(ctx.now);
      return save({ ...a, beneficiaries: list.filter((b) => b.id !== id) }, { ok: true });
    }
    case "cards.naira": {
      if (badPin) return out(badPin);
      if (seen || a.cards.some((c) => c.currency === "ngn")) return out({ ok: true });
      if (a.naira < PRACTICE_CARD_FEE_NGN) return out(short(PRACTICE_CARD_FEE_NGN));
      const id = ctx.id(), year = (Number(ctx.now.slice(2, 4)) || 26) + 3;
      const card: Card = { id, currency: "ngn", brand: "Verve", last4: String(1000 + (parseInt(id.replace(/[^0-9a-f]/gi, "").slice(0, 6) || "0", 16) % 9000)), name: `${a.first} ${a.last}`.trim(), expiry: `${ctx.now.slice(5, 7)}/${year}`, status: "active", channels: { atm: true, pos: true, web: true, mobile: true }, daily: "", monthly: "" };
      return save(keyed({ ...a, cardProfile: true, cards: [...a.cards, card], naira: cents(a.naira - PRACTICE_CARD_FEE_NGN), activity: [line("debit", PRACTICE_CARD_FEE_NGN, "Naira card"), ...a.activity] }), { ok: true });
    }
    case "cards.freeze": case "cards.secret": case "cards.pin": case "cards.controls": case "cards.controls_set": case "cards.report": case "cards.close": {
      const card = a.cards.find((c) => c.id === input["card_id"]);
      if (!card) return out(no("We couldn't find that card", "Nothing was changed."));
      const swap = (next: Card) => a.cards.map((c) => (c.id === card.id ? next : c));
      if (fn === "cards.freeze") return save({ ...a, cards: swap({ ...card, status: input["frozen"] === true ? "frozen" : "active" }) }, { ok: true });
      if (fn === "cards.controls") return out({ ok: true, channels: card.channels, daily: card.daily, monthly: card.monthly });
      if (fn === "cards.report") return out({ ok: true });
      if (badPin) return out(badPin);
      // A made-up number that no card maker issues: twelve zeros after the practice prefix.
      if (fn === "cards.secret") return out({ ok: true, kind: "shown", number: `0000000000000000${card.last4 ?? "0000"}`.slice(-16), cvv: "000", expiry: card.expiry, name: card.name, address: null });
      if (fn === "cards.pin") return out({ ok: true });
      if (fn === "cards.close") return save({ ...a, cards: a.cards.filter((c) => c.id !== card.id) }, { ok: true });
      const ch = obj(input["channels"]);
      return save({ ...a, cards: swap({ ...card, channels: { atm: ch["atm"] !== false, pos: ch["pos"] !== false, web: ch["web"] !== false, mobile: ch["mobile"] !== false }, daily: text(input["daily"], 8), monthly: text(input["monthly"], 8) }) }, { ok: true });
    }
    case "cards.topup": return out(no("This card spends from your balance", "There is nothing to add. Nothing was moved."));
    case "cards.dollar_quote": case "cards.dollar": return out(no("Dollar cards are coming soon", "Nothing was charged."));
    // ── Crypto ──
    case "crypto.home": return out({
      open: a.crypto.open, wallets: Object.entries(a.crypto.coins).filter(([, v]) => v > 0).map(([coin, v]) => ({ coin, balance: coinText(v, coin) })),
      prices: Object.entries(PRACTICE_PRICES).map(([coin, p]) => ({ coin, buy: two(p.buy), sell: two(p.sell), market: two((p.buy + p.sell) / 2) })),
      orders: [], sales: [], networks: NETWORKS, exchange_fee_pct: 0, can_pay: true, can_buy: true, can_sell: true,
    });
    case "crypto.open": return save({ ...a, crypto: a.crypto.open ? a.crypto : { ...a.crypto, open: true, coins: { ...a.crypto.coins, usdt: 150 } } }, { ok: true });
    case "crypto.auto": case "crypto.auto_set": {
      const on = fn === "crypto.auto_set" ? input["on"] === true : a.crypto.auto;
      const auto = { on, mine: true, minimum: "1", bank: "Practice account", ending: "0000", own_account: true, has_account: true };
      return fn === "crypto.auto" ? out({ ok: true, auto }) : save({ ...a, crypto: { ...a.crypto, auto: on } }, { ok: true, auto });
    }
    case "crypto.networks": { const list = NETWORKS[text(input["coin"])] ?? []; return out({ ok: true, standard: list[0]?.id ?? null, networks: list.map((n) => ({ id: n.id, name: n.label })) }); }
    // No address is ever made up: a real-looking one could be sent real coins.
    case "crypto.address": return out(no("No address in practice mode", "Your customers get their own address here once you are live. Nothing can be received in practice mode."));
    case "crypto.buy_quote": case "crypto.buy": {
      const coin = text(input["coin"]), price = PRACTICE_PRICES[coin], pay = num(input["amount"]);
      if (!price || pay < 100) return out(no("That amount is too small", "Try ₦100 or more. Nothing was taken."));
      const get = Number((pay / price.buy).toFixed(coin === "usdt" ? 2 : 8));
      if (fn === "crypto.buy_quote") return out(a.naira < pay ? short(pay) : { ok: true, coin, pay: two(pay), rate: two(price.buy), get: coinText(get, coin), exchange_fee: "0" });
      if (badPin) return out(badPin);
      if (seen) return out({ ok: true, status: "successful" });
      if (a.naira < pay) return out(short(pay));
      return save(keyed(earn({ ...a, naira: cents(a.naira - pay), crypto: withCoin(coin, get), activity: [line("debit", pay, `Bought ${coin.toUpperCase()}`), ...a.activity] }, "crypto", pay)), { ok: true, status: "successful" });
    }
    case "crypto.sell_quote": case "crypto.sell": {
      const coin = text(input["coin"]), price = PRACTICE_PRICES[coin], give = num(input["amount"]);
      if (!price || !give) return out(no("Check the amount", "Nothing was sold."));
      const get = cents(give * price.sell);
      const sale = { id: key || "practice", coin, coins: coinText(give, coin), naira: two(get), status: "completed" as const, step: 4, message: null, ending: "0000", at: ctx.now };
      if (fn === "crypto.sell" && seen) return out({ ok: true, sale });
      if (give > coins(coin)) return out(no("You don't have that much", `You have ${coinText(coins(coin), coin)} ${coin.toUpperCase()}. Nothing was sold.`));
      if (fn === "crypto.sell_quote") return out({ ok: true, coin, give: coinText(give, coin), rate: two(price.sell), get: two(get), exchange_fee: "0" });
      if (badPin) return out(badPin);
      return save(keyed(earn({ ...a, naira: cents(a.naira + get), crypto: withCoin(coin, -give), activity: [line("credit", get, `Sold ${coin.toUpperCase()}`), ...a.activity] }, "crypto", get)), { ok: true, sale });
    }
    case "crypto.sale": return out({ ok: false });
    case "crypto.send_check": case "crypto.send": {
      const coin = text(input["coin"]), amount = num(input["amount"]), fee = SEND_FEE[coin] ?? 0;
      if (!PRACTICE_PRICES[coin] || !amount) return out(no("Check the amount", "Nothing was sent."));
      if (fn === "crypto.send" && seen) return out({ ok: true, status: "successful" });
      if (amount + fee > coins(coin)) return out(no("You don't have that much", `You have ${coinText(coins(coin), coin)} ${coin.toUpperCase()} and sending costs ${fee} ${coin.toUpperCase()}. Nothing was sent.`));
      if (fn === "crypto.send_check") return out({ ok: true, fee: String(fee) });
      if (badPin) return out(badPin);
      return save(keyed({ ...a, crypto: withCoin(coin, -(amount + fee)) }), { ok: true, status: "successful" });
    }
    case "crypto.quote": {
      const from = text(input["from"]), to = text(input["to"]), give = num(input["amount"]);
      const fromPrice = from === "ngn" ? 1 : PRACTICE_PRICES[from]?.sell, toPrice = to === "ngn" ? 1 : PRACTICE_PRICES[to]?.buy;
      if (!fromPrice || !toPrice || from === to || !give) return out(no("That swap isn't available", "Choose two different currencies and an amount. Nothing was swapped."));
      const have = from === "ngn" ? a.naira : coins(from);
      if (give > have) return out(no("You don't have that much", "Try a smaller amount. Nothing was swapped."));
      const get = Number(((give * fromPrice) / toPrice).toFixed(to === "ngn" || to === "usdt" ? 2 : 8)), id = ctx.id();
      return save({ ...a, quotes: { [id]: { from, to, give, get } } }, { ok: true, quote_id: id, get: to === "ngn" ? two(get) : coinText(get, to), exchange_fee: "0" });
    }
    case "crypto.swap": {
      const q = a.quotes[text(input["quote_id"], 80)];
      if (badPin) return out(badPin);
      if (seen) return out({ ok: true });
      if (!q) return out(no("That price has passed", "Go back and see the price again. Nothing was swapped."));
      const have = q.from === "ngn" ? a.naira : coins(q.from);
      if (q.give > have) return out(no("You don't have that much", "Nothing was swapped."));
      let next: PracticeAccount = { ...a, quotes: {} };
      next = q.from === "ngn" ? { ...next, naira: cents(next.naira - q.give), activity: [line("debit", q.give, `Bought ${q.to.toUpperCase()}`), ...next.activity] } : { ...next, crypto: withCoin(q.from, -q.give) };
      const held = next.crypto.coins[q.to] ?? 0;
      next = q.to === "ngn" ? { ...next, naira: cents(next.naira + q.get), activity: [line("credit", q.get, `Sold ${q.from.toUpperCase()}`), ...next.activity] } : { ...next, crypto: { ...next.crypto, coins: { ...next.crypto.coins, [q.to]: Number((held + q.get).toFixed(8)) } } };
      return { state: { ...s, account: keyed(next) }, result: { ok: true } };
    }
    // ── Dollars ──
    // No receiving details are made up: a real-looking US account could be sent real dollars.
    case "dollars.home": return out(a.dollars.state === "active" ? { state: "active", can_pay: true, balance: two(a.dollars.balance), details: { name: `${a.first} ${a.last}`.trim(), number: null, bank: null, consent_url: null, routes: [] } } : { state: "none", can_pay: true });
    case "dollars.apply": return save({ ...a, dollars: a.dollars.state === "active" ? a.dollars : { state: "active", balance: 250 } }, { ok: true, url: null });
    case "dollars.quote": case "dollars.convert": {
      const amount = num(input["amount"]);
      if (!amount) return out(no("Check the amount", "Nothing was moved."));
      if (fn === "dollars.convert" && seen) return out({ ok: true, status: "successful" });
      if (amount > a.dollars.balance) return out(no("You don't have that much", `You have $${two(a.dollars.balance)}. Nothing was moved.`));
      const ngn = cents(amount * PRACTICE_USD_RATE);
      if (fn === "dollars.quote") return out({ ok: true, rate: two(PRACTICE_USD_RATE), ngn: two(ngn) });
      if (badPin) return out(badPin);
      return save(keyed({ ...a, naira: cents(a.naira + ngn), dollars: { state: "active", balance: cents(a.dollars.balance - amount) }, activity: [line("credit", ngn, "From dollars"), ...a.activity] }), { ok: true, status: "successful" });
    }
    // ── Rewards ──
    case "rewards.promo": return out(no("Codes work once you are live", "Your customers enter your promo codes here. Nothing was added in practice mode."));
    case "rewards.home": case "rewards.move": {
      if (!prog) return out({ ok: false });
      const available = cents(mine.filter((r) => !r.moved).reduce((n, r) => n + r.amount, 0)), earned = cents(mine.reduce((n, r) => n + r.amount, 0));
      const enough = available > 0 && available >= Number(prog.min_redeem);
      if (fn === "rewards.move") {
        if (!enough) return out(no("Not enough rewards yet", `You can move your rewards once you have ${naira(Number(prog.min_redeem))}. Nothing was moved.`));
        return save({ ...a, naira: cents(a.naira + available), rewards: mine.map((r) => ({ ...r, moved: true })), activity: [line("credit", available, "Rewards"), ...a.activity] }, { ok: true, status: "successful", amount: two(available) });
      }
      return out({
        ok: true, program: prog, balance: { available: two(available), waiting: "0.00", moving: "0.00", earned: two(earned), moved: two(earned - available) }, can_move: enough, moving: null,
        entries: mine.slice(0, 30).map((r) => ({ id: r.id, kind: r.kind, amount: two(r.amount), state: r.moved ? "moved" : "available", title: r.title, at: r.at, available_at: null, reference: null })),
        invite: prog.referral ? { code: "PRACTICE", invited: 0, joined: 0, friends: [] } : null,
      });
    }
    // ── Help ──
    case "support.home": return out({ ok: true, state: a.messages.length ? "open" : null, messages: a.messages });
    case "support.send": {
      const body = text(input["body"], 2000);
      if (!body) return out(no("Write a message first", "Nothing was sent."));
      const messages: Message[] = seen ? a.messages : [...a.messages, { id: ctx.id(), from: "customer", body, created_at: ctx.now }, { id: ctx.id(), from: "staff", body: "This is a practice reply. Once you are live, your own team answers your customers here.", created_at: ctx.now }];
      return save(keyed({ ...a, messages }), { ok: true, state: "open", messages });
    }
    default: return out(no("That isn't part of practice mode", "Nothing was changed."));
  }
}
