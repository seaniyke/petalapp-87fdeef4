/**
 * A business's own built app and Quarter: the app may read its signed-in customer's details with a short-lived
 * pass and may ask for a change, but nothing changes until that customer approves it with their PIN on Quarter's
 * sealed screen, and an approved change is carried out at most once.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ASKS, OPEN_PROPOSALS, PRACTICE_PIN, PRACTICE_SESSIONS, READS, askInput, builderBrief, catalogueFor, helperSource, isAsk, isRead, offersOf, returnAddress, summaryOf } from "@/lib/quarter-app-catalogue";
import { decide, enterApp, exchange, propose, proposalView, readFor, sealedAddress, startPractice, type Deps } from "@/server/rails/app-door.server";
import { sha256Hex } from "@/server/rails/providers.server";

const SITE: any = { id: "11111111-1111-4111-8111-111111111111", name: "Queens Savers", status: "active", site_slug: "queens", site_host: null, web_host: null };
const APP = "https://aaaa1111.petal-b8a5ad485e04.pages.dev", SEALED = "https://usequarter.com/bank/queens", URL_ = "https://usequarter.com/x";
const GROUP = "22222222-2222-4222-8222-222222222222";
const hex = async (s: string) => sha256Hex(s);

/** A small stand-in for the database: tables as lists, with the filters this code uses. */
function db() {
  const tables: Record<string, any[]> = {};
  let n = 0;
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: Array<(r: any) => boolean> = [];
    let patch: any = null, adding: any = null, head = false;
    const run = () => {
      if (adding) { const made = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, state: "pending", hits: 0, used_at: null, facts: null, outcome: null, review: false, customer_id: null, practice_id: null, session_id: null, ...adding }; rows.push(made); return { data: [made], error: null }; }
      const f = rows.filter((r) => tests.every((t) => t(r)));
      if (patch) { for (const r of f) Object.assign(r, patch); return { data: f, error: null }; }
      return head ? { data: null, count: f.length, error: null } : { data: f, error: null };
    };
    const one = () => { const r = run(); return { data: (r.data as any[] | null)?.[0] ?? null, error: r.error }; };
    const q: any = {
      select: (_c?: string, o?: { head?: boolean }) => { if (o?.head) head = true; return q; },
      insert: (v: any) => { adding = v; return q; }, update: (v: any) => { patch = v; return q; },
      eq: (c: string, v: any) => { tests.push((r) => r[c] === v); return q; },
      gt: (c: string, v: any) => { tests.push((r) => String(r[c]) > String(v)); return q; },
      is: (c: string, v: any) => { tests.push((r) => (r[c] ?? null) === v); return q; },
      maybeSingle: async () => one(), single: async () => one(),
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  const rpc = async (_fn: string, a: { p_hash: string; p_max: number }) => {
    const row = (tables["rails_app_passes"] ?? []).find((p) => p.token_hash === a.p_hash && p.expires_at > new Date(clock.now).toISOString() && p.hits < a.p_max);
    if (row) row.hits += 1;
    return { data: row ? [row] : [], error: null };
  };
  return { from, rpc, tables };
}

