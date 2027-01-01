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

type Read = { says: string; when: (o: Offers) => boolean; input?: z.ZodType };
/** Everything a built app may read. Each name is answered for the pass's own customer only. */
export const READS = {
  home: { says: "first name, username, level, account number, bank and spendable balance", when: always },
  "activity.list": { says: "money in and out, newest first, a page at a time ({ page })", when: always, input: z.object({ page: z.number().int().min(0).max(1000).default(0) }).strict() },
  banks: { says: "the banks money can be sent to ({ code, name })", when: always },
  "beneficiaries.list": { says: "people this customer has sent money to before", when: always },
  "bills.catalog": { says: "who can be paid for airtime, data, tv or power ({ kind })", when: always, input: z.object({ kind: z.enum(["airtime", "data", "tv", "power"]) }).strict() },
  "bills.plans": { says: "the plans one of them sells ({ category_id })", when: always, input: z.object({ category_id: z.string().regex(/^[a-f0-9]{24}$/i) }).strict() },
  "thrift.home": { says: "the customer's thrift groups: members, rounds, whose turn, what is due", when: (o) => o.thrift },
  "savings.home": { says: "the customer's savings goals and daily cards, and what is set aside", when: (o) => o.savings || o.akawo },
  "savings.break_quote": { says: "what opening a goal early would cost ({ goal })", when: (o) => o.savings || o.akawo, input: z.object({ goal: z.string().uuid() }).strict() },
  "rewards.home": { says: "rewards earned, what can be moved, and the invite code", when: (o) => o.rewards },
  "cards.home": { says: "the customer's cards: last four digits, status and balance, never the full number", when: (o) => o.cards },
  "crypto.home": { says: "the customer's coins and what they are worth", when: (o) => o.crypto },
  "dollars.home": { says: "the customer's dollar account", when: (o) => o.dollars },
  proposal: { says: "how a change the app asked for ended ({ id })", when: always, input: z.object({ id: z.string().uuid() }).strict() },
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
type Ask = { says: string; when: (o: Offers) => boolean; input: z.ZodType; /** Whether money leaves the customer's reach. */ money: boolean; summary: (input: any, facts: Facts) => Summary };

/** Everything a built app may ask for. None of these shapes has a PIN, a code or a card number in it. */
export const ASKS = {
  "transfer.send": {
    says: "send money to a bank account ({ bank_code, account_number, amount, narration? })", when: always, money: true,
    input: z.object({ bank_code: z.string().regex(/^\d{3,10}$/), account_number: z.string().regex(/^\d{10}$/, "a 10-digit account number"), amount: Naira, narration: z.string().trim().max(60).optional() }).strict(),
    summary: (i, f) => ({ title: `Send ${money(i.amount)}`, lines: [{ label: "To", value: f["name"] ?? "" }, { label: "Account", value: `${i.account_number}${f["bank"] ? ` · ${f["bank"]}` : ""}` }, ...(f["fee"] ? [{ label: "Fee", value: money(f["fee"]) }] : []), ...(f["total"] ? [{ label: "Total", value: money(f["total"]) }] : [])] }),
  },
  "bills.pay": {
    says: "buy airtime or data, or pay a tv or power bill ({ kind, category_id, amount, phone?, bundle_code?, number?, vend_type? })", when: always, money: true,
    input: z.object({ kind: z.enum(["airtime", "data", "tv", "power"]), category_id: z.string().regex(/^[a-f0-9]{24}$/i), amount: Naira, phone: z.string().regex(/^0\d{10}$/).optional(), bundle_code: z.string().min(1).max(50).optional(), number: z.string().regex(/^[A-Za-z0-9]{5,30}$/).optional(), vend_type: z.enum(["PREPAID", "POSTPAID"]).optional() }).strict(),
    summary: (i) => ({ title: `${BILL_NAME[i.kind] ?? "Bill"} · ${money(i.amount)}`, lines: [{ label: "For", value: String(i.phone ?? i.number ?? "") }] }),
  },
  "thrift.create": {
    says: "start a thrift group ({ name, amount, frequency, slots, order? })", when: (o) => o.thrift, money: false, input: ThriftCreateInput,
    summary: (i) => ({ title: `Start “${i.name}”`, lines: [{ label: "Each round", value: money(i.amount) }, { label: "How often", value: String(i.frequency) }, { label: "People", value: String(i.slots) }] }),
  },
  "thrift.join": {
    says: "join a thrift group by its code ({ code })", when: (o) => o.thrift, money: false, input: ThriftJoinInput,
    summary: (i) => ({ title: "Join a thrift group", lines: [{ label: "Code", value: String(i.code) }], note: "Once a group starts, nobody joins or leaves until everyone has had their turn." }),
  },
  "thrift.start": {
    says: "start a group the customer made ({ group })", when: (o) => o.thrift, money: false, input: Group,
    summary: (_i, f) => ({ title: `Start “${f["group"] ?? "your group"}”`, lines: f["amount"] ? [{ label: "Each round", value: money(f["amount"]) }] : [], note: "Once it starts, nobody joins or leaves until everyone has had their turn." }),
  },
  "thrift.leave": {
    says: "leave a group that has not started ({ group })", when: (o) => o.thrift, money: false, input: Group,
    summary: (_i, f) => ({ title: `Leave “${f["group"] ?? "this group"}”`, lines: [] }),
  },
  "thrift.pay": {
    says: "pay a round that is due ({ group, round })", when: (o) => o.thrift, money: true, input: Group.extend({ round: z.number().int().min(1).max(30) }).strict(),
    summary: (i, f) => ({ title: `Pay round ${i.round}${f["amount"] ? ` · ${money(f["amount"])}` : ""}`, lines: [{ label: "Group", value: f["group"] ?? "" }, ...(f["to"] ? [{ label: "Goes to", value: f["to"] }] : [])] }),
  },
  "savings.create": {
    says: "start a savings goal ({ name, target, release_on, every?, step? })", when: (o) => o.savings, money: false, input: SavingsCreateInput,
    summary: (i) => ({ title: `New goal “${i.name}”`, lines: [{ label: "Target", value: money(i.target) }, { label: "Opens on", value: String(i.release_on) }, ...(i.every && i.step ? [{ label: "Plan", value: `${money(i.step)} ${i.every}` }] : [])] }),
  },
  "akawo.create": {
    says: "start a daily savings card ({ name?, amount, days? })", when: (o) => o.akawo, money: false, input: AkawoCreateInput,
    summary: (i) => ({ title: `New card “${i.name}”`, lines: [{ label: "Each day", value: money(i.amount) }, { label: "Days", value: String(i.days) }], note: "One day's amount is kept when the card closes." }),
  },
  "savings.add": {
    says: "set money aside in a goal or mark days on a card ({ goal, amount })", when: (o) => o.savings || o.akawo, money: true, input: Goal.extend({ amount: SavingsAddInput.shape.amount }).strict(),
    summary: (i, f) => ({ title: `Set aside ${money(i.amount)}`, lines: [{ label: "In", value: f["goal"] ?? "" }, ...(f["opens"] ? [{ label: "Opens on", value: f["opens"] }] : [])], note: "This money cannot be spent until the day it opens." }),
  },
  "savings.release": {
    says: "open a goal or close a card on or after its day ({ goal })", when: (o) => o.savings || o.akawo, money: false, input: Goal,
    summary: (_i, f) => ({ title: `Open “${f["goal"] ?? "your goal"}”`, lines: f["saved"] ? [{ label: "Set aside", value: money(f["saved"]) }] : [] }),
  },
  "savings.break": {
    says: "open a goal before its day for the business's fee ({ goal })", when: (o) => o.savings || o.akawo, money: true, input: Goal,
    summary: (_i, f) => ({ title: `Open “${f["goal"] ?? "your goal"}” early`, lines: [...(f["saved"] ? [{ label: "Set aside", value: money(f["saved"]) }] : []), ...(f["fee"] ? [{ label: "Fee", value: money(f["fee"]) }] : []), ...(f["get"] ? [{ label: "You get", value: money(f["get"]) }] : [])] }),
  },
  "savings.auto": {
    says: "follow a goal's plan by itself, or stop ({ goal, on })", when: (o) => o.savings || o.akawo, money: true, input: Goal.extend({ on: z.boolean() }).strict(),
    summary: (i, f) => ({ title: i.on ? "Follow my plan for me" : "Stop following my plan", lines: [{ label: "Goal", value: f["goal"] ?? "" }], ...(i.on ? { note: "What the plan says is due will be set aside by itself, once a day." } : {}) }),
  },
  "rewards.move": {
    says: "move earned rewards into the customer's own balance ({})", when: (o) => o.rewards, money: false, input: z.object({}).strict(),
    summary: () => ({ title: "Move my rewards to my balance", lines: [] }),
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
/** The builder's instructions for the signed-in part of a product, for this business's switches. */
export function builderBrief(o: Offers): string {
  const c = catalogueFor(o);
  return [
    "THE CUSTOMER APP AND QUARTER",
    "The signed-in screens are yours to design. What makes them work is Quarter's, reached only through `@/lib/quarter` (already in the project; never edit it, never call Quarter any other way).",
    "- Sign in: call `quarter.signIn()`. The customer signs in on Quarter's own screen and comes back signed in. Never draw a sign-in form, a code box or a PIN box.",
    "- Read: `await quarter.read(name, input)` for the signed-in customer only. Draw the answers any way you like.",
    ...c.reads.map((n) => `    ${n}: ${READS[n].says}`),
    "- Change: `await quarter.ask(name, input)` sends the customer to Quarter's own approval screen, which shows the real details and takes the PIN, then brings them back. Nothing changes until they approve there. After `quarter.returned()` gives a result, read again and show it.",
    ...c.asks.map((n) => `    ${n}: ${ASKS[n].says}`),
    "- Anything not listed above does not exist for this product. Build nothing pretend: no sample balances, no made-up history, no button that does nothing.",
    "- Money on its way is shown as being processed, never as failed.",
  ].join("\n");
}

/**
 * The helper file a built app ships with (`src/lib/quarter.ts`). It is the only code that talks to Quarter: it
 * keeps the view-only pass for this tab only, and it has no way to approve anything.
 */
export function helperSource(cfg: { site: string; api: string; sealed: string }): string {
  const api = `${cfg.api.replace(/\/+$/, "")}/api/public/quarter/app/${cfg.site}`;
  return `// Written by Quarter. Do not edit: the build replaces this file.
const API = ${JSON.stringify(api)};
const SEALED = ${JSON.stringify(cfg.sealed)};
const PASS = "quarter:pass", PROOF = "quarter:proof";
type Pass = { token: string; until: number; practice: boolean };
const store = () => window.sessionStorage;
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
function pass(): Pass | null {
  try { const p = JSON.parse(store().getItem(PASS) ?? "null") as Pass | null; return p && p.until > Date.now() + 5000 ? p : null; } catch { return null; }
}
async function post(op: string, body: unknown, token?: string) {
  const res = await fetch(\`\${API}/\${op}\`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: \`Bearer \${token}\` } : {}) }, body: JSON.stringify(body) });
  if (res.status === 401) { store().removeItem(PASS); throw new Error("signed_out"); }
  return res.json();
}
const here = () => window.location.href.split("#")[0] ?? window.location.origin;
export const quarter = {
  /** Whether a customer is signed in on this tab. */
  signedIn: (): boolean => pass() !== null,
  /** True while the business is still testing: practice money only. */
  practice: (): boolean => pass()?.practice === true,
  /** Sends the customer to Quarter's own sign-in and brings them back here. */
  async signIn(): Promise<void> {
    const proof = b64(crypto.getRandomValues(new Uint8Array(32)));
    store().setItem(PROOF, proof);
    const challenge = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(proof)));
    const to = new URL(SEALED);
    to.searchParams.set("enter", here()); to.searchParams.set("c", challenge);
    window.location.assign(to.toString());
  },
  /**
   * Call once when the app starts. Finishes a sign-in that just came back, and tells what a change the customer
   * was sent to approve came to: { id, result: "done" | "refused" | "unclear" | "cancelled" }.
   */
  async returned(): Promise<{ id: string; result: string } | null> {
    const f = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const code = f.get("qcode"), done = f.get("qdone");
    if (!code && !done) return null;
    window.history.replaceState(null, "", here());
    if (code) {
      const proof = store().getItem(PROOF) ?? "";
      store().removeItem(PROOF);
      const r = await post("enter", { code, proof });
      if (r?.ok) store().setItem(PASS, JSON.stringify({ token: r.pass, until: Date.now() + r.seconds * 1000, practice: r.practice === true }));
      return null;
    }
    return { id: String(done), result: f.get("r") ?? "unclear" };
  },
  /** Reads something about the signed-in customer. Throws "signed_out" when there is nobody signed in. */
  async read<T = unknown>(name: string, input: Record<string, unknown> = {}): Promise<T> {
    const p = pass();
    if (!p) throw new Error("signed_out");
    return (await post("read", { name, input }, p.token)) as T;
  },
  /** Asks for a change. The customer approves it on Quarter's own screen and is brought back here. */
  async ask(name: string, input: Record<string, unknown> = {}): Promise<{ ok: false; message: string } | never> {
    const p = pass();
    if (!p) throw new Error("signed_out");
    const r = await post("propose", { name, input, return: here() }, p.token);
    if (!r?.ok || typeof r.approve !== "string") return { ok: false, message: String(r?.message ?? "That could not be started. Nothing was changed.") };
    window.location.assign(r.approve);
    return new Promise<never>(() => undefined);
  },
  /** Forgets this tab's pass. The customer stays signed in on Quarter's own address until they sign out there. */
  signOut(): void { store().removeItem(PASS); },
};
`;
}
