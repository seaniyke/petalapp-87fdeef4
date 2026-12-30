import { describe, expect, it } from "vitest";
import { PLACE, cleanSetup, cleanText, latest, readKept, setupUntouched, SETUP_START } from "../saved-progress";

describe("saved progress", () => {
  it("brings the setup screen back as it was left", () => {
    const left = { path: "build", picked: true, open: "build", name: "Queens Savers", marketing: true, idea: "A thrift app for friends" };
    expect(cleanSetup(JSON.parse(JSON.stringify(left)))).toEqual(left);
  });
  it("drops a kept setup it cannot trust and trims what is too long", () => {
    expect(cleanSetup({ path: "bank" })).toBeNull();
    expect(cleanSetup(null)).toBeNull();
    expect(cleanSetup({ path: "embed", open: "nowhere", name: "x".repeat(500) })).toMatchObject({ path: "embed", open: "", picked: false, name: "x".repeat(120) });
  });
  it("keeps nothing for a screen nobody has touched", () => {
    expect(setupUntouched(SETUP_START)).toBe(true);
    expect(setupUntouched({ ...SETUP_START, name: "Ada" })).toBe(false);
    expect(setupUntouched({ ...SETUP_START, picked: true })).toBe(false);
    expect(cleanText({ text: "   " })).toBeNull();
  });
  it("uses whichever copy changed last, and the account's on a tie", () => {
    const local = { data: "phone", at: 200 }, account = { data: "account", at: 100 };
    expect(latest(local, account)).toBe(local);
    expect(latest({ ...local, at: 100 }, account)).toBe(account);
    expect(latest(null, account)).toBe(account);
    expect(latest(local, null)).toBe(local);
  });
  it("reads only a whole browser copy and only well-formed screen names", () => {
    expect(readKept("{broken")).toBeNull();
    expect(readKept(JSON.stringify({ data: { text: "hi" }, at: 5 }))).toEqual({ data: { text: "hi" }, at: 5 });
    expect(PLACE.test("setup")).toBe(true);
    expect(PLACE.test("studio-idea:af76f881-076c-49be-b131-4cdb14cdcad0")).toBe(true);
    expect(PLACE.test("../etc")).toBe(false);
  });
});