const clock = { now: Date.parse("2027-01-01T12:00:00Z") };
const SESSION = { id: "s-ada", partner_id: SITE.id, customer_id: "c-ada", opened_by: "customer", capabilities: ["account", "payments"], expires_at: "2027-01-01T13:00:00.000Z" };
let sb: ReturnType<typeof db>;
let calls: Array<{ name: string; input: any }>;
let sealedAnswer: (name: string, input: any) => any;
let pinOk = true;
const deps: Deps = {
  now: () => clock.now,
  origins: async () => [APP, "https://petal-b8a5ad485e04.pages.dev"],
  offers: async () => offersOf({ product_type: "thrift", thrift: true, parts: [] }),
  setup: async () => ({ levels: [{ level: 1, name: "Starter", unlocks: [], limits: { single_transfer: "50000", daily_transfer: null, max_balance: null, currency: "ngn" }, requires: [] }], parts: { cards: false, crypto: false, dollars: false }, thrift: true }) as any,
  session: async (_sb, token) => (token === "qs_ada" ? SESSION : token === "qs_bola" ? { ...SESSION, id: "s-bola", customer_id: "c-bola" } : null),
  sealedRun: () => async (name, input) => { calls.push({ name, input }); return sealedAnswer(name, input); },
  passRun: () => async (name, input) => { calls.push({ name: `pass:${name}`, input }); return { ok: true, groups: [] }; },
  home: async () => ({ first_name: "Ada", username: null, customer_id: "c-ada", level: { level: 1, name: "Starter" }, has_bank: true, payments: { has_pin: true, email_hint: "a***@x.com" }, account: { account_number: "0123456789", account_name: "Ada Obi", bank: "Bank", balance: "5000.00" } }),
  checkPin: async () => (pinOk ? { ok: true } : { ok: false, explained: { title: "That PIN isn't right", body: "Nothing was sent.", nothingMoved: true, actions: [] } }),
  signIn: { request: async () => ({ ok: true }), verify: async () => null, details: async () => ({ ok: true }), finish: async () => ({ ok: false, message: "no" }) },
  actRun: () => async () => null,
  pin: { state: async () => ({ has_pin: true, locked_minutes: 0, email_hint: null, first_pin: false }), code: async () => ({ ok: true, email_hint: null }), set: async () => ({ ok: true }) },
  upgrade: async () => ({ url: null, error: "unavailable" }),
};
beforeEach(() => {
  sb = db(); calls = []; pinOk = true; clock.now = Date.parse("2027-01-01T12:00:00Z");
  sb.tables["rails_sessions"] = [{ ...SESSION }];
  sealedAnswer = (name) => name === "transfer.preview" ? { ok: true, account_name: "CHIDI EZE", session_id: "sess-1", fee: "10.00", total: "5010.00" } : name === "banks" ? [{ code: "058", name: "GTBank" }] : name === "thrift.home" ? { ok: true, groups: [{ id: GROUP, name: "Market women", amount: "2000", rounds: [{ round: 1, to: "Bola A." }] }] } : { ok: true, status: "successful" };
});

/** Signs Ada in from the app's side: the sealed screen's code, swapped for a pass. */
async function signedIn(tokens: { session?: string; practice?: string } = { session: "qs_ada" }, site = SITE): Promise<string> {
  const proof = "p".repeat(43);
  const went = await enterApp(sb, site, tokens, { returnUrl: `${APP}/home`, challenge: await hex(proof) }, deps);
  if (went.kind !== "go") throw new Error(`not signed in: ${went.kind}`);
  const code = new URLSearchParams(went.url.split("#")[1]).get("qcode")!;
  const got = await exchange(sb, site, APP, { code, proof }, deps);
  return (got.body as any).pass as string;
}
const TRANSFER = { bank_code: "058", account_number: "0123456789", amount: "5000" };
async function proposed(pass: string, name = "transfer.send", input: Record<string, unknown> = TRANSFER, site = SITE): Promise<string> {
  const r = await propose(sb, site, APP, pass, { name, input, return: `${APP}/send` }, SEALED, deps);
  if (r.status !== 200) throw new Error(JSON.stringify(r));
  return new URL((r.body as any).approve).searchParams.get("approve")!;
}

