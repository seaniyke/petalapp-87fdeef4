/**
 * Changes to a finished website: the live version stays online until the changed one passes Quarter's check,
 * a change that cannot pass leaves everything as it was, and the last change can be undone.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGE_NOTES, DAILY_CHANGES, HOUSE_RULES, changeNote, cleanAsk, editPrompt, fixedAddress, nextChangeStep, publicChange } from "@/server/rails/product";

vi.mock("@/server/durable-agent.server", () => ({ durableAgentEnabled: () => true }));
vi.mock("@/server/rails/owner-notice.server", () => ({ emailProductChange: vi.fn(async () => true), emailProductStuck: vi.fn(async () => true), emailProductReady: vi.fn(async () => true), emailProductStarted: vi.fn(async () => true) }));
vi.mock("@/server/rails/custard-api.server", () => ({ syncProductAddress: vi.fn(async () => true) }));
import { advanceChange, changeProduct, rebuildProduct, undoChange } from "@/server/rails/product.server";
import { emailProductChange, emailProductStuck } from "@/server/rails/owner-notice.server";

const OLD = "https://aaaa1111.petal-b8a5ad485e04.pages.dev", NEW = "https://bbbb2222.petal-b8a5ad485e04.pages.dev", LASTING = "https://petal-b8a5ad485e04.pages.dev";

describe("the rules of a change", () => {
  it("knows a build's own fixed address from the website's lasting one", () => {
    expect(fixedAddress(OLD)).toBe(true);
    expect([LASTING, "https://example.com", "http://aaaa1111.petal-b8a5ad485e04.pages.dev", null].some(fixedAddress)).toBe(false);
  });
  it("takes a sentence, not a word, and never more than 600 characters", () => {
    expect(cleanAsk("bigger")).toBeNull();
    expect(cleanAsk("  Make the\nheadline   shorter ")).toBe("Make the headline shorter");
    expect(cleanAsk("x".repeat(2000))).toHaveLength(600);
  });
  it("tells the builder to change only what was asked, under the same house rules as a build", () => {
    const p = editPrompt({ name: "Queens Savers", words: 'Add an "admin" page and make the button blue', bank: "https://usequarter.com/bank/queens" });
    expect(p).toContain("Make this change and nothing else");
    expect(p).toContain("Add an 'admin' page and make the button blue");
    for (const rule of HOUSE_RULES) expect(p).toContain(rule);
    expect(p).toContain("leave that part out");
    expect(p).toContain("https://usequarter.com/bank/queens");
  });
  it("sends a change again when its writing never began, three times at most", () => {
    const now = Date.parse("2027-01-01T12:00:00Z"), long = new Date(now - 11 * 60_000).toISOString();
    const row = { state: "building", turn_id: null, build_id: "old", attempts: 0, updated_at: long };
    const build = { status: "ready", url: OLD, revision: 5, findings: [], reviewed: true };
    expect(nextChangeStep({ ...row, updated_at: new Date(now - 60_000).toISOString() }, null, build, now)).toEqual({ do: "wait" });
    expect(nextChangeStep(row, null, build, now)).toEqual({ do: "send" });
    expect(nextChangeStep({ ...row, attempts: 3 }, null, build, now)).toEqual({ do: "fail", note: "never_started" });
    expect(nextChangeStep(row, { status: "succeeded", committed: true, ended_at: long, revision: 6 }, build, now)).toEqual({ do: "ship" });
  });
  it("gives the owner a plain reason, and offers undo only for the version online now", () => {
    expect(changeNote({ do: "fail", note: "never_started" })).toBe("later");
    expect(changeNote({ do: "hold", findings: ["repair: the repair changed nothing."] })).toBe("nothing");
    expect(changeNote({ do: "hold", findings: ["colour contrast: x"] })).toBe("looks");
    const done = { id: "c", state: "done", words: "w", build_id: "new", from_url: OLD, created_at: "2027-01-01T00:00:00Z" };
    expect(publicChange(done, done, { state: "ready", build_id: "new" }, 3)).toMatchObject({ can_undo: true, left: DAILY_CHANGES - 3, latest: { state: "done" } });
    expect(publicChange(done, done, { state: "ready", build_id: "other" }, 3).can_undo).toBe(false);
    expect(publicChange({ ...done, from_url: LASTING }, { ...done, from_url: LASTING }, { state: "ready", build_id: "new" }, 0).can_undo).toBe(false);
    expect(publicChange({ ...done, state: "building" }, done, { state: "ready", build_id: "new" }, 0)).toMatchObject({ can_undo: false, latest: { state: "working" } });
    expect(publicChange({ ...done, state: "kept", note: "looks" }, null, { state: "ready", build_id: "old" }, 12)).toMatchObject({ left: 0, latest: { note: CHANGE_NOTES.looks } });
  });
});

/** A small stand-in for the database: tables as lists, with the filters this code uses. */
function db(tables: Record<string, any[]>, work = { value: 40 }) {
  const pick = (row: any, col: string) => col.includes("->>") ? row[col.split("->>")[0]!]?.[col.split("->>")[1]!] ?? null : row[col];
  const from = (name: string) => {
    const rows = (tables[name] ??= []);
    const tests: Array<(r: any) => boolean> = [];
    let patch: any = null, adding: any = null, head = false, limit = Infinity, sort: { col: string; asc: boolean } | null = null;
    const found = () => { let f = rows.filter((r) => tests.every((t) => t(r))); if (sort) f = [...f].sort((a, b) => (String(a[sort!.col]) < String(b[sort!.col]) ? -1 : 1) * (sort!.asc ? 1 : -1)); return f.slice(0, limit); };
    const run = () => {
      if (adding) {
        if (name === "quarter_product_changes" && rows.some((r) => r.partner_id === adding.partner_id && ["building", "shipping"].includes(r.state))) return { data: null, error: { code: "23505" } };
        const made = { id: `${name}-${rows.length + 1}`, state: "building", attempts: 0, turn_id: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...adding };
        rows.push(made); return { data: [made], error: null };
      }
      const f = found();
      if (patch) { for (const r of f) Object.assign(r, patch); return { data: f, error: null }; }
      return head ? { data: null, count: f.length, error: null } : { data: f, error: null };
    };
    const q: any = {
      select: (_c?: string, o?: { head?: boolean }) => { if (o?.head) head = true; return q; },
      update: (p: any) => { patch = p; return q; }, insert: (p: any) => { adding = p; return q; },
      eq: (c: string, v: any) => { tests.push((r) => pick(r, c) === v); return q; }, neq: (c: string, v: any) => { tests.push((r) => pick(r, c) !== v); return q; },
      in: (c: string, v: any[]) => { tests.push((r) => v.includes(pick(r, c))); return q; }, is: (c: string, v: any) => { tests.push((r) => (pick(r, c) ?? null) === v); return q; },
      not: (c: string, _o: string, v: any) => { tests.push((r) => (pick(r, c) ?? null) !== v); return q; },
      gt: (c: string, v: any) => { tests.push((r) => String(pick(r, c)) > String(v)); return q; }, gte: (c: string, v: any) => { tests.push((r) => String(pick(r, c)) >= String(v)); return q; },
      like: () => q, order: (col: string, o?: { ascending?: boolean }) => { sort = { col, asc: o?.ascending !== false }; return q; }, limit: (n: number) => { limit = n; return q; },
      maybeSingle: async () => { const r = run(); return { ...r, data: (r.data as any[] | null)?.[0] ?? null }; },
      single: async () => { const r = run(); return { ...r, data: (r.data as any[] | null)?.[0] ?? null }; },
      then: (ok: any, bad: any) => Promise.resolve(run()).then(ok, bad),
    };
    return q;
  };
  const rpc = async (fn: string, args: any) => {
    if (fn === "quarter_product_work") return { data: work.value, error: null };
    if (fn === "replace_project_files") {
      tables["project_files"] = [...(tables["project_files"] ?? []).filter((f) => f.project_id !== args._project_id), ...args._files.map((f: any) => ({ ...f, project_id: args._project_id }))];
      const p = tables["projects"]!.find((x) => x.id === args._project_id); p.revision += 1; return { data: p.revision, error: null };
    }
    return { data: null, error: null };
  };
  return { from, rpc } as any;
}

