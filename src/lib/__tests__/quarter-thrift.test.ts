import { describe, expect, it } from "vitest";
import { ThriftCreateInput, dueOn, nextUp, practiceThrift, practiceView, wantsThrift, type PracticeThrift, type ThriftGroup } from "../quarter-thrift";
import { emptyPractice, practiceAnswer, type PracticeSetup, type PracticeState } from "../bank-practice";

describe("when a round falls due", () => {
  it("starts on the first day and steps by a day, a week or a month", () => {
    expect(dueOn("2026-12-30", "daily", 1)).toBe("2026-12-30");
    expect(dueOn("2026-12-30", "daily", 3)).toBe("2027-01-01");
    expect(dueOn("2026-12-30", "weekly", 2)).toBe("2027-01-06");
    expect(dueOn("2026-12-30", "monthly", 2)).toBe("2027-01-30");
  });
  it("uses a short month's last day", () => {
    expect(dueOn("2027-01-31", "monthly", 2)).toBe("2027-02-28");
    expect(dueOn("2027-01-31", "monthly", 3)).toBe("2027-03-31");
  });
});

describe("what a group may be", () => {
  const ok = { name: "Family circle", amount: "5000", frequency: "weekly", slots: 5, order: "joined" };
  it("takes whole naira from ₦100 and 2 to 30 people", () => {
    expect(ThriftCreateInput.safeParse(ok).success).toBe(true);
    expect(ThriftCreateInput.safeParse({ ...ok, amount: "99" }).success).toBe(false);
    expect(ThriftCreateInput.safeParse({ ...ok, amount: "5000.50" }).success).toBe(false);
    expect(ThriftCreateInput.safeParse({ ...ok, amount: "5000001" }).success).toBe(false);
    expect(ThriftCreateInput.safeParse({ ...ok, slots: 1 }).success).toBe(false);
    expect(ThriftCreateInput.safeParse({ ...ok, slots: 31 }).success).toBe(false);
  });
});

describe("a founder's words", () => {
  it("recognise a thrift product and nothing else", () => {
    expect(wantsThrift("A thrift system for friends in Enugu")).toBe(true);
    expect(wantsThrift("Ajo and esusu for market women")).toBe(true);
    expect(wantsThrift("A wallet for paying school fees")).toBe(false);
  });
});

const group = (over: Partial<ThriftGroup>): ThriftGroup => ({ id: "g", name: "Circle", amount: "5000.00", frequency: "weekly", slots: 3, status: "running", order: "joined", code: null, mine: true, starts_on: "2026-12-30", members: [{ id: "a", name: "A", position: 1, me: true, owner: true }, { id: "b", name: "B", position: 2, me: false, owner: false }, { id: "c", name: "C", position: 3, me: false, owner: false }], rounds: [], ...over });
describe("what a member is told first", () => {
  it("is a payment that is due before anything else", () => {
    const g = group({ rounds: [{ round: 1, due: "2026-12-30", open: true, to: "A", yours: true, paid: 1, state: "yours" }, { round: 2, due: "2027-01-06", open: true, to: "B", yours: false, paid: 0, state: "due" }] });
    expect(nextUp(g)).toMatchObject({ kind: "due", round: { round: 2 } });
  });
  it("is their own turn while the others are still paying them", () => {
    const g = group({ rounds: [{ round: 1, due: "2026-12-30", open: true, to: "A", yours: true, paid: 1, state: "yours" }, { round: 2, due: "2027-01-06", open: false, to: "B", yours: false, paid: 0, state: "upcoming" }] });
    expect(nextUp(g).kind).toBe("yours");
  });
  it("is never their own turn before its day arrives", () => {
    const g = group({ rounds: [{ round: 1, due: "2026-12-30", open: true, to: "B", yours: false, paid: 2, state: "paid" }, { round: 2, due: "2027-01-06", open: false, to: "A", yours: true, paid: 0, state: "yours" }] });
    expect(nextUp(g)).toMatchObject({ kind: "upcoming", round: { round: 2, yours: true } });
  });
  it("is nothing to do before the group starts", () => {
    expect(nextUp(group({ status: "open" })).kind).toBe("waiting");
  });
});

