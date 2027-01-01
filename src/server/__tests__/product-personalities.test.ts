import { describe, expect, it } from "vitest";
import { pickProductPersonality, PRODUCT_PERSONALITY_IDS } from "@/server/design/product-personalities";
import { pickLayoutArchetype } from "@/server/design/layout-archetypes";
import { resolvePackageForIntent } from "@/server/design-systems/authority";
import { productPrompt } from "@/server/rails/product";
import { offersOf } from "@/lib/quarter-app-catalogue";
const OFFERS = offersOf({ product_type: null, parts: [] });

const saas = "Build a SaaS for invoicing small agencies";

describe("product personalities", () => {
  it("a brief that names no style gets only crisp light, bold colour-led or sleek dark", () => {
    const ids = new Set(Array.from({ length: 60 }, (_, i) => pickProductPersonality(saas, `project-${i}`)!.id));
    expect([...ids].sort()).toEqual(["enterprise", "midnight", "vivid"]);
    expect(PRODUCT_PERSONALITY_IDS).toContain("terminal");
  });

  it("a financial product is never given a monospace or poster look by chance", () => {
    const quarter = productPrompt({ name: "Toluwase LFRZ Ventures", brief: "A marketplace where traders sell and get paid", parts: null, bank: "https://usequarter.com/bank/toluwase", offers: OFFERS });
    const banned = new Set(["brutalist", "kinetic", "monolith", "bloom"]);
    for (const brief of [quarter, "A fintech app for sending money", "A bank for small businesses in Lagos", "an online marketplace for traders"]) {
      for (let i = 0; i < 60; i++) {
        const slug = resolvePackageForIntent(brief, { seed: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}` })!.pkg.meta.slug;
        if (brief.includes("marketplace for traders")) expect(["brutalist", "kinetic", "monolith"]).not.toContain(slug);
        else expect(banned.has(slug), `${slug} for ${brief.slice(0, 40)}`).toBe(false);
      }
    }
  });

  it("the person's own words still reach the loud looks", () => {
    expect(resolvePackageForIntent("a brutalist fintech landing page", { seed: "x" })!.pkg.meta.slug).toBe("brutalist");
    expect(pickProductPersonality("A SaaS like Raycast", "x")!.id).toBe("kinetic");
  });

  it("one project always keeps its personality", () => {
    expect(pickProductPersonality(saas, "p1")!.id).toBe(pickProductPersonality(saas, "p1")!.id);
  });

  it("reference words win: 'like Linear' gives the terminal personality", () => {
    expect(pickProductPersonality("A SaaS like Linear for bug tracking", "x")!.id).toBe("terminal");
    expect(pickProductPersonality("A SaaS like Stripe for payouts", "x")!.id).toBe("enterprise");
  });

  it("layout and look follow the same personality", () => {
    const p = pickProductPersonality(saas, "seed-7")!;
    expect(pickLayoutArchetype(saas, "seed-7")).toBe(p.layout);
    expect(resolvePackageForIntent(saas, { seed: "seed-7" })!.pkg.meta.slug).toBe(p.look);
  });

  it("non-software briefs are untouched", () => {
    expect(pickProductPersonality("A wig salon in Lagos", "x")).toBeNull();
    expect(resolvePackageForIntent("hospital patient dashboard", { seed: "x" })!.pkg.meta.slug).toBe("haven");
  });
});

describe("first-screen findings", () => {
  it("are repaired as visual problems, never filed as advice or treated as an outage", async () => {
    const { partitionVerificationDefects } = await import("@/lib/verification-report");
    const finding = "/: first screen: the main headline wraps to 7 lines at 1280px wide (at most 3 reads well). Shorten it to 4-9 words, then reduce its size if it still wraps.";
    const p = partitionVerificationDefects([finding, "/about: page scrolls horizontally (500px wide in a 390px viewport)"]);
    expect(p.visual).toEqual([finding]);
    expect(p.blocking).toEqual([]);
  });
});