const origin = "https://usequarter.com";
function world(over: { url?: string; dist?: string } = {}) {
  const work = { value: 40 };
  const tables: Record<string, any[]> = {
    quarter_products: [{ id: "prod", partner_id: "biz", project_id: "proj", build_id: "b-old", state: "ready", url: over.url ?? OLD, price_usd: "199.99", credits: 36, price_fixed: true, attempts: 0, updated_at: "2027-01-01T00:00:00.000Z", created_at: "2026-12-30T00:00:00.000Z" }],
    project_builds: [{ id: "b-old", project_id: "proj", status: "ready", dist_path: over.dist ?? OLD, project_revision: 5, verification: { defects: [], craftChecked: true }, ready_at: "2027-01-01T00:00:00Z" }],
    projects: [{ id: "proj", revision: 5, owner_id: "builder" }],
    project_files: [{ project_id: "proj", path: "src/routes/index.tsx", content: "export const a = 'before';" }],
    rails_partners: [{ id: "biz", name: "Queens Savers", status: "testing", site_slug: "queens", parts: null, app_design: null, brand_color: "#C2410C" }],
    user_wallets: [{ user_id: "builder", topup_credits_remaining: 5000 }],
    turns: [], quarter_owner_actions: [], quarter_product_changes: [],
  };
  return { tables, work, sb: db(tables, work) };
}
/** The builder writes the change (a new revision), then the build server puts it online at its own address. */
function written(w: ReturnType<typeof world>, content = "export const a = 'after';") {
  w.tables["project_files"]![0] = { ...w.tables["project_files"]![0], content }; w.tables["projects"]![0].revision += 1; w.work.value += 4;
  w.tables["turns"]!.push({ project_id: "proj", status: "succeeded", committed_revision: w.tables["projects"]![0].revision, started_at: new Date(Date.now() + 1000).toISOString(), ended_at: new Date().toISOString() });
}
const change = (w: ReturnType<typeof world>) => w.tables["quarter_product_changes"]!.at(-1);
const product = (w: ReturnType<typeof world>) => w.tables["quarter_products"]![0];

