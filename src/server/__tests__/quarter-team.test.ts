import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { STAFF_ROLES, isStaff, pathAllowed, roleMay } from "@/lib/quarter-team";
import { publicConsolePartner, staffPartner } from "../rails/console";
import { holdApplies } from "../rails/owner-actions";
import { pooledRouteAllowed } from "../rails/pooled";
import { testRouteAllowed } from "../rails/console";
import { SupportMessageInput, postRefusal, publicMessage, safePreview, staffLabel, supportEvent, teamMessage } from "../rails/support";
import { TeamInvite } from "../rails/team.server";
import { TOOLS, parseRequest } from "@/lib/guide-bridge";

describe("a business's own team", () => {
  it("has support and operations only: compliance is Quarter's alone", () => {
    expect([...STAFF_ROLES]).toEqual(["support", "operations"]);
    expect(isStaff("compliance")).toBe(false);
    expect(TeamInvite.safeParse({ email: "a@b.co", role: "compliance" }).success).toBe(false);
  });
  it("lets support answer customers and look a customer up, nothing else", () => {
    expect(roleMay("support", "inbox")).toBe(true);
    expect(roleMay("support", "customers")).toBe(true);
    expect(roleMay("support", "payments")).toBe(false);
  });
  it("lets operations also read every payment", () => expect(roleMay("operations", "payments")).toBe(true));
  it("gives someone who is not on the team nothing", () => {
    expect(roleMay(null, "inbox")).toBe(false);
    expect(roleMay("manager", "customers")).toBe(false);
  });
  it("keeps a team member off the owner's screens", () => {
    for (const path of ["/dashboard", "/dashboard/", "/dashboard/settings", "/dashboard/install", "/dashboard/credit", "/dashboard/earnings", "/dashboard/businesses", "/dashboard/prices"]) {
      expect(pathAllowed("support", path)).toBe(false);
      expect(pathAllowed("operations", path)).toBe(false);
    }
    expect(pathAllowed("support", "/dashboard/payments")).toBe(false);
    expect(pathAllowed("operations", "/dashboard/payments")).toBe(true);
    expect(pathAllowed("support", "/dashboard/inbox")).toBe(true);
    expect(pathAllowed("owner", "/dashboard/settings")).toBe(true);
  });
  it("shows a team member none of the business's server settings, owner or email sender", () => {
    const full = publicConsolePartner({ id: "p", name: "PayNaija", status: "active", revenue_share_pct: 80, webhook_url: "https://api.example.com/hook", embed_origins: ["https://app.example.com"], owner_user_id: "u", owner_verified_name: "Ada Obi", email_from: "hi@example.com", email_key: "sealed", brief: "A bank", reply_to_email: "help@example.com", custard_workspace_id: "w", launch_paid_at: "2026-12-01T00:00:00Z" });
    const seen = staffPartner(full);
    expect(seen).toMatchObject({ id: "p", name: "PayNaija", status: "active", revenue_share_pct: 0, webhook_url: null, embed_origins: [], owner_name: null, email_from: null, has_email_key: false, brief: null, reply_to_email: null, cofounder: false, launch_paid_at: null });
  });
});

describe("a customer's messages to the team", () => {
  it("takes words only, from the customer or the assistant handing over, never from staff", () => {
    expect(SupportMessageInput.safeParse({ body: "My transfer has not arrived" }).success).toBe(true);
    expect(SupportMessageInput.parse({ body: "  hello  " })).toMatchObject({ body: "hello", from: "customer" });
    expect(SupportMessageInput.safeParse({ body: "x", from: "assistant" }).success).toBe(true);
    expect(SupportMessageInput.safeParse({ body: "x", from: "staff" }).success).toBe(false);
    expect(SupportMessageInput.safeParse({ body: "   " }).success).toBe(false);
    expect(SupportMessageInput.safeParse({ body: "a".repeat(2001) }).success).toBe(false);
  });
  it("never tells the customer or the business's app which staff member answered", () => {
    const row = { id: "m", sender: "staff", staff_name: "Chidi", staff_user_id: "u", body: "We are on it", created_at: "2026-12-22T08:00:00Z" };
    expect(publicMessage(row)).toEqual({ id: "m", from: "staff", body: "We are on it", created_at: "2026-12-22T08:00:00Z" });
    expect(supportEvent("support.reply", { id: "c", external_ref: "user-9" }, "t", publicMessage(row))).toEqual({ type: "support.reply", data: { thread_id: "t", customer_id: "c", external_ref: "user-9", message: { id: "m", from: "staff", body: "We are on it", created_at: "2026-12-22T08:00:00Z" } } });
    expect(teamMessage(row).staff_name).toBe("Chidi");
  });
  it("masks long numbers in the list's preview", () => {
    expect(safePreview("my account 0123456789 is short")).toBe("my account ••••••6789 is short");
    expect(safePreview("sent 5000 naira")).toBe("sent 5000 naira");
  });
  it("names a reply by the member's name, else the start of their email", () => {
    expect(staffLabel("Chidi", "c@x.co", "Team")).toBe("Chidi");
    expect(staffLabel(null, "chidi.o@x.co", "Team")).toBe("chidi.o");
    expect(staffLabel("", "", "Team")).toBe("Team");
  });
  it("answers a message that was not saved without blaming the sender for our faults", () => {
    expect(postRefusal("too_many").status).toBe(429);
    expect(postRefusal("not_found").status).toBe(404);
    expect(postRefusal("something_else")).toMatchObject({ status: 503, code: "not_saved" });
  });
  it("lets a customer on hold still write to the team, and nothing else", () => {
    expect(holdApplies("POST", ["customers", "c", "support", "messages"])).toBe(false);
    expect(holdApplies("POST", ["customers", "c", "support", "read"])).toBe(false);
    expect(holdApplies("POST", ["customers", "c", "cards"])).toBe(true);
    expect(holdApplies("POST", ["transfers"])).toBe(true);
  });
  it("is not open to a company customer or a business still in test mode", () => {
    expect(pooledRouteAllowed("POST", ["customers", "c", "support", "messages"])).toBe(false);
    expect(pooledRouteAllowed("GET", ["customers", "c", "support"])).toBe(false);
    expect(testRouteAllowed("POST", ["customers", "c", "support", "messages"])).toBe(false);
  });
});

