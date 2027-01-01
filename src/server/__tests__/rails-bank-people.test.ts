/**
 * Sending to another customer of the same business from the customer's own app: the person is found by a
 * username, a phone number or an account number (never an email or an id), never the customer themselves, and
 * the money goes to the person the customer was shown or to nobody.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const sent: Array<{ path: string; body: any }> = [];
let answer: (path: string, body: any) => { status: number; data: any };
let pinOk = true;
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock("@/server/rails/bank.server", () => ({
  EXPIRED: { title: "Sign in again", body: "", nothingMoved: true, actions: [] },
  call: async (_p: string, _b: string, _m: string, path: string, body: any) => { sent.push({ path, body }); return answer(path, body); },
  checkPin: async () => (pinOk ? { ok: true } : { ok: false, explained: { title: "That PIN isn't right", body: "Nothing was sent.", nothingMoved: true, actions: [] } }),
  done: (r: any) => ([200, 201, 202].includes(r.status) && r.data?.transaction ? { ok: true, status: String(r.data.transaction.status), amount: String(r.data.transaction.amount) } : null),
  gate: async () => null,
  gateOf: async (_sb: unknown, s: any) => ({ s, partner: { id: "p-1" }, customer: { id: "c-ada" } }),
  has: (s: any, cap: string) => s.capabilities.includes(cap),
  refusalContext: async () => ({}),
}));

const SESSION = { id: "s-1", capabilities: ["account", "payments"], opened_by: "customer" };
const BOLA = { recipient: { customer_id: "c-bola", name: "Bola Ade", username: "bola", receives_into: "bank_account", room: null }, fee: "0.00" };
const run = async (name: string, input: unknown): Promise<any> => (await import("@/server/rails/bank-actions.server")).bankActionFor({}, SESSION, name, input, "https://usequarter.com/api/public/rails/v1/", "https://usequarter.com/bank/x");
const paths = () => sent.map((s) => s.path);

beforeEach(() => {
  sent.length = 0; pinOk = true;
  answer = (path) => (path === "/transfers/wallet/resolve" ? { status: 200, data: BOLA } : { status: 201, data: { transaction: { status: "successful", amount: "2000.00" } } });
});

describe("finding someone at the same business", () => {
  it("tells their name and the fee, and never their id", async () => {
    expect(await run("people.find", { who: "@bola", amount: "2000" })).toEqual({ ok: true, name: "Bola Ade", username: "bola", fee: "0.00" });
    expect(sent[0]).toEqual({ path: "/transfers/wallet/resolve", body: { recipient: "@bola", amount: "2000" } });
  });
  it("is never by email or by an id, and nothing is asked for those", async () => {
    for (const who of ["bola@x.com", "11111111-1111-4111-8111-111111111111", "??"]) expect((await run("people.find", { who })).ok, who).toBe(false);
    expect(sent).toEqual([]);
  });
  it("never finds the customer themselves, and says plainly when nobody is there", async () => {
    answer = () => ({ status: 200, data: { ...BOLA, recipient: { ...BOLA.recipient, customer_id: "c-ada" } } });
    expect((await run("people.find", { who: "08030000000" })).explained.title).toBe("That is your own account");
    answer = () => ({ status: 404, data: { error: "recipient_not_found" } });
    expect((await run("people.find", { who: "0123456789" })).explained.title).toBe("We couldn't find that person");
  });
});

describe("sending to them", () => {
  const SEND = { who: "@bola", amount: "2000", name: "Bola Ade", pin: "4821", key: "ap0123456789" };
  it("needs the PIN before anything is looked up or sent", async () => {
    pinOk = false;
    expect((await run("people.send", SEND)).ok).toBe(false);
    expect(sent).toEqual([]);
  });
  it("sends once, from this customer to the person found, under the request's own key", async () => {
    expect(await run("people.send", { ...SEND, narration: "Lunch" })).toMatchObject({ ok: true, status: "successful" });
    expect(paths()).toEqual(["/transfers/wallet/resolve", "/transfers/wallet"]);
    expect(sent[1]!.body).toMatchObject({ customer_id: "c-ada", to_customer_id: "c-bola", amount: "2000", narration: "Lunch" });
    expect(String(sent[1]!.body.idempotency_key)).toContain("ap0123456789");
  });
  it("sends nothing when the person is no longer who the customer was shown", async () => {
    expect((await run("people.send", { ...SEND, name: "Chidi Eze" })).explained.title).toBe("That person's details have changed");
    expect(paths()).toEqual(["/transfers/wallet/resolve"]);
  });
  it("says why in plain words when it is refused", async () => {
    answer = (path) => (path.endsWith("/resolve") ? { status: 200, data: BOLA } : { status: 403, data: { error: "daily_transfer_limit" } });
    expect((await run("people.send", SEND)).explained).toMatchObject({ title: "That is above today's limit", nothingMoved: true });
  });
});