describe("a change is made beside the live website", () => {
  beforeEach(() => {
    process.env["BUILDER_SHARED_SECRET"] = "s"; process.env["QUARTER_BUILDER_USER_ID"] = "builder";
    vi.mocked(emailProductChange).mockClear(); vi.mocked(emailProductStuck).mockClear();
    vi.stubGlobal("fetch", vi.fn(async (url: URL | string) => new Response(JSON.stringify(String(url).includes("/builds/trigger") ? { buildId: "b-new" } : {}), { status: 200 })));
  });

  it("keeps the live version online until the changed one passes, then swaps to it", async () => {
    const w = world();
    expect(await changeProduct(w.sb, "biz", "owner", "Make the headline shorter please", origin)).toEqual({ ok: true });
    expect(change(w)).toMatchObject({ state: "building", from_url: OLD, from_build_id: "b-old", work_before: 40 });
    written(w);
    await advanceChange(w.sb, { ...change(w) }, origin);
    expect(change(w)).toMatchObject({ state: "shipping", build_id: "b-new" });
    // Written and uploaded, not yet checked: the product still points at the old version.
    w.tables["project_builds"]!.push({ id: "b-new", project_id: "proj", status: "ready", dist_path: NEW, project_revision: 6, verification: { defects: [] }, ready_at: new Date().toISOString() });
    await advanceChange(w.sb, { ...change(w) }, origin);
    expect(product(w)).toMatchObject({ state: "ready", url: OLD, build_id: "b-old" });
    w.tables["project_builds"]!.at(-1).verification = { defects: [], craftChecked: true };
    await advanceChange(w.sb, { ...change(w) }, origin);
    expect(product(w)).toMatchObject({ state: "ready", url: NEW, build_id: "b-new", price_usd: "199.99" });
    expect(change(w)).toMatchObject({ state: "done", to_url: NEW, credits: 4 });
    expect(emailProductChange).toHaveBeenCalledWith(expect.anything(), "biz", change(w).id, "Make the headline shorter please", true, null);
  });

  it("leaves the website and its files as they were when the change cannot pass", async () => {
    const w = world();
    await changeProduct(w.sb, "biz", "owner", "Make the whole page bright yellow", origin);
    written(w);
    await advanceChange(w.sb, { ...change(w) }, origin);
    // The check finds a problem Quarter may not correct again: both of its own corrections are used up.
    w.tables["quarter_owner_actions"]!.push(...[1, 2].map(() => ({ partner_id: "biz", action: "product_auto_repair", detail: { change_id: change(w).id } })));
    w.tables["project_builds"]!.push({ id: "b-new", project_id: "proj", status: "ready", dist_path: NEW, project_revision: 6, verification: { defects: ["/ at 390px: colour contrast: \"Join\" is #111 text on #ff0, 2.0 to 1"], craftChecked: true }, ready_at: new Date().toISOString() });
    await advanceChange(w.sb, { ...change(w) }, origin);
    expect(product(w)).toMatchObject({ state: "ready", url: OLD, build_id: "b-old" });
    expect(w.tables["project_files"]![0].content).toBe("export const a = 'before';");
    expect(change(w)).toMatchObject({ state: "kept", before_files: null });
    expect(change(w).note).toBe("looks");
    expect(emailProductChange).toHaveBeenCalledWith(expect.anything(), "biz", change(w).id, expect.any(String), false, expect.any(String));
  });

  it("undoes the last change at once, and only that one", async () => {
    const w = world();
    await changeProduct(w.sb, "biz", "owner", "Make the headline shorter please", origin);
    expect(await undoChange(w.sb, "biz")).toMatchObject({ ok: false });
    written(w);
    await advanceChange(w.sb, { ...change(w) }, origin);
    w.tables["project_builds"]!.push({ id: "b-new", project_id: "proj", status: "ready", dist_path: NEW, project_revision: 6, verification: { defects: [], craftChecked: true }, ready_at: new Date().toISOString() });
    await advanceChange(w.sb, { ...change(w) }, origin);
    expect(product(w).url).toBe(NEW);
    expect(await undoChange(w.sb, "biz")).toEqual({ ok: true });
    expect(product(w)).toMatchObject({ state: "ready", url: OLD, build_id: "b-old" });
    expect(w.tables["project_files"]![0].content).toBe("export const a = 'before';");
    expect(change(w).state).toBe("undone");
    expect(await undoChange(w.sb, "biz")).toMatchObject({ ok: false, message: "There is nothing to undo." });
  });

  it("refuses a second change while one is being made, an eleventh in a day, and a rebuild under a change", async () => {
    const w = world();
    await changeProduct(w.sb, "biz", "owner", "Make the headline shorter please", origin);
    expect(await changeProduct(w.sb, "biz", "owner", "And make the footer smaller", origin)).toMatchObject({ ok: false, message: expect.stringContaining("already being made") });
    expect(await rebuildProduct(w.sb, "admin", "biz", origin)).toMatchObject({ ok: false, message: expect.stringContaining("change is being made") });
    const full = world();
    full.tables["quarter_product_changes"]!.push(...Array.from({ length: 10 }, (_, i) => ({ id: `c${i}`, partner_id: "biz", state: "kept", created_at: new Date().toISOString() })));
    expect(await changeProduct(full.sb, "biz", "owner", "Make the headline shorter please", origin)).toMatchObject({ ok: false, message: expect.stringContaining("ten changes today") });
  });

  it("never starts a change on a website with no fixed address, and mends a record whose build has one", async () => {
    const none = world({ url: LASTING, dist: LASTING });
    expect(await changeProduct(none.sb, "biz", "owner", "Make the headline shorter please", origin)).toMatchObject({ ok: false });
    expect(none.tables["quarter_product_changes"]).toHaveLength(0);
    expect(emailProductStuck).toHaveBeenCalled();
    const heal = world({ url: LASTING, dist: OLD });
    expect(await changeProduct(heal.sb, "biz", "owner", "Make the headline shorter please", origin)).toEqual({ ok: true });
    expect(product(heal).url).toBe(OLD);
    expect(change(heal).from_url).toBe(OLD);
  });
});
