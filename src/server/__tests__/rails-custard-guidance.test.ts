import { describe, expect, it } from "vitest";
import { COFOUNDER_TOOLS, GUIDANCE, actionsBody, guidanceBody, knowledgeMatches } from "../rails/custard-guidance";
import { parseRequest, BRIDGE } from "@/lib/guide-bridge";

describe("what Quarter sends each business's co-founder", () => {
  it("keeps the business's own entries and rewrites only Quarter's three, for the co-founder only", () => {
    const body = guidanceBody({ ok: true, items: [
      { key: "customer-not-offered", title: "Not available", content: "x", category: "service", internal: false, synced_at: "t" },
      { key: "get-paid", title: "old", content: "old", internal: true },
    ] });
    expect(body?.items.map((i) => i["key"])).toEqual(["customer-not-offered", ...GUIDANCE.map((g) => g.key)]);
    expect(body?.items[0]).toEqual({ key: "customer-not-offered", title: "Not available", content: "x", category: "service", internal: false });
    expect(body?.items.slice(1).every((i) => i["internal"] === true)).toBe(true);
    expect(body?.items.find((i) => i["key"] === "get-paid")?.["content"]).not.toBe("old");
  });
  it("sends nothing when the business's entries could not be read", () => {
    expect(guidanceBody(null)).toBeNull();
    expect(guidanceBody({ ok: false, items: [] })).toBeNull();
    expect(guidanceBody({ ok: true, items: [{ key: "a" }] })).toBeNull();
  });
  it("requires all saved and preserved entries to read back in full, co-founder only", () => {
    const body = guidanceBody({ ok: true, items: [{ key: "business", title: "Own facts", content: "Keep these", internal: false }] })!;
    expect(knowledgeMatches({ ok: true, items: [...body.items].reverse() }, body)).toBe(true);
    expect(knowledgeMatches({ ok: true, items: body.items.slice(0, -1) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: true, items: body.items.map((i) => ({ ...i, content: String(i["content"]).slice(0, 20) })) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: true, items: body.items.map((i) => ({ ...i, internal: false })) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: true, items: body.items.map((i) => ({ ...i, key: "duplicate" })) }, body)).toBe(false);
    expect(knowledgeMatches({ ok: false, items: body.items }, body)).toBe(false);
  });
  it("offers only tabs the dashboard accepts, Get paid among them", () => {
    const tabs = COFOUNDER_TOOLS.find((t) => t.name === "quarter_partner_action")?.parameters.properties["tab"]?.enum ?? [];
    expect(tabs).toContain("get_paid");
    for (const tab of tabs) {
      const r = parseRequest({ type: BRIDGE.action, tool: "quarter_partner_action", request_id: "xa_m3x9k2ab", parameters: { tab } }, "partner_dashboard");
      expect(r.ok).toBe(true);
    }
  });
  it("never replaces a list holding an action Quarter does not know", () => {
    expect(actionsBody({ ok: true, actions: [{ name: "quarter_partner_action" }, { name: "something_else" }] })).toBeNull();
    expect(actionsBody({ ok: true, actions: [] })?.tools).toHaveLength(6);
    expect(JSON.stringify(actionsBody({ ok: true, actions: [] }))).not.toContain("integer");
  });
});
