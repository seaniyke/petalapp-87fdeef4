import { describe, expect, it } from "vitest";
import { chatAllowedOn, chiefUrl, cofounderName, helperActivity, namedInHandover, hmacHex, parseSignature, readNotice, verifyCustardSignature, SIGNATURE_WINDOW_SECONDS } from "../rails/custard";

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

describe("where an assistant's chat may appear", () => {
  const tari = "frame-ancestors 'self' https://custardai.dev https://*.custardai.dev https://*.lovable.app https://getmonex.app https://*.getmonex.app https://monex.usequarter.com https://*.monex.usequarter.com";
  const quarter = "frame-ancestors 'self' https://custardai.dev https://usequarter.com https://*.usequarter.com";
  it("shows on the addresses Custard AI lists, exact or under a starred name", () => {
    expect(chatAllowedOn(quarter, "https://usequarter.com")).toBe(true);
    expect(chatAllowedOn(quarter, "https://www.usequarter.com")).toBe(true);
    // Any port on a listed address, as Custard AI writes it for local testing.
    expect(chatAllowedOn("frame-ancestors 'self' http://localhost:*", "http://localhost:8080")).toBe(true);
    expect(chatAllowedOn("frame-ancestors 'self' http://localhost:*", "https://localhost:8080")).toBe(false);
    // When Custard AI cannot be asked, only Quarter's own assistants on Quarter's own addresses are let through.
    expect(namedInHandover("652c6903-e60f-44ba-9563-a46a166c3758", "https://usequarter.com")).toBe(true);
    expect(namedInHandover("652c6903-e60f-44ba-9563-a46a166c3758", "https://monex.usequarter.com")).toBe(true);
    expect(namedInHandover("652c6903-e60f-44ba-9563-a46a166c3758", "https://usequarter.com.evil.dev")).toBe(false);
    expect(namedInHandover("652c6903-e60f-44ba-9563-a46a166c3758", "http://usequarter.com")).toBe(false);
    // The dashboard's support staff member is Quarter's own too; anything else is not.
    expect(namedInHandover("3b9aa675-46df-429b-ac41-be29f6a1d281", "https://usequarter.com")).toBe(true);
    expect(namedInHandover("3b9aa675-46df-429b-ac41-be29f6a1d281", "https://usequarter.com.evil.dev")).toBe(false);
    expect(namedInHandover("2ef38810-4f4e-4ad0-aadb-334ef2452c03", "https://usequarter.com")).toBe(false);
    expect(chatAllowedOn(tari, "https://monex.usequarter.com")).toBe(true);
    expect(chatAllowedOn(tari, "https://id-preview--abc.lovable.app")).toBe(true);
  });
  it("stays away from an address that is not listed, where the chat would be a broken box", () => {
    expect(chatAllowedOn(tari, "https://usequarter.com")).toBe(false);
    expect(chatAllowedOn(quarter, "http://localhost:8080")).toBe(false);
    expect(chatAllowedOn(quarter, "https://usequarter.com.evil.example")).toBe(false);
    expect(chatAllowedOn(quarter, "http://usequarter.com")).toBe(false);
    expect(chatAllowedOn(quarter, "not an address")).toBe(false);
    expect(chatAllowedOn("frame-ancestors 'none'", "https://usequarter.com")).toBe(false);
  });
  it("shows anywhere when Custard AI sets no list", () => {
    expect(chatAllowedOn(null, "https://banking.monex.example")).toBe(true);
    expect(chatAllowedOn("default-src 'self'", "https://banking.monex.example")).toBe(true);
  });
});

describe("a business's own co-founder", () => {
  const monex = "bc4a6935-421d-4f8d-aa50-fb8e6adb8ab6", paynaija = "69c99a6f-a69a-4de1-8f8a-e1feae81b78a";
  const list = { ok: true, partners: [
    { workspace_id: monex, name: "Monex", executive: { id: "x", name: "John" }, activity: { conversations_7d: 0, conversations_30d: 7, open_cases: 0, open_follow_ups: 0, last_conversation_at: "2026-12-06" } },
    { workspace_id: paynaija, name: "PayNaija", executive: { id: "y", name: "Ada <b>" }, activity: { conversations_7d: 2, conversations_30d: 3, open_cases: 1, open_follow_ups: 1 } },
  ] };
  it("opens only Custard AI's own co-founder screen, with its pass", () => {
    const pass = "p".repeat(40);
    expect(chiefUrl(`https://custardai.dev/embed/chief?pass=${pass}`)).toBe(`https://custardai.dev/embed/chief?pass=${pass}`);
    expect(chiefUrl(`https://custardai.dev/embed/chief?t=${pass}`)).toBe(`https://custardai.dev/embed/chief?t=${pass}`);
    for (const bad of [`https://custardai.dev.evil.io/embed/chief?pass=${pass}`, `http://custardai.dev/embed/chief?pass=${pass}`, `https://custardai.dev/app?pass=${pass}`, "https://custardai.dev/embed/chief", "https://custardai.dev/embed/chief?pass=short", `javascript:alert(1)`, null, 5]) expect(chiefUrl(bad)).toBeNull();
  });
  it("reads each business's own figures, never another's", () => {
    expect(helperActivity(list, monex)).toEqual({ conversations_week: 0, conversations_month: 7, open_cases: 0, follow_ups: 0 });
    expect(helperActivity(list, paynaija.toUpperCase())).toEqual({ conversations_week: 2, conversations_month: 3, open_cases: 1, follow_ups: 1 });
    expect(helperActivity(list, "00000000-0000-4000-8000-000000000000")).toBeNull();
    expect(helperActivity(null, monex)).toBeNull();
  });
  it("uses the co-founder's own name, cleaned, or a plain one", () => {
    expect(cofounderName(list, monex)).toBe("John");
    expect(cofounderName(list, paynaija)).toBe("Ada b");
    expect(cofounderName(list, "00000000-0000-4000-8000-000000000000")).toBe("Your business intelligence");
  });
});

describe("conversations and cases", () => {
  const agent = "27250596-A027-47a6-95a9-1daa5ff17937", conv = "3fa85f64-5717-4562-b3fc-2c963f66afa6", kase = "9a8b7c6d-5e4f-3a2b-1c0d-ef0123456789";
  it("keeps a finished conversation once, with the helper it was with and none of its words", () => {
    const n = { event: "conversation.finished", conversation_id: conv, agent_id: agent, summary: "asked about a card", customer: { name: "Jane Doe" }, transcript: [{ role: "user", text: "hello" }] };
    const a = readNotice(n, "h1"), b = readNotice({ ...n, summary: "sent again" }, "h2");
    expect(a).toEqual({ event: "conversation.finished", workspace_id: null, level: null, balance_cents: null, threshold_cents: null, covered_cents: null, currency: null, dedupe_key: `conversation:${conv}`, agent_id: agent.toLowerCase() });
    expect(b?.dedupe_key).toBe(a?.dedupe_key);
  });
  it("keeps a case opening and its closing as two notices, each once", () => {
    expect(readNotice({ event: "case.opened", case_id: kase, subject: "Card declined" }, "h1")?.dedupe_key).toBe(`case.opened:${kase}`);
    expect(readNotice({ event: "case.resolved", case_id: kase }, "h2")?.dedupe_key).toBe(`case.resolved:${kase}`);
  });
});
