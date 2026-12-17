import { describe, expect, it } from "vitest";
import { hmacHex, parseSignature, readNotice, verifyCustardSignature, SIGNATURE_WINDOW_SECONDS } from "../rails/custard";

const SECRET = "test-signing-secret";
const NOW = 1_797_510_000;
const sign = async (body: string, t = NOW, secret = SECRET) => `t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}`;

describe("who may send Quarter a Custard AI notice", () => {
  const body = JSON.stringify({ event: "custard.test" });
  it("accepts a notice signed with Quarter's secret over the time and the body", async () => {
    expect(await verifyCustardSignature(await sign(body), body, SECRET, NOW)).toBe(true);
  });
  it("refuses a changed body, another secret, a missing or malformed signature", async () => {
    expect(await verifyCustardSignature(await sign(body), body + " ", SECRET, NOW)).toBe(false);
    expect(await verifyCustardSignature(await sign(body, NOW, "someone-else"), body, SECRET, NOW)).toBe(false);
    expect(await verifyCustardSignature(null, body, SECRET, NOW)).toBe(false);
    expect(await verifyCustardSignature(`t=${NOW},v1=abc`, body, SECRET, NOW)).toBe(false);
    expect(await verifyCustardSignature(await sign(body), body, "", NOW)).toBe(false);
  });
  it("refuses a correctly signed notice that is too old to be new", async () => {
    const old = NOW - SIGNATURE_WINDOW_SECONDS - 1;
    expect(await verifyCustardSignature(await sign(body, old), body, SECRET, NOW)).toBe(false);
    expect(await verifyCustardSignature(await sign(body, NOW - 30), body, SECRET, NOW)).toBe(true);
  });
  it("reads the two parts of the signature in either order", () => {
    const v1 = "a".repeat(64);
    expect(parseSignature(`v1=${v1}, t=${NOW}`)).toEqual({ t: NOW, v1 });
  });
});

describe("what Quarter keeps from a notice", () => {
  const ws = "69c99a6f-a69a-4de1-8f8a-e1feae81b78a";
  it("keeps a low-credit warning with its figures", () => {
    expect(readNotice({ event: "custard.credits.threshold", workspace_id: ws, workspace_name: "PayNaija", threshold: "low_balance", balance_cents: 150, threshold_cents: 200, currency: "USD" }, "h1"))
      .toEqual({ event: "custard.credits.threshold", workspace_id: ws, level: "low_balance", balance_cents: 150, threshold_cents: 200, covered_cents: null, currency: "USD", dedupe_key: "body:h1" });
  });
  it("keeps what the reserve covered once per reference, so a repeat is never counted twice", () => {
    const n = { event: "custard.reserve.covered", workspace_id: ws, workspace_name: "PayNaija", covered_cents: 649, partner_balance_cents: 700, reference: "ref-1", currency: "USD" };
    const a = readNotice(n, "h1"), b = readNotice(n, "a-different-body-hash");
    expect(a).toMatchObject({ covered_cents: 649, balance_cents: 700, dedupe_key: "covered:ref-1" });
    expect(b?.dedupe_key).toBe(a?.dedupe_key);
  });
  it("refuses a covered notice with no reference, amount or business", () => {
    expect(readNotice({ event: "custard.reserve.covered", workspace_id: ws, covered_cents: 649 }, "h")).toBeNull();
    expect(readNotice({ event: "custard.reserve.covered", reference: "r", covered_cents: 649 }, "h")).toBeNull();
    expect(readNotice({ event: "custard.reserve.covered", workspace_id: ws, reference: "r", covered_cents: -5 }, "h")).toBeNull();
  });
  it("keeps other notices by name only, with no conversation text or figures", () => {
    expect(readNotice({ event: "conversation.finished", workspace_id: ws, transcript: "my account number is 0123456789", balance_cents: 5 }, "h2"))
      .toEqual({ event: "conversation.finished", workspace_id: ws, level: null, balance_cents: null, threshold_cents: null, covered_cents: null, currency: null, dedupe_key: "body:h2" });
  });
  it("refuses anything that is not a notice", () => {
    expect(readNotice("custard.test", "h")).toBeNull();
    expect(readNotice({ event: "DROP TABLE" }, "h")).toBeNull();
  });
});
