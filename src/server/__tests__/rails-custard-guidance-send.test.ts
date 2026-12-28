import { afterEach, describe, expect, it, vi } from "vitest";
import { sendGuidance } from "../rails/custard-api.server";
import { GUIDANCE_VERSION } from "../rails/custard-guidance";

const PARTNER = "7b0c1f6e-0f0a-4c57-9a55-0d6c6b8f2a11", WORKSPACE = "a36ca2de-1111-4222-8333-444455556666";
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

function setup(mode: "complete" | "truncated" | "private_lost" | "throw") {
  vi.stubEnv("QUARTER_CUSTARD_API_KEY", "fixture-only-not-a-real-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
  let version: number | null = 4;
  const updates: (number | null)[] = [];
  const sb = { from: () => ({ update: (v: { custard_guidance_version: number | null }) => {
    const q = { eq: () => q, or: () => q, select: () => q,
      maybeSingle: async () => { version = v.custard_guidance_version; updates.push(version); return { data: { id: PARTNER } }; },
      then: (resolve: (v: unknown) => unknown) => { version = v.custard_guidance_version; updates.push(version); return Promise.resolve(resolve({ error: null })); },
    };
    return q;
  } }) };
  let saved = [{ key: "business-facts", title: "The business", content: "Its own private facts", internal: true, category: "service" }];
  const fetcher = vi.fn(async (input: string, init: RequestInit) => {
    const knowledge = input.endsWith("/knowledge");
    if (init.method === "PUT") {
      if (knowledge) saved = (JSON.parse(String(init.body)) as { items: typeof saved }).items;
      return Response.json({ ok: true });
    }
    if (!knowledge) return Response.json({ ok: true, actions: [] });
    if (saved.length > 1 && mode === "throw") throw new Error("readback unavailable");
    const items = saved.length < 2 || mode === "complete" || mode === "throw" ? saved : saved.map((i) => mode === "truncated" ? { ...i, content: i.content.slice(0, 20) } : { ...i, internal: false });
    return Response.json({ ok: true, items });
  });
  vi.stubGlobal("fetch", fetcher);
  return { sb, updates, fetcher, version: () => version };
}

describe("co-founder guidance delivery", () => {
  it("counts the new version only after reading all entries back intact", async () => {
    const state = setup("complete");
    await sendGuidance(state.sb, PARTNER, WORKSPACE, 4);
    expect(state.updates).toEqual([GUIDANCE_VERSION]);
    expect(state.fetcher).toHaveBeenCalledTimes(5);
  });
  for (const mode of ["truncated", "private_lost", "throw"] as const) {
    it(`releases the claim so an incomplete ${mode} save can be retried`, async () => {
      const state = setup(mode);
      await sendGuidance(state.sb, PARTNER, WORKSPACE, 4);
      expect(state.version()).toBe(4);
      expect(state.updates).toEqual([GUIDANCE_VERSION, 4]);
    });
  }
  it("does not resend an already confirmed version", async () => {
    const state = setup("complete");
    await sendGuidance(state.sb, PARTNER, WORKSPACE, GUIDANCE_VERSION);
    expect(state.updates).toEqual([]);
    expect(state.fetcher).not.toHaveBeenCalled();
  });
});