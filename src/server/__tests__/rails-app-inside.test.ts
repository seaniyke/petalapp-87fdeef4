/**
 * A built app whose customer never leaves it: signing in, opening an account, the PIN and approving a change all
 * happen on Quarter's own parts inside the app. The rules are the ones the sealed screen has: an emailed code to
 * sign in, the PIN before every change, Quarter's own look-up of what is approved, a change carried out at most
 * once, and nothing for a pass that is not the customer's own at the app's own address.
 */
import { beforeEach, describe, expect, it } from "vitest";
import ts from "typescript";
import path from "node:path";
import { DIRECT_PASS_MINUTES, HELPER_PATH, KIT_PATH, PRACTICE_PIN, PREPARES_PER_WINDOW, isSealedPath, offersOf } from "@/lib/quarter-app-catalogue";
import { PRACTICE_CODE } from "@/lib/bank-practice";
import { approve, levelOp, pinOp, prepare, readFor, reviewPass, signInStart, signInVerify, signOut, signupDetails, signupFinish, type Deps } from "@/server/rails/app-door.server";
import { kitSource, sealedFiles } from "@/server/rails/app-kit";

const SITE: any = { id: "11111111-1111-4111-8111-111111111111", name: "Queens Savers", status: "active", site_slug: "queens", site_host: null, web_host: null };
const TESTING = { ...SITE, status: "testing" };
const APP = "https://aaaa1111.petal-b8a5ad485e04.pages.dev", LOCAL = "http://127.0.0.1:4173", SEALED = "https://usequarter.com/bank/queens", URL_ = "https://usequarter.com/x", MAIL = "https://usequarter.com";
const TRANSFER = { bank_code: "058", account_number: "0123456789", amount: "5000" };
const clock = { now: Date.parse("2027-01-01T12:00:00Z") };