describe("the assistant handing over to a person", () => {
  it("may only open the message box with a summary; it cannot send", () => {
    expect(Object.keys(TOOLS.customer_bank)).toContain("message_team");
    const ok = parseRequest({ type: "quarter:action", request_id: "req_12345678", tool: "message_team", parameters: { summary: "Transfer of 5,000 has not arrived" } }, "customer_bank");
    expect(ok.ok && ok.request.params).toEqual({ summary: "Transfer of 5,000 has not arrived" });
    const wrong = parseRequest({ type: "quarter:action", request_id: "req_12345678", tool: "message_team", parameters: {} }, "partner_dashboard");
    expect(wrong.ok).toBe(false);
  });
});

describe("saving a message in PostgreSQL", () => {
  let db: PGlite;
  const partner = "00000000-0000-0000-0000-000000000001", other = "00000000-0000-0000-0000-000000000002";
  const ada = "00000000-0000-0000-0000-0000000000a1", staff = "00000000-0000-0000-0000-0000000000f1";
  type Saved = { ok: boolean; code?: string; repeat?: boolean; thread_id?: string; message_id?: string; opened?: boolean; newly_waiting?: boolean };
  const say = async (sender: string, body: string, key: string | null = null, by: string | null = null, from = partner, who = ada) =>
    (await db.query<{ r: Saved }>("select rails_support_post($1,$2,$3,$4,$5,$6,$7) r", [from, who, sender, body, key, by, by ? "Chidi" : null])).rows[0]!.r;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table rails_partners(id uuid primary key);
      create table rails_customers(id uuid primary key, partner_id uuid);`);
    await db.exec(readFileSync("drizzle/migrations/0076_quarter_team_and_support_inbox.sql", "utf8"));
  }, 60000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("delete from rails_support_messages; delete from rails_support_threads; delete from rails_customers; delete from rails_partners;");
    await db.query("insert into rails_partners(id) values($1),($2)", [partner, other]);
    await db.query("insert into rails_customers(id, partner_id) values($1,$2)", [ada, partner]);
  });
  it("opens one conversation, marks the customer as waiting, and an answer ends the wait", async () => {
    const first = await say("customer", "  My transfer has not arrived  ");
    expect(first).toMatchObject({ ok: true, opened: true, newly_waiting: true });
    const second = await say("customer", "Hello?");
    expect(second).toMatchObject({ ok: true, opened: false, newly_waiting: false, thread_id: first.thread_id });
    const answer = await say("staff", "We are checking now", null, staff);
    expect(answer).toMatchObject({ ok: true, thread_id: first.thread_id, newly_waiting: false });
    const t = await db.query<{ waiting: boolean; customer_unread: boolean; preview: string }>("select waiting, customer_unread, preview from rails_support_threads");
    expect(t.rows).toEqual([{ waiting: false, customer_unread: true, preview: "We are checking now" }]);
    expect(await say("customer", "Thank you")).toMatchObject({ newly_waiting: true });
  });
  it("never saves the same message twice", async () => {
    const a = await say("customer", "Help", "key-12345678");
    const b = await say("customer", "Help", "key-12345678");
    expect(b).toMatchObject({ ok: true, repeat: true, message_id: a.message_id });
    expect((await db.query("select 1 from rails_support_messages")).rows).toHaveLength(1);
  });
  it("refuses a customer of another business, empty words and a staff message with nobody behind it", async () => {
    expect(await say("customer", "Hi", null, null, other)).toMatchObject({ ok: false, code: "not_found" });
    expect(await say("customer", "   ")).toMatchObject({ ok: false, code: "invalid" });
    expect(await say("staff", "Hi")).toMatchObject({ ok: false, code: "invalid" });
    expect(await say("compliance", "Hi")).toMatchObject({ ok: false, code: "invalid" });
  });
  it("marks a conversation the assistant handed over", async () => {
    await say("assistant", "Customer says a transfer of 5,000 has not arrived");
    expect((await db.query<{ handed_over: boolean }>("select handed_over from rails_support_threads")).rows).toEqual([{ handed_over: true }]);
  });
  it("stops a customer at 40 messages an hour; the team can still answer", async () => {
    for (let i = 0; i < 40; i++) expect((await say("customer", `message ${i}`)).ok).toBe(true);
    expect(await say("customer", "one more")).toMatchObject({ ok: false, code: "too_many" });
    expect((await say("staff", "We have it", null, staff)).ok).toBe(true);
  });
  it("starts a new conversation after one is closed", async () => {
    const a = await say("customer", "First");
    await db.exec("update rails_support_threads set status = 'closed'");
    const b = await say("customer", "Again");
    expect(b).toMatchObject({ ok: true, opened: true });
    expect(b.thread_id).not.toBe(a.thread_id);
  });
});