describe("what a built app is offered", () => {
  it("never takes a PIN, a code, a password or a card number in anything it may ask for", () => {
    for (const [name, ask] of Object.entries(ASKS)) {
      const shape = JSON.stringify((ask.input as any)._def ?? {}) + ask.says;
      expect(/\b(pin|otp|password|cvv|pan|bvn|nin)\b/i.test(shape), name).toBe(false);
      expect(askInput(name as any, { pin: "1234" }).ok, name).toBe(false);
    }
    expect(askInput("transfer.send", { ...TRANSFER, pin: "1234" }).ok).toBe(false);
  });
  it("reads never include a card's full details or anything that changes something", () => {
    for (const name of ["cards.secret", "cards.pin", "transfer.send", "bills.pay", "thrift.pay", "savings.add", "support.send"]) expect(isRead(name), name).toBe(false);
    expect(isAsk("cards.secret")).toBe(false);
    expect(Object.keys(READS).filter((n) => isAsk(n))).toEqual([]);
  });
  it("offers only what the business has switched on, with the foundation always there", () => {
    const thrift = catalogueFor(offersOf({ product_type: "thrift", thrift: true, parts: [] }));
    expect(thrift.asks).toEqual(expect.arrayContaining(["transfer.send", "bills.pay", "thrift.pay"]));
    expect(thrift.asks.some((a) => a.startsWith("savings.") || a === "akawo.create")).toBe(false);
    expect(thrift.reads).not.toContain("cards.home");
    const akawo = catalogueFor(offersOf({ product_type: "akawo", akawo: true }));
    expect(akawo.asks).toEqual(expect.arrayContaining(["akawo.create", "savings.add", "savings.release"]));
    expect(akawo.asks).not.toContain("thrift.pay");
    const brief = builderBrief(offersOf({ product_type: "thrift", thrift: true, parts: [] }));
    expect(brief).toContain("thrift.pay");
    expect(brief).not.toContain("akawo.create");
    expect(brief).toContain("Never draw an email box for signing in, a password box, a code box, a PIN box or an identity number box yourself");
    // How the app is laid out is said in terms that can be measured, for a phone and a computer alike.
    for (const said of ["HOW THE APP IS LAID OUT", "tabular-nums", "at least 44px", "From 1024px wide", "390px wide"]) expect(brief, said).toContain(said);
    // The customer never leaves the app: nothing in the brief sends them to another address.
    expect(brief).toContain("The customer never leaves this app");
    expect(brief).not.toMatch(/secure (approval )?screen|secure area|usequarter\.com/i);
    // The builder is told the exact shape of what it reads, so a screen is never drawn from guessed names.
    expect(brief).toContain("account_number: string | null");
    expect(brief).toContain("Takes { group: string; round: number }");
  });
  it("sends a customer back only to the business's own product address", () => {
    expect(returnAddress(`${APP}/pay?x=1#old`, [APP])).toEqual({ url: `${APP}/pay?x=1`, origin: APP });
    for (const bad of ["https://evil.example/pay", `http://${APP.slice(8)}/`, "javascript:alert(1)", `https://user:pw@${APP.slice(8)}/`, null]) expect(returnAddress(bad, [APP])).toBeNull();
  });
  it("shows the approval screen Quarter's own facts, not the app's words", () => {
    const s = summaryOf("transfer.send", { ...TRANSFER, narration: "To: Your Own Savings" }, { name: "CHIDI EZE", bank: "GTBank", fee: "10.00", total: "5010.00" });
    expect(s.title).toBe("Send ₦5,000.00");
    expect(s.lines).toEqual([{ label: "To", value: "CHIDI EZE" }, { label: "Account", value: "0123456789 · GTBank" }, { label: "Fee", value: "₦10.00" }, { label: "Total", value: "₦5,010.00" }]);
    expect(JSON.stringify(s)).not.toContain("Your Own Savings");
  });
  it("ships a helper that talks only to Quarter and keeps the pass for the tab only", () => {
    const src = helperSource({ site: SITE.id, api: "https://usequarter.com/", sealed: SEALED });
    expect(src).toContain(`https://usequarter.com/api/public/quarter/app/${SITE.id}`);
    expect(src).not.toMatch(/localStorage|document\.cookie|indexedDB/);
    expect([...src.matchAll(/https?:\/\/[^"`\s]+/g)].every((m) => m[0].startsWith("https://usequarter.com/"))).toBe(true);
    // The PIN is only ever handed on by the sealed parts: the helper never keeps one, and what it stores is the pass alone.
    expect([...src.matchAll(/store\(\)\.(setItem|getItem|removeItem)\(([A-Z]+)/g)].every((m) => m[2] === "PASS")).toBe(true);
    // Nothing in it sends the customer to another address.
    expect(src).not.toMatch(/location\.(assign|replace)|location\.href\s*=/);
    for (const name of [...Object.keys(READS), ...Object.keys(ASKS)]) expect(src, name).toContain(`${JSON.stringify(name)}: `);
  });
  it("uses the business's own address for the sealed screen once it is live", () => {
    expect(sealedAddress({ site_slug: "queens", site_host: "app.queens.ng", site_host_status: "active" }, "https://usequarter.com")).toBe("https://app.queens.ng/bank");
    expect(sealedAddress({ site_slug: "queens", site_host: "app.queens.ng", site_host_status: "pending" }, "https://usequarter.com/")).toBe(SEALED);
  });
});

describe("signing in is handed over, never done by the app", () => {
  it("gives a code only to a signed-in customer and only for the business's own address", async () => {
    const c = await hex("p".repeat(43));
    expect(await enterApp(sb, SITE, {}, { returnUrl: `${APP}/`, challenge: c }, deps)).toEqual({ kind: "sign_in" });
    expect(await enterApp(sb, SITE, { session: "qs_ada" }, { returnUrl: "https://evil.example/", challenge: c }, deps)).toEqual({ kind: "refused" });
    expect(await enterApp(sb, SITE, { session: "qs_ada" }, { returnUrl: `${APP}/`, challenge: "nope" }, deps)).toEqual({ kind: "refused" });
    expect(sb.tables["rails_app_entries"] ?? []).toHaveLength(0);
  });
  it("swaps a code for a pass once, only from that address and only with the app's own proof", async () => {
    const proof = "p".repeat(43);
    const code = async () => new URLSearchParams(((await enterApp(sb, SITE, { session: "qs_ada" }, { returnUrl: `${APP}/`, challenge: await hex(proof) }, deps)) as any).url.split("#")[1]).get("qcode")!;
    expect((await exchange(sb, SITE, "https://petal-b8a5ad485e04.pages.dev", { code: await code(), proof }, deps)).status).toBe(401);
    expect((await exchange(sb, SITE, APP, { code: await code(), proof: "q".repeat(43) }, deps)).status).toBe(401);
    const good = await code();
    expect((await exchange(sb, SITE, APP, { code: good, proof }, deps)).status).toBe(200);
    expect((await exchange(sb, SITE, APP, { code: good, proof }, deps)).status).toBe(401);
    const late = await code();
    clock.now += 61_000;
    expect((await exchange(sb, SITE, APP, { code: late, proof }, deps)).status).toBe(401);
    // Codes and passes are kept hashed.
    expect(JSON.stringify(sb.tables)).not.toContain(good);
  });
});

describe("a pass can only read", () => {
  it("answers the catalogue's reads for its own customer, from its own address, while the sign-in lasts", async () => {
    const pass = await signedIn();
    const home = await readFor(sb, SITE, APP, pass, { name: "home" }, URL_, SEALED, deps);
    expect(home.body).toMatchObject({ ok: true, first_name: "Ada", has_pin: true, account: { balance: "5000.00" } });
    expect(JSON.stringify(home.body)).not.toMatch(/c-ada|email_hint/);
    expect((await readFor(sb, SITE, APP, pass, { name: "thrift.home" }, URL_, SEALED, deps)).status).toBe(200);
    expect((await readFor(sb, SITE, "https://evil.example", pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    for (const name of ["cards.secret", "transfer.send", "thrift.pay", "cards.home", "savings.home"]) expect((await readFor(sb, SITE, APP, pass, { name }, URL_, SEALED, deps)).status, name).toBe(404);
    expect(calls.map((c) => c.name)).toEqual(["pass:thrift.home"]);
    // Signing out on the sealed address ends the pass.
    sb.tables["rails_sessions"]![0].expires_at = "2027-01-01T11:00:00.000Z";
    expect((await readFor(sb, SITE, APP, pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    sb.tables["rails_sessions"]![0].expires_at = "2027-01-01T13:00:00.000Z";
    clock.now += 16 * 60_000;
    expect((await readFor(sb, SITE, APP, pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
  });
});

describe("a change is only ever proposed by the app", () => {
  it("writes the proposal down and does nothing else", async () => {
    const pass = await signedIn();
    const r = await propose(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER, return: `${APP}/send` }, SEALED, deps);
    expect(r.status).toBe(200);
    expect((r.body as any).approve).toMatch(/^https:\/\/usequarter\.com\/bank\/queens\?approve=qp_[A-Za-z0-9]{40}$/);
    expect(calls).toEqual([]);
    expect((await propose(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER, return: "https://evil.example/" }, SEALED, deps)).status).toBe(400);
    expect((await propose(sb, SITE, APP, pass, { name: "transfer.send", input: { ...TRANSFER, pin: "1234" }, return: `${APP}/` }, SEALED, deps)).status).toBe(400);
    expect((await propose(sb, SITE, APP, pass, { name: "savings.add", input: {}, return: `${APP}/` }, SEALED, deps)).status).toBe(404);
    for (let i = 1; i < OPEN_PROPOSALS; i++) await proposed(pass);
    expect((await propose(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER, return: `${APP}/` }, SEALED, deps)).status).toBe(429);
  });
  it("shows it only to the customer it belongs to, with the name Quarter looked up", async () => {
    const token = await proposed(await signedIn());
    expect(await proposalView(sb, SITE, {}, token, URL_, SEALED, deps)).toEqual({ state: "sign_in" });
    expect((await proposalView(sb, SITE, { session: "qs_bola" }, token, URL_, SEALED, deps)).state).toBe("gone");
    const view: any = await proposalView(sb, SITE, { session: "qs_ada" }, token, URL_, SEALED, deps);
    expect(view).toMatchObject({ state: "pending", money: true, practice: false, summary: { title: "Send ₦5,000.00", lines: expect.arrayContaining([{ label: "To", value: "CHIDI EZE" }]) } });
    expect(calls.some((c) => c.name === "transfer.send")).toBe(false);
  });
  it("is carried out only with the right PIN, and only once", async () => {
    const token = await proposed(await signedIn());
    await proposalView(sb, SITE, { session: "qs_ada" }, token, URL_, SEALED, deps);
    pinOk = false;
    expect(await decide(sb, SITE, { session: "qs_ada" }, token, { approve: true, pin: "0000" }, URL_, SEALED, deps)).toMatchObject({ ok: false, needs_pin: true });
    expect(await decide(sb, SITE, { session: "qs_ada" }, token, { approve: true }, URL_, SEALED, deps)).toMatchObject({ ok: false, needs_pin: true });
    expect(await decide(sb, SITE, { session: "qs_bola" }, token, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false });
    expect(calls.some((c) => c.name === "transfer.send")).toBe(false);
    expect(sb.tables["rails_app_proposals"]![0].state).toBe("pending");
    pinOk = true;
    const done: any = await decide(sb, SITE, { session: "qs_ada" }, token, { approve: true, pin: "1234" }, URL_, SEALED, deps);
    expect(done).toMatchObject({ ok: true, result: "done" });
    expect(done.back).toMatch(new RegExp(`^${APP}/send#qdone=.+&r=done$`));
    const sent = calls.filter((c) => c.name === "transfer.send");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.input).toMatchObject({ ...TRANSFER, session_id: "sess-1", account_name: "CHIDI EZE", pin: "1234" });
    expect(sent[0]!.input.key).toMatch(/^ap[0-9a-f]{32}$/);
    expect(await decide(sb, SITE, { session: "qs_ada" }, token, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false });
    expect(calls.filter((c) => c.name === "transfer.send")).toHaveLength(1);
    expect((await proposalView(sb, SITE, { session: "qs_ada" }, token, URL_, SEALED, deps)) as any).toMatchObject({ state: "ended", result: "done" });
  });
  it("sends nothing when the account's name is no longer the one the customer saw", async () => {
    const token = await proposed(await signedIn());
    await proposalView(sb, SITE, { session: "qs_ada" }, token, URL_, SEALED, deps);
    sealedAnswer = (name) => (name === "transfer.preview" ? { ok: true, account_name: "SOMEONE ELSE", session_id: "s2", fee: "10.00", total: "5010.00" } : { ok: true });
    expect(await decide(sb, SITE, { session: "qs_ada" }, token, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false, result: "refused" });
    expect(calls.some((c) => c.name === "transfer.send")).toBe(false);
  });
  it("calls a definite refusal refused, and anything unclear is never tried again", async () => {
    const pass = await signedIn();
    const refusedToken = await proposed(pass), unclearToken = await proposed(pass);
    for (const t of [refusedToken, unclearToken]) await proposalView(sb, SITE, { session: "qs_ada" }, t, URL_, SEALED, deps);
    const normal = sealedAnswer;
    sealedAnswer = (name, input) => (name === "transfer.send" ? { ok: false, explained: { title: "Not enough money", body: "Nothing was sent.", nothingMoved: true, actions: [] } } : normal(name, input));
    expect(await decide(sb, SITE, { session: "qs_ada" }, refusedToken, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false, result: "refused", explained: { title: "Not enough money" } });
    sealedAnswer = (name, input) => { if (name === "transfer.send") throw new Error("timeout"); return normal(name, input); };
    expect(await decide(sb, SITE, { session: "qs_ada" }, unclearToken, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false, result: "unclear", explained: { nothingMoved: false } });
    sealedAnswer = normal;
    expect(await decide(sb, SITE, { session: "qs_ada" }, unclearToken, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false, explained: { nothingMoved: false } });
    expect(calls.filter((c) => c.name === "transfer.send")).toHaveLength(2);
  });
  it("lets the customer cancel, and ends by itself after ten minutes", async () => {
    const pass = await signedIn();
    const a = await proposed(pass), b = await proposed(pass);
    await proposalView(sb, SITE, { session: "qs_ada" }, a, URL_, SEALED, deps);
    expect(await decide(sb, SITE, { session: "qs_ada" }, a, { approve: false }, URL_, SEALED, deps)).toMatchObject({ ok: true, result: "cancelled" });
    await proposalView(sb, SITE, { session: "qs_ada" }, b, URL_, SEALED, deps);
    clock.now += 11 * 60_000;
    expect(await decide(sb, SITE, { session: "qs_ada" }, b, { approve: true, pin: "1234" }, URL_, SEALED, deps)).toMatchObject({ ok: false, result: "expired" });
    expect(calls.some((c) => c.name === "transfer.send")).toBe(false);
  });
  it("names a thrift round from Quarter's own record of the group", async () => {
    const token = await proposed(await signedIn(), "thrift.pay", { group: GROUP, round: 1 });
    const view: any = await proposalView(sb, SITE, { session: "qs_ada" }, token, URL_, SEALED, deps);
    expect(view.summary).toMatchObject({ title: "Pay round 1 · ₦2,000.00", lines: [{ label: "Group", value: "Market women" }, { label: "Goes to", value: "Bola A." }] });
    const other = await proposed(await signedIn(), "thrift.pay", { group: "33333333-3333-4333-8333-333333333333", round: 1 });
    expect(await proposalView(sb, SITE, { session: "qs_ada" }, other, URL_, SEALED, deps)).toMatchObject({ state: "ended", result: "refused" });
  });
});

describe("practice mode for a business that is still testing", () => {
  const TESTING = { ...SITE, status: "testing" };
  it("is never offered by a live business, and is capped", async () => {
    expect(await startPractice(sb, SITE, deps)).toBeNull();
    sb.tables["rails_app_practice"] = Array.from({ length: PRACTICE_SESSIONS }, (_, i) => ({ id: `p${i}`, partner_id: SITE.id, review: false, expires_at: "2027-01-02T00:00:00.000Z" }));
    expect(await startPractice(sb, TESTING, deps)).toBeNull();
  });
  it("runs the same steps with practice money and never reaches a real action", async () => {
    expect(await enterApp(sb, TESTING, {}, { returnUrl: `${APP}/`, challenge: await hex("p".repeat(43)) }, deps)).toEqual({ kind: "practice" });
    const made = await startPractice(sb, TESTING, deps);
    const tokens = { practice: made!.token };
    const pass = await signedIn(tokens, TESTING);
    const before: any = (await readFor(sb, TESTING, APP, pass, { name: "home" }, URL_, SEALED, deps)).body;
    expect(before).toMatchObject({ practice: true, first_name: "Ada", account: { account_number: "0000000000", balance: "250000.00" } });
    const token = await proposed(pass, "transfer.send", TRANSFER, TESTING);
    const view: any = await proposalView(sb, TESTING, tokens, token, URL_, SEALED, deps);
    expect(view).toMatchObject({ state: "pending", practice: true });
    expect(await decide(sb, TESTING, tokens, token, { approve: true, pin: "0000" }, URL_, SEALED, deps)).toMatchObject({ ok: false, needs_pin: true });
    expect(await decide(sb, TESTING, tokens, token, { approve: true, pin: PRACTICE_PIN }, URL_, SEALED, deps)).toMatchObject({ ok: true, result: "done" });
    const after: any = (await readFor(sb, TESTING, APP, pass, { name: "home" }, URL_, SEALED, deps)).body;
    expect(Number(after.account.balance)).toBeLessThan(250000 - 5000 + 1);
    expect(calls).toEqual([]);
    // A practice customer is not a customer of a live business.
    expect(await proposalView(sb, SITE, tokens, token, URL_, SEALED, deps)).toMatchObject({ state: "gone" });
  });
});