/** A small stand-in for the database: tables as lists, with the filters this code uses. */
function db() {
  const tables: Record<string, any[]> = {};
  let n = 0;
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: Array<(r: any) => boolean> = [];
    let patch: any = null, adding: any = null, head = false;
    const run = () => {
      if (adding) { const made = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, created_at: new Date(clock.now).toISOString(), state: "pending", hits: 0, used_at: null, facts: null, outcome: null, review: false, customer_id: null, practice_id: null, session_id: null, ...adding }; rows.push(made); return { data: [made], error: null }; }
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

const ADA = { id: "s-ada", partner_id: SITE.id, customer_id: "c-ada", opened_by: "customer", capabilities: ["account", "payments", "identity"], expires_at: "2027-01-01T12:40:00.000Z" };
const BOLA = { ...ADA, id: "s-bola", customer_id: "c-bola", expires_at: "2027-01-01T14:00:00.000Z" };
let sb: ReturnType<typeof db>;
let calls: Array<{ name: string; input: any }>;
let asked: string[];
let act: (name: string, input: any) => any;
let pinOk = true;
let pinSaved: Array<{ code: string | null; pin: string }>;
let hasPin = true;
const deps: Deps = {
  now: () => clock.now,
  origins: async () => [APP],
  offers: async () => offersOf({ product_type: "thrift", thrift: true, parts: [] }),
  setup: async () => ({ levels: [{ level: 1, name: "Starter", unlocks: [], limits: { single_transfer: "50000", daily_transfer: null, max_balance: null, currency: "ngn" }, requires: [] }, { level: 2, name: "Verified", unlocks: [], limits: { single_transfer: "500000", daily_transfer: null, max_balance: null, currency: "ngn" }, requires: [] }], parts: { cards: false, crypto: false, dollars: false }, thrift: true }) as any,
  session: async (_sb, token) => (token === "qs_ada" ? ADA : token === "qs_bola" ? BOLA : null),
  sealedRun: () => async (name) => { calls.push({ name: `sealed:${name}`, input: null }); return null; },
  passRun: () => async (name, input) => { calls.push({ name: `read:${name}`, input }); return { ok: true, groups: [] }; },
  home: async () => ({ first_name: "Ada", username: null, level: { level: 1, name: "Starter", next: { level: 2, name: "Verified", via: "hosted_session" } }, upgrade: { state: "available", verify_url: null }, has_bank: true, payments: { has_pin: true }, account: { account_number: "0123456789", account_name: "Ada Obi", bank: "Bank", balance: "5000.00" } }),
  checkPin: async () => (pinOk ? { ok: true } : { ok: false, explained: { title: "That PIN isn't right", body: "Nothing was sent. You have 4 more tries.", nothingMoved: true, actions: [] } }),
  signIn: {
    request: async (_sb, _site, id) => { asked.push(id.kind === "email" ? id.email : `@${id.username}`); return { ok: true }; },
    verify: async (_sb, _site, id, code) => (code !== "111111" ? null : id.kind === "email" && id.email === "new@x.com" ? { signup: `qn_${"n".repeat(40)}` } : { token: id.kind === "email" && id.email === "bola@x.com" ? "qs_bola" : "qs_ada", maxAge: 3600 }),
    details: async (_sb, _site, signup, input) => { calls.push({ name: "signup.details", input: { signup, input } }); return { ok: true }; },
    finish: async (_sb, _site, _signup, input: any) => (input?.otp === "654321" ? { ok: true, token: "qs_bola", maxAge: 3600 } : { ok: false, message: "The bank didn't accept that code." }),
  },
  actRun: () => async (name, input) => { calls.push({ name, input }); return act(name, input); },
  pin: {
    state: async () => ({ has_pin: hasPin, locked_minutes: 0, email_hint: "a***@x.com", first_pin: !hasPin }),
    code: async () => ({ ok: true, email_hint: "a***@x.com" }),
    set: async (_sb, _s, code, pin) => { pinSaved.push({ code, pin }); return { ok: true }; },
  },
  upgrade: async (_sb, _s, returnUrl) => ({ url: `https://verify.didit.me/session/abc?back=${encodeURIComponent(returnUrl)}`, error: null }),
};
beforeEach(() => {
  sb = db(); calls = []; asked = []; pinSaved = []; pinOk = true; hasPin = true; clock.now = Date.parse("2027-01-01T12:00:00Z");
  sb.tables["rails_sessions"] = [{ ...ADA }, { ...BOLA }];
  act = (name) => name === "transfer.preview" ? { ok: true, account_name: "CHIDI EZE", session_id: "sess-1", fee: "10.00", total: "5010.00" } : name === "banks" ? [{ code: "058", name: "GTBank" }] : name === "transfer.send" ? { ok: true, status: "successful", amount: "5000" } : null;
});
const body = (a: { body: unknown }) => a.body as any;
async function signedIn(email = "ada@x.com", site = SITE): Promise<string> {
  const r = await signInVerify(sb, site, APP, { id: email, code: site.status === "testing" ? PRACTICE_CODE : "111111" }, deps);
  if (!body(r).pass) throw new Error(JSON.stringify(r));
  return body(r).pass as string;
}
const names = () => calls.map((c) => c.name);

describe("signing in inside the app", () => {
  it("sends a code for an email or a username, and never says whether anyone is there", async () => {
    expect(body(await signInStart(sb, SITE, { id: "Ada@X.com " }, MAIL, deps))).toEqual({ ok: true, practice: false });
    expect(body(await signInStart(sb, SITE, { id: "nobody@x.com" }, MAIL, deps))).toEqual({ ok: true, practice: false });
    expect(asked).toEqual(["ada@x.com", "nobody@x.com"]);
    expect(body(await signInStart(sb, SITE, { id: "!!" }, MAIL, deps)).ok).toBe(false);
    expect(asked.length).toBe(2);
  });
  it("a right code gives the app a pass for that customer, at the app's own address, no longer than their sign-in", async () => {
    expect(body(await signInVerify(sb, SITE, APP, { id: "ada@x.com", code: "000000" }, deps))).toMatchObject({ ok: false });
    expect(sb.tables["rails_app_passes"] ?? []).toEqual([]);
    const r = body(await signInVerify(sb, SITE, APP, { id: "ada@x.com", code: "111111" }, deps));
    expect(r).toMatchObject({ ok: true, practice: false });
    expect(r.pass).toMatch(/^qv_[A-Za-z0-9]{40}$/);
    // Ada's sign-in ends in 40 minutes, so her pass does too; the session's own secret is never in the answer.
    expect(r.seconds).toBe(40 * 60);
    expect(JSON.stringify(r)).not.toContain("qs_");
    const row = sb.tables["rails_app_passes"]![0];
    expect(row).toMatchObject({ session_id: "s-ada", origin: APP, partner_id: SITE.id });
    expect(row.token_hash).not.toContain(r.pass);
    expect((await readFor(sb, SITE, APP, r.pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(200);
    expect((await readFor(sb, SITE, "https://evil.example", r.pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    // A longer sign-in is still capped for the app.
    expect(body(await signInVerify(sb, SITE, APP, { id: "bola@x.com", code: "111111" }, deps)).seconds).toBe(DIRECT_PASS_MINUTES * 60);
  });
  it("a new email carries on into opening an account, and only the bank's own code opens it", async () => {
    const r = body(await signInVerify(sb, SITE, APP, { id: "new@x.com", code: "111111" }, deps));
    expect(r.ok).toBe(true);
    expect(r.pass).toBeUndefined();
    const details = { first_name: "Bola", last_name: "Ade", phone: "08012345678", id_type: "BVN", number: "12345678901" };
    expect(body(await signupDetails(sb, SITE, { signup: r.signup, details }, URL_, deps))).toEqual({ ok: true });
    expect(calls[0]).toEqual({ name: "signup.details", input: { signup: r.signup, input: details } });
    expect(body(await signupFinish(sb, SITE, APP, { signup: r.signup, details: { number: "12345678901", otp: "000000" } }, URL_, deps))).toMatchObject({ ok: false });
    const done = body(await signupFinish(sb, SITE, APP, { signup: r.signup, details: { number: "12345678901", otp: "654321" } }, URL_, deps));
    expect(done.pass).toMatch(/^qv_/);
    expect(sb.tables["rails_app_passes"]![0]).toMatchObject({ session_id: "s-bola", origin: APP });
    // A made-up sign-up secret goes nowhere.
    expect(body(await signupDetails(sb, SITE, { signup: "qn_short", details }, URL_, deps))).toMatchObject({ ok: false, restart: true });
  });
  it("signing out ends the pass and the sign-in behind it", async () => {
    const pass = await signedIn();
    expect(body(await signOut(sb, SITE, APP, pass, deps))).toEqual({ ok: true });
    expect((await readFor(sb, SITE, APP, pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    expect(Date.parse(sb.tables["rails_sessions"]!.find((s) => s.id === "s-ada").expires_at)).toBe(clock.now);
  });
});

describe("a business still testing", () => {
  it("signs in a practice customer with the practice code, and no real customer or email is touched", async () => {
    expect(body(await signInStart(sb, TESTING, { id: "me@x.com" }, MAIL, deps))).toMatchObject({ ok: true, practice: true });
    expect(asked).toEqual([]);
    expect(body(await signInVerify(sb, TESTING, APP, { id: "me@x.com", code: "111111" }, deps)).ok).toBe(false);
    const pass = await signedIn("me@x.com", TESTING);
    expect(sb.tables["rails_app_passes"]![0]).toMatchObject({ session_id: null, origin: APP });
    const home = body(await readFor(sb, TESTING, APP, pass, { name: "home" }, URL_, SEALED, deps));
    expect(home).toMatchObject({ practice: true, has_pin: true });
    expect(body(await signupDetails(sb, TESTING, { signup: `qn_${"n".repeat(40)}`, details: {} }, URL_, deps)).ok).toBe(false);
  });
  it("approves a practice payment with the practice PIN, and only practice money moves", async () => {
    const pass = await signedIn("me@x.com", TESTING);
    const before = Number(body(await readFor(sb, TESTING, APP, pass, { name: "home" }, URL_, SEALED, deps)).account.balance);
    const p = body(await prepare(sb, TESTING, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    expect(p).toMatchObject({ ok: true, practice: true, has_pin: true, money: true });
    expect(body(await approve(sb, TESTING, APP, pass, { ticket: p.ticket, pin: "0000" }, URL_, SEALED, deps))).toMatchObject({ ok: false, needs_pin: true });
    expect(body(await approve(sb, TESTING, APP, pass, { ticket: p.ticket, pin: PRACTICE_PIN }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "done" });
    const after = Number(body(await readFor(sb, TESTING, APP, pass, { name: "home" }, URL_, SEALED, deps)).account.balance);
    expect(after).toBeLessThan(before);
    expect(calls).toEqual([]);
    // The practice PIN can be changed with the practice code, and the level raised, all in practice.
    expect(body(await pinOp(sb, TESTING, APP, pass, "set", { pin: "4821", code: PRACTICE_CODE }, MAIL, deps))).toEqual({ ok: true });
    expect(body(await pinOp(sb, TESTING, APP, pass, "set", { pin: "4821", code: "999999" }, MAIL, deps)).ok).toBe(false);
    expect(body(await levelOp(sb, TESTING, APP, pass, "state", deps))).toMatchObject({ practice: true, level: { level: 1 }, next: { level: 2 } });
    expect(body(await levelOp(sb, TESTING, APP, pass, "start", deps))).toMatchObject({ ok: true, url: null });
    expect(body(await levelOp(sb, TESTING, APP, pass, "state", deps))).toMatchObject({ level: { level: 2 } });
  });
});

describe("the PIN inside the app", () => {
  it("is set without a code only as the first PIN, and with the emailed code otherwise", async () => {
    const pass = await signedIn();
    hasPin = false;
    expect(body(await pinOp(sb, SITE, APP, pass, "state", {}, MAIL, deps))).toMatchObject({ ok: true, has_pin: false, first_pin: true, practice: false });
    expect(body(await pinOp(sb, SITE, APP, pass, "set", { pin: "12" }, MAIL, deps)).ok).toBe(false);
    expect(body(await pinOp(sb, SITE, APP, pass, "set", { pin: "4821" }, MAIL, deps))).toEqual({ ok: true });
    expect(body(await pinOp(sb, SITE, APP, pass, "code", {}, MAIL, deps))).toMatchObject({ ok: true, email_hint: "a***@x.com" });
    expect(body(await pinOp(sb, SITE, APP, pass, "set", { pin: "9372", code: "123456" }, MAIL, deps))).toEqual({ ok: true });
    // Whether a code-free PIN is really allowed is the bank's own rule (minutes after the account opened); the door only passes on what it was given.
    expect(pinSaved).toEqual([{ code: null, pin: "4821" }, { code: "123456", pin: "9372" }]);
    expect((await pinOp(sb, SITE, APP, null, "state", {}, MAIL, deps)).status).toBe(401);
    expect((await pinOp(sb, SITE, "https://evil.example", pass, "set", { pin: "4821" }, MAIL, deps)).status).toBe(401);
  });
});

describe("approving a change inside the app", () => {
  it("shows what Quarter looked up itself, and carries nothing out until the PIN", async () => {
    const pass = await signedIn();
    const p = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    expect(p).toMatchObject({ ok: true, has_pin: true, money: true, practice: false });
    expect(p.ticket).toMatch(/^qp_/);
    expect(p.summary.lines).toEqual([{ label: "To", value: "CHIDI EZE" }, { label: "Account", value: "0123456789 · GTBank" }, { label: "Fee", value: "₦10.00" }, { label: "Total", value: "₦5,010.00" }]);
    expect(names()).toEqual(["transfer.preview", "banks"]);
    expect(sb.tables["rails_app_proposals"]![0]).toMatchObject({ state: "pending", customer_id: "c-ada", origin: APP });
    // What it may ask for is the catalogue's, never more, and never with a PIN slipped into the details.
    expect((await prepare(sb, SITE, APP, pass, { name: "savings.add", input: {} }, URL_, SEALED, deps)).status).toBe(404);
    expect((await prepare(sb, SITE, APP, pass, { name: "cards.secret", input: {} }, URL_, SEALED, deps)).status).toBe(404);
    expect((await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: { ...TRANSFER, pin: "1234" } }, URL_, SEALED, deps)).status).toBe(400);
    expect((await prepare(sb, SITE, "https://evil.example", pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps)).status).toBe(401);
  });
  it("a wrong PIN changes nothing and the right one carries it out exactly once", async () => {
    const pass = await signedIn();
    const p = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    calls = [];
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket }, URL_, SEALED, deps))).toMatchObject({ ok: false, needs_pin: true });
    pinOk = false;
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket, pin: "0000" }, URL_, SEALED, deps))).toMatchObject({ ok: false, needs_pin: true, title: "That PIN isn't right" });
    expect(names()).toEqual([]);
    expect(sb.tables["rails_app_proposals"]![0].state).toBe("pending");
    pinOk = true;
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "done" });
    const sent = calls.filter((c) => c.name === "transfer.send");
    expect(sent.length).toBe(1);
    // The money goes to the account and name Quarter showed, with the PIN and a key of its own so a repeat cannot pay twice.
    expect(sent[0]!.input).toMatchObject({ ...TRANSFER, account_name: "CHIDI EZE", session_id: "sess-1", pin: "4821" });
    expect(sent[0]!.input.key).toMatch(/^ap[0-9a-f]+$/);
    // Asking again does nothing more.
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "done" });
    expect(calls.filter((c) => c.name === "transfer.send").length).toBe(1);
  });
  it("is only ever the customer's own, at the address that asked", async () => {
    const ada = await signedIn(), bola = await signedIn("bola@x.com");
    const p = body(await prepare(sb, SITE, APP, ada, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    calls = [];
    expect(body(await approve(sb, SITE, APP, bola, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "expired" });
    expect(body(await approve(sb, SITE, APP, ada, { ticket: `qp_${"x".repeat(40)}`, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "expired" });
    expect((await approve(sb, SITE, APP, null, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps)).status).toBe(401);
    expect(names()).toEqual([]);
    expect(sb.tables["rails_app_proposals"]![0].state).toBe("pending");
  });
  it("does not send when the account's name changed since it was shown, and never retries an unclear answer", async () => {
    const pass = await signedIn();
    const p = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    act = (name) => (name === "transfer.preview" ? { ok: true, account_name: "SOMEONE ELSE", session_id: "sess-2", fee: "10.00", total: "5010.00" } : null);
    calls = [];
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "refused", title: "That account's name has changed" });
    expect(names()).toEqual(["transfer.preview"]);
    // An answer that is not a definite "nothing moved" is left as being processed, and the same approval never runs again.
    act = (name) => name === "transfer.preview" ? { ok: true, account_name: "CHIDI EZE", session_id: "sess-1", fee: "10.00", total: "5010.00" } : name === "banks" ? [{ code: "058", name: "GTBank" }] : name === "transfer.send" ? { ok: false, explained: { title: "We couldn't confirm that", body: "Check your activity.", nothingMoved: false, actions: [] } } : null;
    const q = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    calls = [];
    expect(body(await approve(sb, SITE, APP, pass, { ticket: q.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "unclear" });
    expect(body(await approve(sb, SITE, APP, pass, { ticket: q.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "unclear" });
    expect(calls.filter((c) => c.name === "transfer.send").length).toBe(1);
  });
  it("one waits at a time, and a cancelled one can no longer be approved", async () => {
    const pass = await signedIn();
    const first = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    const second = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: { ...TRANSFER, amount: "700" } }, URL_, SEALED, deps));
    expect(sb.tables["rails_app_proposals"]!.map((r) => r.state)).toEqual(["cancelled", "pending"]);
    calls = [];
    expect(body(await approve(sb, SITE, APP, pass, { ticket: first.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "cancelled" });
    expect(body(await approve(sb, SITE, APP, pass, { ticket: second.ticket, approve: false }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "cancelled" });
    expect(body(await approve(sb, SITE, APP, pass, { ticket: second.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "cancelled" });
    expect(names()).toEqual([]);
    // One that ran out of time is not carried out either.
    const third = body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps));
    clock.now += 11 * 60_000;
    calls = [];
    expect(body(await approve(sb, SITE, APP, pass, { ticket: third.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: false, result: "expired" });
    expect(names()).toEqual([]);
  });
  it("only so many can be opened in a short while", async () => {
    const pass = await signedIn();
    for (let i = 0; i < PREPARES_PER_WINDOW; i++) expect((await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps)).status, String(i)).toBe(200);
    calls = [];
    expect((await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps)).status).toBe(429);
    expect(names()).toEqual([]);
    clock.now += 10 * 60_000 + 1000;
    expect((await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps)).status).toBe(200);
  });
  it("a customer with no PIN is told so before anything is asked", async () => {
    const pass = await signedIn();
    hasPin = false;
    expect(body(await prepare(sb, SITE, APP, pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps))).toMatchObject({ ok: true, has_pin: false, first_pin: true });
  });
});

describe("sending to someone else at the business, and checking a name first", () => {
  const FRIEND = { who: "@bola", amount: "2000" };
  it("tells the app a name, a fee and a total, and nothing a send could be made from", async () => {
    const pass = await signedIn();
    let read: (name: string, input: any) => any = (name) => (name === "transfer.preview" ? { ok: true, account_name: "CHIDI EZE", session_id: "sess-1", fee: "10.00", total: "5010.00" } : { ok: false, explained: { title: "We couldn't find that person", body: "Nothing was sent.", nothingMoved: true, actions: [{ kind: "retry" }] } });
    const d: Deps = { ...deps, passRun: () => async (name, input) => read(name, input) };
    expect(body(await readFor(sb, SITE, APP, pass, { name: "transfer.check", input: TRANSFER }, URL_, SEALED, d))).toEqual({ ok: true, name: "CHIDI EZE", fee: "10.00", total: "5010.00" });
    // A look-up that comes back empty says so in words, and only words.
    expect(body(await readFor(sb, SITE, APP, pass, { name: "people.find", input: { who: "@nobody" } }, URL_, SEALED, d))).toEqual({ ok: false, explained: { title: "We couldn't find that person", body: "Nothing was sent." } });
    read = () => ({ ok: false, explained: { title: "We couldn't find that account", body: "Check the number.", nothingMoved: true, actions: [] } });
    expect(body(await readFor(sb, SITE, APP, pass, { name: "transfer.check", input: TRANSFER }, URL_, SEALED, d))).toEqual({ ok: false, explained: { title: "We couldn't find that account", body: "Check the number." } });
    // Never by email, and never with anything but what the catalogue names.
    expect((await readFor(sb, SITE, APP, pass, { name: "people.find", input: { who: "bola@x.com" } }, URL_, SEALED, d)).status).toBe(400);
    expect((await readFor(sb, SITE, APP, pass, { name: "transfer.check", input: { ...TRANSFER, session_id: "x" } }, URL_, SEALED, d)).status).toBe(400);
    expect((await readFor(sb, SITE, APP, pass, { name: "people.send", input: FRIEND }, URL_, SEALED, d)).status).toBe(404);
  });
  it("shows the person Quarter found, and sends to that name or to nobody", async () => {
    const pass = await signedIn();
    act = (name) => (name === "people.find" ? { ok: true, name: "Bola Ade", username: "bola", fee: "0.00" } : name === "people.send" ? { ok: true, status: "successful", amount: "2000" } : null);
    const p = body(await prepare(sb, SITE, APP, pass, { name: "people.send", input: FRIEND }, URL_, SEALED, deps));
    expect(p).toMatchObject({ ok: true, money: true });
    expect(p.summary).toMatchObject({ title: "Send ₦2,000.00", lines: [{ label: "To", value: "Bola Ade" }, { label: "Username", value: "@bola" }] });
    calls = [];
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "done" });
    const sent = calls.filter((c) => c.name === "people.send");
    expect(sent.length).toBe(1);
    expect(sent[0]!.input).toMatchObject({ ...FRIEND, name: "Bola Ade", pin: "4821" });
    expect(sent[0]!.input.key).toMatch(/^ap[0-9a-f]+$/);
    // Nobody found: nothing to approve.
    act = () => ({ ok: false, explained: { title: "We couldn't find that person", body: "Nothing was sent.", nothingMoved: true, actions: [] } });
    expect(body(await prepare(sb, SITE, APP, pass, { name: "people.send", input: { who: "08030000000", amount: "10" } }, URL_, SEALED, deps))).toMatchObject({ ok: false, title: "We couldn't find that person" });
  });
  it("forgets a saved recipient only when it is the customer's own", async () => {
    const pass = await signedIn(), id = "22222222-2222-4222-8222-222222222222";
    act = (name) => (name === "beneficiaries.list" ? { ok: true, items: [{ id, bank_name: "GTBank", account_number: "0123456789", account_name: "CHIDI EZE" }] } : name === "beneficiaries.remove" ? { ok: true } : null);
    expect(body(await prepare(sb, SITE, APP, pass, { name: "beneficiaries.remove", input: { id: "33333333-3333-4333-8333-333333333333" } }, URL_, SEALED, deps)).ok).toBe(false);
    const p = body(await prepare(sb, SITE, APP, pass, { name: "beneficiaries.remove", input: { id } }, URL_, SEALED, deps));
    expect(p.summary.lines).toEqual([{ label: "Name", value: "CHIDI EZE" }, { label: "Account", value: "0123456789 · GTBank" }]);
    expect(p.money).toBe(false);
    expect(body(await approve(sb, SITE, APP, pass, { ticket: p.ticket, pin: "4821" }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "done" });
    expect(calls.filter((c) => c.name === "beneficiaries.remove").map((c) => c.input)).toEqual([{ id }]);
  });
  it("in practice, finds a made-up person and moves only practice money", async () => {
    const pass = await signedIn("me@x.com", TESTING);
    const balance = async () => Number(body(await readFor(sb, TESTING, APP, pass, { name: "home" }, URL_, SEALED, deps)).account.balance);
    const before = await balance();
    const found = body(await readFor(sb, TESTING, APP, pass, { name: "people.find", input: { who: "@bola" } }, URL_, SEALED, deps));
    expect(found).toMatchObject({ ok: true, username: "bola", fee: "0.00" });
    expect(body(await readFor(sb, TESTING, APP, pass, { name: "transfer.check", input: TRANSFER }, URL_, SEALED, deps))).toMatchObject({ ok: true, fee: "10.00", total: "5010.00" });
    expect(body(await readFor(sb, TESTING, APP, pass, { name: "bills.check", input: { category_id: "a".repeat(24), number: "12345678901" } }, URL_, SEALED, deps)).ok).toBe(true);
    const p = body(await prepare(sb, TESTING, APP, pass, { name: "people.send", input: FRIEND }, URL_, SEALED, deps));
    expect(p.summary.lines[0]).toEqual({ label: "To", value: found.name });
    expect(body(await approve(sb, TESTING, APP, pass, { ticket: p.ticket, pin: "0000" }, URL_, SEALED, deps))).toMatchObject({ ok: false, needs_pin: true });
    expect(await balance()).toBe(before);
    expect(body(await approve(sb, TESTING, APP, pass, { ticket: p.ticket, pin: PRACTICE_PIN }, URL_, SEALED, deps))).toMatchObject({ ok: true, result: "done" });
    expect(await balance()).toBe(before - 2000);
    expect(calls).toEqual([]);
  });
});

describe("the identity check and Quarter's own check", () => {
  it("tells the customer's level and starts their next check, coming back to the app itself", async () => {
    const pass = await signedIn();
    expect(body(await levelOp(sb, SITE, APP, pass, "state", deps))).toEqual({ ok: true, practice: false, level: { level: 1, name: "Starter" }, next: { level: 2, name: "Verified" }, upgrade: "available" });
    const started = body(await levelOp(sb, SITE, APP, pass, "start", deps));
    expect(started.ok).toBe(true);
    expect(started.url).toContain(encodeURIComponent(`${APP}/app`));
  });
  it("Quarter's own check of a finished app can read and nothing else", async () => {
    const made = await reviewPass(sb, SITE, deps);
    expect((await readFor(sb, SITE, LOCAL, made!.pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(200);
    expect((await prepare(sb, SITE, LOCAL, made!.pass, { name: "transfer.send", input: TRANSFER }, URL_, SEALED, deps)).status).toBe(401);
    expect((await approve(sb, SITE, LOCAL, made!.pass, { ticket: `qp_${"x".repeat(40)}`, pin: PRACTICE_PIN }, URL_, SEALED, deps)).status).toBe(401);
    expect((await pinOp(sb, SITE, LOCAL, made!.pass, "set", { pin: "4821", code: PRACTICE_CODE }, MAIL, deps)).status).toBe(401);
    expect((await levelOp(sb, SITE, LOCAL, made!.pass, "start", deps)).status).toBe(401);
    expect((await signOut(sb, SITE, LOCAL, made!.pass, deps)).status).toBe(401);
    expect(sb.tables["rails_app_proposals"] ?? []).toEqual([]);
  });
});

describe("Quarter's own parts, as they ship", () => {
  const files = sealedFiles({ site: SITE.id, api: "https://usequarter.com" });
  it("are the helper and the in-app parts, and nothing of the builder's", () => {
    expect(files.map((f) => f.path)).toEqual([HELPER_PATH, KIT_PATH]);
    expect(isSealedPath(KIT_PATH)).toBe(true);
    expect(isSealedPath("src/components/quarter/Pin.tsx")).toBe(false);
  });
  it("the parts reach Quarter only through the helper, keep nothing, and never name Quarter or send anyone away", () => {
    const kit = kitSource();
    expect(kit).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|document\.cookie/);
    expect(kit).not.toMatch(/location\.(assign|replace)|location\.href\s*=|window\.open/);
    expect(kit).not.toMatch(/\bQuarter\b|usequarter/);
    // The only other address in them is the identity check's own page, shown in a frame.
    expect([...kit.matchAll(/https?:\/\/[^"`\s]+/g)].map((m) => m[0])).toEqual(["https://verify.didit.me"]);
    // Drawn with the theme's tokens only: no colour of their own, so they wear each app's design.
    expect(kit).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(|oklch\(|\b(bg|text|border)-(red|blue|green|orange|purple|slate|gray|zinc|neutral|stone|amber|emerald|indigo|violet|pink|rose|sky|teal|cyan|lime|yellow)-\d/);
  });
  it("compile in a built product exactly as shipped, with an app that uses them", () => {
    const root = path.resolve(process.cwd(), "__kit_check__");
    const app = `import { useEffect, useState } from "react";
import { quarter, type QuarterReads } from "@/lib/quarter";
import { QuarterAccount, QuarterSignIn, useQuarter } from "@/components/quarter";
quarter.look({ sheet: "center", corners: "round", keypad: false });
export function App() {
  const { signedIn, practice } = useQuarter();
  const [home, setHome] = useState<QuarterReads["home"] | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => { if (signedIn) void quarter.read("home").then(setHome); }, [signedIn]);
  if (!signedIn) return <main><QuarterSignIn title="Welcome back" intro="Sign in to your circle." onDone={() => setSaid("")} /><button onClick={() => void quarter.signIn()}>Sign in</button></main>;
  const send = async () => {
    const r = await quarter.ask("transfer.send", { bank_code: "058", account_number: "0123456789", amount: "5000" });
    if (r.result === "done") setHome(await quarter.read("home"));
    else if (r.result === "unclear") setSaid("Being processed");
    else if (r.result !== "cancelled") setSaid(r.message);
  };
  return <main>{practice ? "Practice" : null}{home?.account?.balance}{said}<button onClick={() => void send()}>Send</button><button onClick={() => void quarter.secure()}>Account and security</button><QuarterAccount className="mt-4" /><button onClick={() => void quarter.signOut()}>Sign out</button></main>;
}
`;
    const virtual = new Map<string, string>([...files.map((f) => [path.join(root, f.path), f.content] as const), [path.join(root, "src/App.tsx"), app]]);
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022, lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.ReactJSX, strict: true, skipLibCheck: true, esModuleInterop: true, allowSyntheticDefaultImports: true, isolatedModules: true, noEmit: true,
      // Stricter than a built product's own settings, so the parts hold under any of them.
      noUncheckedIndexedAccess: true, noImplicitOverride: true, noFallthroughCasesInSwitch: true, types: [],
      baseUrl: root, paths: { "@/*": ["src/*"] },
    };
    const host = ts.createCompilerHost(options);
    const read = host.readFile.bind(host), exists = host.fileExists.bind(host), source = host.getSourceFile.bind(host);
    const dirs = new Set<string>();
    for (const f of virtual.keys()) for (let d = path.dirname(f); d.startsWith(root); d = path.dirname(d)) dirs.add(d);
    const dirExists = host.directoryExists?.bind(host);
    host.directoryExists = (d) => dirs.has(path.resolve(d)) || (dirExists ? dirExists(d) : true);
    host.fileExists = (f) => virtual.has(path.resolve(f)) || exists(f);
    host.readFile = (f) => virtual.get(path.resolve(f)) ?? read(f);
    host.getSourceFile = (f, v, ...rest) => { const own = virtual.get(path.resolve(f)); return own !== undefined ? ts.createSourceFile(f, own, v, true) : source(f, v, ...rest); };
    const program = ts.createProgram([...virtual.keys()], options, host);
    const found = ts.getPreEmitDiagnostics(program).map((d) => `${d.file ? path.relative(root, d.file.fileName) : ""}(${d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : 0}): ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`);
    expect(found).toEqual([]);
  }, 120_000);
});