describe("thrift in practice mode", () => {
  const ctx = (balance = 250_000) => ({ today: "2026-12-30", id: () => "abc1234-xyz", me: "Ike M.", balance });
  const made = () => practiceThrift([], "thrift.create", { name: "Circle", amount: "5000", frequency: "daily", slots: 4, order: "random" }, ctx()).groups;
  it("fills a new group with sample members and starts it once", () => {
    const groups = made();
    expect(groups[0]?.members).toHaveLength(4);
    const started = practiceThrift(groups, "thrift.start", { group: groups[0]!.id }, ctx());
    expect(started.groups[0]?.status).toBe("running");
    expect(practiceThrift(started.groups, "thrift.start", { group: groups[0]!.id }, ctx()).result).toMatchObject({ ok: false });
  });
  it("takes one payment for a round that is due, and never a second", () => {
    const g = practiceThrift(made(), "thrift.start", { group: made()[0]!.id }, ctx()).groups;
    const paid = practiceThrift(g, "thrift.pay", { group: g[0]!.id, round: 1 }, ctx());
    expect(paid.debit).toEqual({ amount: 5000, note: "Circle · round 1 to Ada O." });
    const again = practiceThrift(paid.groups, "thrift.pay", { group: g[0]!.id, round: 1 }, ctx());
    expect(again.debit).toBeUndefined();
    expect(again.result).toMatchObject({ ok: true, status: "paid" });
  });
  it("refuses a round that is not due yet, the tester's own turn and an empty balance", () => {
    const g = practiceThrift(made(), "thrift.start", { group: made()[0]!.id }, ctx()).groups;
    expect(practiceThrift(g, "thrift.pay", { group: g[0]!.id, round: 2 }, ctx()).debit).toBeUndefined();
    expect(practiceThrift(g, "thrift.pay", { group: g[0]!.id, round: 1 }, ctx(100)).debit).toBeUndefined();
    const mine = (g[0] as PracticeThrift).meAt + 1;
    expect(practiceThrift(g, "thrift.pay", { group: g[0]!.id, round: mine }, ctx()).debit).toBeUndefined();
  });
  it("pays the tester once when skipping reaches their turn", () => {
    let g = practiceThrift(made(), "thrift.start", { group: made()[0]!.id }, ctx()).groups;
    const credits: number[] = [];
    for (let i = 0; i < 5; i++) { const r = practiceThrift(g, "thrift.skip", { group: g[0]!.id }, ctx()); g = r.groups; if (r.credit) credits.push(r.credit.amount); }
    expect(credits).toEqual([15_000]);
    expect(practiceView(g[0]!, "2026-12-30").rounds.every((r) => r.state !== "upcoming")).toBe(true);
  });
  it("is hidden unless the business offers thrift, and asks for the PIN before paying", () => {
    const setup = (thrift: boolean): PracticeSetup => ({ levels: [], parts: { cards: false, crypto: false, dollars: false }, thrift });
    const at = { now: "2026-12-30T10:00:00.000Z", id: () => "abc1234-xyz" };
    let s: PracticeState = emptyPractice();
    for (const [fn, input] of [["signin.verify", { id: "me@example.com", code: "123456" }], ["signup.details", { details: { first_name: "Ike", last_name: "Madu", phone: "08030000000" } }], ["signup.finish", { details: { otp: "123456" } }]] as const) s = practiceAnswer(s, fn, input, { ...at, setup: setup(true) }).state;
    expect(practiceAnswer(s, "thrift.home", {}, { ...at, setup: setup(false) }).result).toEqual({ ok: false });
    expect(practiceAnswer(s, "thrift.home", {}, { ...at, setup: setup(true) }).result).toMatchObject({ ok: true, groups: [] });
    s = practiceAnswer(s, "thrift.create", { name: "Circle", amount: "5000", frequency: "daily", slots: 3, order: "joined" }, { ...at, setup: setup(true) }).state;
    const id = s.account!.thrift![0]!.id;
    s = practiceAnswer(s, "thrift.start", { group: id }, { ...at, setup: setup(true) }).state;
    // In joining order the tester is first, so round one is theirs and pays them straight away.
    expect(s.account!.naira).toBe(260_000);
    const refused = practiceAnswer(s, "thrift.pay", { group: id, round: 2, pin: "0000" }, { ...at, setup: setup(true) });
    expect(refused.result).toMatchObject({ ok: false });
    expect(refused.state.account!.naira).toBe(260_000);
  });
});

import { deskRoundLine, deskState, leadOf } from "@/lib/quarter-thrift";
import { consoleRouteAllowed, testRouteAllowed } from "@/server/rails/console";
import { pathAllowed } from "@/lib/quarter-team";

describe("a thrift product", () => {
  it("leads with thrift only while thrift is really switched on", () => {
    expect(leadOf({ thrift: true, product_type: "thrift" })).toBe("thrift");
    expect(leadOf({ thrift: false, product_type: "thrift" })).toBeNull();
    expect(leadOf({ thrift: true, product_type: null })).toBeNull();
    expect(leadOf(null)).toBeNull();
  });
});

describe("the owner's view of thrift groups", () => {
  it("puts overdue payments before everything else", () => {
    expect(deskState({ status: "open", missed: 0, done: false })).toEqual({ label: "Not started", tone: "quiet" });
    expect(deskState({ status: "running", missed: 2, done: false })).toEqual({ label: "2 overdue", tone: "late" });
    expect(deskState({ status: "running", missed: 0, done: false })).toEqual({ label: "On track", tone: "good" });
    expect(deskState({ status: "running", missed: 0, done: true })).toEqual({ label: "Finished", tone: "quiet" });
  });
  it("says who has not paid a round, and calls it overdue only after its day", () => {
    const round = { round: 1, due: "2026-12-30", open: true, late: false, to: "Ada Obi", to_id: "a", paid: 1, processing: 0, unpaid: [{ id: "b", name: "Tunde Bello" }, { id: "c", name: "Chi Eze" }, { id: "d", name: "Bola Ade" }] };
    expect(deskRoundLine(round, 5)).toBe("1 of 4 paid · Waiting for: Tunde Bello, Chi Eze and 1 more");
    expect(deskRoundLine({ ...round, late: true }, 5)).toBe("1 of 4 paid · Overdue: Tunde Bello, Chi Eze and 1 more");
    expect(deskRoundLine({ ...round, paid: 4, unpaid: [] }, 5)).toBe("All 4 paid");
    expect(deskRoundLine({ ...round, open: false, unpaid: [] }, 5)).toBe("Not open yet");
  });
  it("is read only from the dashboard, in test mode too", () => {
    for (const allowed of [consoleRouteAllowed, testRouteAllowed]) {
      expect(allowed("GET", ["thrift", "groups"])).toBe(true);
      expect(allowed("GET", ["thrift", "groups", "x"])).toBe(true);
      expect(allowed("POST", ["thrift", "groups"])).toBe(false);
      expect(allowed("POST", ["customers", "x", "thrift", "y", "pay"])).toBe(false);
    }
  });
  it("opens for the team members who may see customers", () => {
    expect(pathAllowed("support", "/dashboard/groups")).toBe(true);
    expect(pathAllowed("support", "/dashboard/earnings")).toBe(false);
  });
});
