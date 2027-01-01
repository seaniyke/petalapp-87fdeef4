/**
 * Build, Phase 5: a product is its website and its customers' own app. The builder designs the app; everything
 * that makes it work is Quarter's, reached only through the sealed helper file. These are the rules that keep
 * that true: what the builder is told, what is checked in what it wrote, what Quarter adds at delivery, and the
 * read-only practice sign-in Quarter's own check uses.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { APP_PATH, ASKS, HELPER_PATH, READS, appProblems, builderBrief, helperSource, offersOf } from "@/lib/quarter-app-catalogue";
import { REVIEW_ORIGIN, REVIEW_SESSIONS, isLoopback, propose, readFor, reviewCall, reviewPass, startPractice, type Deps } from "@/server/rails/app-door.server";
import { appRoutes, pagePolicy } from "@/server/rails/product-delivery.server";
import { NO_SIGN_IN, editPrompt, fixesItself, forbiddenParts, leakedWording, polishPrompt, productPrompt } from "@/server/rails/product";
import { trialWorker } from "@/server/rails/trial-worker";
import { applyScaffoldKit, applyScaffoldKitForPatch } from "@/server/scaffold-kit";
import { sealedFiles } from "@/server/rails/app-kit";
import { resolveIntentActions } from "@/server/intent-actions.server";
import { isSignedInReviewDefect, partitionVerificationDefects } from "@/lib/verification-report";
import { sha256Hex } from "@/server/rails/providers.server";

const THRIFT = offersOf({ product_type: "thrift", thrift: true, parts: [] });
const file = (path: string, content: string) => ({ path, content });
const GOOD = [
  file("src/App.tsx", `import { Route } from "react-router-dom";\nexport default () => <Route path="/app" element={<AppHome />} />;`),
  file("src/pages/app/Layout.tsx", `import { quarter } from "@/lib/quarter";\nuseEffect(() => { void quarter.returned().then(() => setReady(true)); }, []);\nconst enter = () => quarter.signIn();`),
  file("src/pages/app/Home.tsx", `import { quarter } from "@/lib/quarter";\nconst home = await quarter.read("home");\nconst groups = await quarter.read("thrift.home");\nawait quarter.ask("thrift.pay", { group, round });`),
  file(HELPER_PATH, helperSource({ site: "s", api: "", sealed: "" })),
];

describe("what the builder is told about the customer app", () => {
  const prompt = productPrompt({ name: "Queens Savers", brief: "A thrift club for market women.", parts: [], bank: "https://usequarter.com/bank/queens", thrift: true, offers: THRIFT });
  it("builds the website and the app as one product, the app under its own address", () => {
    expect(prompt).toContain("its public website and its customers' own app, designed as one");
    expect(prompt).toContain(`Everything a signed-in customer sees lives under ${APP_PATH}`);
    expect(prompt).toContain("Build it around the group");
  });
  it("lists only what this business has, with the shape of every answer", () => {
    expect(prompt).toContain("thrift.pay");
    expect(prompt).not.toContain("akawo.create");
    expect(prompt).not.toContain("cards.home");
    expect(prompt).toContain(READS.home.gives);
    expect(prompt).toContain(ASKS["transfer.send"].takes);
  });
  it("never names Quarter to the builder inside the app's rules, so it cannot be copied onto a screen", () => {
    for (const kind of ["thrift", "akawo", "savings", "wallet", "crypto", "remittance", null]) expect(builderBrief(offersOf({ product_type: kind })), String(kind)).not.toMatch(/\bQuarter\b/);
    expect(helperSource({ site: "s", api: "https://usequarter.com", sealed: "https://usequarter.com/bank/q" })).not.toMatch(/\bQuarter\b/);
  });
  it("builds nothing pretend for a kind Quarter has no engine for", () => {
    const brief = builderBrief(offersOf({ product_type: "marketplace", parts: [] }));
    expect(brief).toContain("build nothing pretend for the rest");
    expect(brief).toContain("transfer.send");
  });
  it("a change by chat carries the same rules, for a product that has the app", () => {
    const withApp = editPrompt({ name: "Queens Savers", words: "Make the group screen show whose turn is next", bank: "https://usequarter.com/bank/queens", offers: THRIFT });
    expect(withApp).toContain("its website and its customers' app");
    expect(withApp).toContain("thrift.pay");
    expect(withApp).toContain("never drawn as a pretend screen");
    const without = editPrompt({ name: "Old Site", words: "Make the headline shorter please", bank: "https://usequarter.com/bank/old" });
    expect(without).toContain("keeps linking to https://usequarter.com/bank/old");
    expect(without).not.toContain("THE CUSTOMER APP");
  });
});

describe("what is checked in what the builder wrote", () => {
  it("passes an app that reads and asks only through the helper", () => {
    expect(appProblems(GOOD, THRIFT)).toEqual([]);
    expect(forbiddenParts(GOOD)).toEqual([]);
    expect(leakedWording(GOOD)).toEqual([]);
  });
  it("finds a name this product does not have", () => {
    const out = appProblems([...GOOD, file("src/pages/app/Save.tsx", `import { quarter } from "@/lib/quarter";\nawait quarter.ask("akawo.create", { amount: "500" });\nawait quarter.read("cards.home");`)], THRIFT);
    expect(out.filter((f) => f.includes(": app: "))).toHaveLength(2);
    expect(out[0]).toContain('"akawo.create"');
  });
  it("finds a call to the network, a database of its own, and a customer kept in storage", () => {
    expect(appProblems([...GOOD, file("src/pages/app/X.tsx", `const r = await fetch("https://api.example.com/balance");`)], THRIFT)[0]).toContain("calls the network");
    expect(appProblems([...GOOD, file("src/pages/app/Y.tsx", `import { db } from "@/integrations/backend/client";`)], THRIFT)[0]).toContain("calls the network or a database");
    expect(appProblems([...GOOD, file("src/pages/app/Z.tsx", `localStorage.setItem("balance", home.account.balance);`)], THRIFT)[0]).toContain("browser's storage");
    expect(appProblems([...GOOD, file("src/pages/app/W.tsx", `const t = sessionStorage.getItem("quarter:pass");`)], THRIFT)[0]).toContain("browser's storage");
    // A word that only contains "fetch", and a comment, are not calls.
    expect(appProblems([...GOOD, file("src/pages/app/V.tsx", `void refetch(); // fetch(x) was never used here`)], THRIFT)).toEqual([]);
  });
  it("finds a product with no app, and an app that never signs a customer in", () => {
    expect(appProblems([file("src/App.tsx", "export default () => <Home />;")], THRIFT)[0]).toContain("the customers' app is missing");
    const layout = (code: string) => GOOD.map((f) => (f.path === "src/pages/app/Layout.tsx" ? file(f.path, code) : f));
    expect(appProblems(layout(`import { quarter } from "@/lib/quarter";\nvoid quarter.read("home");`), THRIFT)[0]).toContain("nothing signs a customer in");
    // Either way in is enough: the part placed in a screen, or the sheet.
    expect(appProblems(layout(`import { quarter } from "@/lib/quarter";\nimport { QuarterSignIn } from "@/components/quarter";\nexport const Welcome = () => <QuarterSignIn onDone={() => undefined} />;`), THRIFT)).toEqual([]);
    expect(appProblems(layout(`import { quarter } from "@/lib/quarter";\nconst enter = () => quarter.signIn();`), THRIFT)).toEqual([]);
  });
  it("finds an app that takes the customer somewhere else, or reaches past the sealed parts", () => {
    const page = (code: string) => [...GOOD, file("src/pages/app/More.tsx", code)];
    expect(appProblems(page(`export const More = () => <a href="https://usequarter.com/bank/queens">Account</a>;`), THRIFT)[0]).toContain("sends the customer to another address");
    expect(appProblems(page(`import { quarterDoor } from "@/lib/quarter";\nvoid quarterDoor.approve("t", "1234");`), THRIFT)[0]).toContain("quarterDoor");
    // Quarter's own parts are never read as the builder's work, whatever is in them.
    expect(appProblems([...GOOD, ...sealedFiles({ site: "11111111-1111-4111-8111-111111111111", api: "https://usequarter.com" })], THRIFT)).toEqual([]);
    expect(forbiddenParts(sealedFiles({ site: "11111111-1111-4111-8111-111111111111", api: "" }))).toEqual([]);
    expect(leakedWording(sealedFiles({ site: "11111111-1111-4111-8111-111111111111", api: "" }))).toEqual([]);
    // The same fields in a file of the builder's own are still found, even beside the sealed parts.
    expect(forbiddenParts([file("src/components/quarter/Pin.tsx", `<input type="password" name="pin" />`)])[0]).toContain("own form");
  });
  it("a correction to the app is told how it is read and given the names again", () => {
    const sent = polishPrompt(['src/pages/app/Save.tsx: app: the app asks for "akawo.create", which this product does not have.'], THRIFT);
    expect(sent).toContain("How the app is read");
    expect(sent).toContain("thrift.pay");
    // A finding about the website alone does not carry the app's rules.
    expect(polishPrompt(["/: first screen: the headline wraps to seven lines."], THRIFT)).not.toContain("THE CUSTOMER APP");
  });
  it("a check that could not sign in goes to Quarter's owner, never back to the builder", () => {
    const finding = `${NO_SIGN_IN} the practice sign-in was not accepted, so the app's signed-in screens were not checked.`;
    expect(partitionVerificationDefects([finding]).visual).toEqual([finding]);
    // The findings judge pins it too, so a reviewer model can never drop it as noise or call it an outage.
    expect(isSignedInReviewDefect(finding)).toBe(true);
    expect(isSignedInReviewDefect("/app (signed in): colour contrast: text is 2 to 1.")).toBe(false);
    expect(fixesItself([finding], 0)).toBe(false);
    expect(fixesItself([finding, "/app (signed in): colour contrast: text is 2 to 1."], 0)).toBe(true);
  });
});

describe("what Quarter adds when the product goes online", () => {
  it("the builder's copy of the helper has no address; the shipped one has the business's own", () => {
    const kit = helperSource({ site: "11111111-1111-4111-8111-111111111111", api: "" });
    expect(kit).toContain('const API = "";');
    const shipped = helperSource({ site: "11111111-1111-4111-8111-111111111111", api: "https://usequarter.com" });
    expect(shipped).toContain("https://usequarter.com/api/public/quarter/app/11111111-1111-4111-8111-111111111111");
    // Same names and types either way, so what compiled for the builder compiles when shipped.
    expect(shipped.split("\n").filter((l) => l.startsWith("  \""))).toEqual(kit.split("\n").filter((l) => l.startsWith("  \"")));
  });
  it("the helper file is written as Quarter wrote it on every turn, whatever the builder did to it", () => {
    const sealed = [file(HELPER_PATH, "SEALED")];
    const first = applyScaffoldKit([file(HELPER_PATH, "tampered"), file("src/lib/quarter.tsx", "shadow")], { sealedFiles: sealed });
    expect(first.find((f) => f.path === HELPER_PATH)?.content).toBe("SEALED");
    expect(first.some((f) => f.path === "src/lib/quarter.tsx")).toBe(false);
    const later = applyScaffoldKitForPatch([...first.filter((f) => f.path !== HELPER_PATH), file(HELPER_PATH, "tampered again")], { sealedFiles: sealed, keepPaths: [HELPER_PATH] });
    expect(later.find((f) => f.path === HELPER_PATH)?.content).toBe("SEALED");
    // A project that is not a Quarter app product gets nothing added.
    expect(applyScaffoldKit([]).some((f) => f.path === HELPER_PATH)).toBe(false);
  });
  it("a product whose data is Quarter's is never given accounts or a database of its own", async () => {
    const r = await resolveIntentActions({ projectId: null, prompt: "An app with user accounts, sign in, saved data and payments", hasBackend: false, hasSharedBackend: false, productNeedsBackend: { reason: "needs accounts" }, dataElsewhere: true });
    expect(r.enabledSharedBackend).toBe(false);
    expect(r.cloud.needed).toBe(false);
  });
  it("the finished pages may call only their own address, Quarter and the assistant", () => {
    const policy = pagePolicy("https://usequarter.com/");
    expect(policy).toContain("connect-src 'self' https://usequarter.com https://custardai.dev");
    expect(policy).toContain("form-action 'self'");
    expect(policy).not.toContain("*;");
    const worker = trialWorker("22222222-2222-4222-8222-222222222222", "https://usequarter.com", policy);
    expect(worker).toContain("headers.append('Content-Security-Policy'");
    expect(worker).toContain("connect-src 'self' https://usequarter.com");
    // A product built without the app is served exactly as before.
    expect(trialWorker("22222222-2222-4222-8222-222222222222", "https://usequarter.com")).not.toContain("Content-Security-Policy");
  });
  it("the check opens the app's own screens, the first one first, and none that needs a name in its address", () => {
    const files = [file("src/App.tsx", `<Route path="/" element={<Home />} /><Route path="/about" element={<About />} /><Route path="/app" element={<A />} /><Route path="/app/groups" element={<G />} /><Route path="/app/groups/:id" element={<One />} /><Route path="/application" element={<X />} />`)];
    expect(appRoutes(files)).toEqual(["/app", "/app/groups"]);
    expect(appRoutes([])).toEqual(["/app"]);
  });
});

describe("the practice sign-in Quarter's own check uses", () => {
  const SITE: any = { id: "11111111-1111-4111-8111-111111111111", name: "Queens Savers", status: "active", site_slug: "queens", site_host: null, web_host: null };
  const APP = "https://aaaa1111.petal-b8a5ad485e04.pages.dev", LOCAL = "http://127.0.0.1:4173", URL_ = "https://usequarter.com/x", SEALED = "https://usequarter.com/bank/queens";
  const clock = { now: Date.parse("2027-01-01T12:00:00Z") };
  function db() {
    const tables: Record<string, any[]> = {};
    let n = 0;
    const from = (name: string) => {
      const rows = (tables[name] ??= []);
      const tests: Array<(r: any) => boolean> = [];
      let patch: any = null, adding: any = null, head = false;
      const run = () => {
        if (adding) { const made = { id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`, state: "pending", hits: 0, review: false, session_id: null, practice_id: null, ...adding }; rows.push(made); return { data: [made], error: null }; }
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
  let sb: ReturnType<typeof db>;
  let real: string[];
  const deps: Deps = {
    now: () => clock.now,
    origins: async () => [APP],
    offers: async () => THRIFT,
    setup: async () => ({ levels: [{ level: 1, name: "Starter", unlocks: [], limits: { single_transfer: "50000", daily_transfer: null, max_balance: null, currency: "ngn" }, requires: [] }], parts: { cards: false, crypto: false, dollars: false }, thrift: true }) as any,
    session: async () => null,
    sealedRun: () => async (name) => { real.push(name); return null; },
    passRun: () => async (name) => { real.push(name); return null; },
    home: async () => { real.push("home"); return null; },
    checkPin: async () => ({ ok: true }),
    signIn: { request: async () => ({ ok: true }), verify: async () => null, details: async () => ({ ok: true }), finish: async () => ({ ok: false, message: "no" }) },
    actRun: () => async () => null,
    pin: { state: async () => ({ has_pin: true, locked_minutes: 0, email_hint: null, first_pin: false }), code: async () => ({ ok: true, email_hint: null }), set: async () => ({ ok: true }) },
    upgrade: async () => ({ url: null, error: "unavailable" }),
    };
  beforeEach(() => { sb = db(); real = []; clock.now = Date.parse("2027-01-01T12:00:00Z"); });

  it("tells a machine's own address from a website's", () => {
    for (const ok of ["http://127.0.0.1:4173", "http://localhost:8080", "http://127.0.0.1"]) expect(isLoopback(ok), ok).toBe(true);
    for (const bad of ["https://127.0.0.1:4173", "http://127.0.0.1.evil.com", "http://evil.com", "http://localhost.evil.com:80", "http://10.0.0.1:80", null, "null"]) expect(isLoopback(bad), String(bad)).toBe(false);
  });
  it("reads practice money at a live business, from a machine's own address only, and never a real customer", async () => {
    const made = await reviewPass(sb, SITE, deps);
    expect(made?.pass).toMatch(/^qv_/);
    const home: any = await readFor(sb, SITE, LOCAL, made!.pass, { name: "home" }, URL_, SEALED, deps);
    expect(home.status).toBe(200);
    expect(home.body).toMatchObject({ practice: true, first_name: "Ada", account: { account_number: "0000000000" } });
    expect((await readFor(sb, SITE, LOCAL, made!.pass, { name: "thrift.home" }, URL_, SEALED, deps)).status).toBe(200);
    // Not from the product's own address, not from anywhere else, and never through a real action.
    expect((await readFor(sb, SITE, APP, made!.pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    expect((await readFor(sb, SITE, "https://evil.example", made!.pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    expect(real).toEqual([]);
    expect(sb.tables["rails_app_passes"]![0]).toMatchObject({ origin: REVIEW_ORIGIN, session_id: null });
  });
  it("can only read: a change cannot be asked for from a machine's own address", async () => {
    const made = await reviewPass(sb, SITE, deps);
    const asked = await propose(sb, SITE, LOCAL, made!.pass, { name: "transfer.send", input: { bank_code: "058", account_number: "0123456789", amount: "5000" }, return: `${LOCAL}/app` }, SEALED, deps);
    expect(asked.status).toBe(400);
    expect(sb.tables["rails_app_proposals"] ?? []).toEqual([]);
  });
  it("is answered at the door only while it is a review pass of this business", async () => {
    const made = await reviewPass(sb, SITE, deps);
    expect(await reviewCall(sb, SITE, LOCAL, made!.pass, deps)).toBe(true);
    expect(await reviewCall(sb, SITE, APP, made!.pass, deps)).toBe(false);
    expect(await reviewCall(sb, { ...SITE, id: "99999999-9999-4999-8999-999999999999" }, LOCAL, made!.pass, deps)).toBe(false);
    expect(await reviewCall(sb, SITE, LOCAL, `qv_${"x".repeat(40)}`, deps)).toBe(false);
    clock.now += 181 * 60_000;
    expect(await reviewCall(sb, SITE, LOCAL, made!.pass, deps)).toBe(false);
    expect((await readFor(sb, SITE, LOCAL, made!.pass, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
  });
  it("a customer's own pass never works from a machine's own address", async () => {
    sb.tables["rails_app_passes"] = [{ id: "p1", partner_id: SITE.id, session_id: "s-ada", practice_id: null, token_hash: await sha256Hex(`qv_${"a".repeat(40)}`), origin: APP, hits: 0, expires_at: "2027-01-01T13:00:00.000Z" }];
    expect((await readFor(sb, SITE, LOCAL, `qv_${"a".repeat(40)}`, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    // Nor does a pass marked for review that somehow named a real session.
    sb.tables["rails_app_passes"] = [{ id: "p2", partner_id: SITE.id, session_id: "s-ada", practice_id: null, token_hash: await sha256Hex(`qv_${"b".repeat(40)}`), origin: REVIEW_ORIGIN, hits: 0, expires_at: "2027-01-01T13:00:00.000Z" }];
    expect((await readFor(sb, SITE, LOCAL, `qv_${"b".repeat(40)}`, { name: "home" }, URL_, SEALED, deps)).status).toBe(401);
    expect(real).toEqual([]);
  });
  it("is capped, and never counts against a testing business's own practice customers", async () => {
    for (let i = 0; i < REVIEW_SESSIONS; i++) expect(await reviewPass(sb, SITE, deps)).not.toBeNull();
    expect(await reviewPass(sb, SITE, deps)).toBeNull();
    expect(await startPractice(sb, { ...SITE, status: "testing" }, deps)).not.toBeNull();
    // A live business still has no practice customers of its own.
    expect(await startPractice(sb, SITE, deps)).toBeNull();
  });
});
