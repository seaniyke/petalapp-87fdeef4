import { describe, expect, it } from "vitest";
import { forbiddenParts, HOUSE_RULES, leakedWording, polishPrompt, productColor, productPrompt, productStyle } from "@/server/rails/product";
import { brandOverrides, contrast, readableOn, TEXT_CONTRAST, SHAPE_CONTRAST } from "@/server/design-systems/brand";
import { renderTokenBlock } from "@/server/design-systems/apply";
import { visualsFromPackage } from "@/server/design-systems/authority";
import { getDesignSystem } from "@/server/design-systems/registry";
import { sanitizeStyleChoice } from "@/server/design/style-catalog";
import { isFirstScreenDefect, partitionVerificationDefects } from "@/lib/verification-report";
import { offersOf } from "@/lib/quarter-app-catalogue";
const OFFERS = offersOf({ product_type: null, parts: [] });

const file = (path: string, content: string) => ({ path, content });

describe("what a built product must never contain", () => {
  it("the builder is told: no admin, no forms of its own", () => {
    const prompt = productPrompt({ name: "Ajo Circle", brief: "Group savings for market traders.", parts: null, bank: "https://usequarter.com/bank/ajo", offers: OFFERS });
    for (const rule of HOUSE_RULES) expect(prompt).toContain(rule);
    expect(prompt).toContain("no admin, back office, staff area or owner's dashboard");
    expect(prompt).toContain("No sign-in form, password box, PIN box");
  });
  it("an admin page is a finding, by its file or by its words", () => {
    expect(forbiddenParts([file("src/routes/admin.tsx", "export default 1")])[0]).toContain(": admin: ");
    expect(forbiddenParts([file("src/routes/admin/customers.tsx", "x")])[0]).toContain(": admin: ");
    expect(forbiddenParts([file("src/pages/BackOffice.tsx", "x")])[0]).toContain(": admin: ");
    expect(forbiddenParts([file("src/routes/index.tsx", "<a href='/x'>Open the admin panel</a>")])[0]).toContain(": admin: ");
  });
  it("a page that only previews the app is not an admin", () => {
    expect(forbiddenParts([file("src/routes/dashboard.tsx", "<h1>See your group</h1>"), file("src/routes/index.tsx", "<p>Manage your savings with friends.</p>")])).toEqual([]);
  });
  it("a password, PIN, code, card or identity field is a finding; an amount field is not", () => {
    expect(forbiddenParts([file("src/routes/sign-in.tsx", '<input type="password" />')])[0]).toContain(": own form: ");
    expect(forbiddenParts([file("src/components/Pay.tsx", '<Input placeholder="Card number" />')])[0]).toContain(": own form: ");
    expect(forbiddenParts([file("src/components/Pin.tsx", '<input name="pin" inputMode="numeric" />')])[0]).toContain(": own form: ");
    expect(forbiddenParts([file("src/components/Kyc.tsx", '<input aria-label="Your BVN" />')])[0]).toContain(": own form: ");
    expect(forbiddenParts([file("src/components/Calc.tsx", '<input type="number" name="amount" placeholder="Daily amount" />')])).toEqual([]);
  });
  it("the builder's own kit files are not read", () => {
    expect(forbiddenParts([file("src/components/ui/input-otp.tsx", '<input autoComplete="one-time-code" />'), file("src/integrations/backend/auth.tsx", '<input type="password" />')])).toEqual([]);
  });
  it("a provider's name or a demo notice is a wording finding", () => {
    expect(leakedWording([file("src/routes/index.tsx", "<p>Accounts by Safe Haven</p>")])[0]).toContain("names a provider");
    expect(leakedWording([file("src/routes/index.tsx", "<p>Demo only. Not real money.</p>")])[0]).toContain("demo notice");
  });
  it("a correction is told how each of these is measured", () => {
    const sent = polishPrompt(["/ (390px): colour contrast: \"Open an account\" is #0a0b0d text on #c2410c, 3.8 to 1 where 4.5 to 1 is needed.", "src/routes/admin.tsx: admin: the website has a \"admin\" page.", "src/routes/x.tsx: own form: the website has a field"]);
    expect(sent).toContain("How readability is measured");
    expect(sent).toContain("no file under the pages folder may be named admin");
    expect(sent).toContain("Remove the field and whatever submits it");
  });
});

describe("a business's own colour on its website", () => {
  it("is the brand colour first, then the app design's colour, as in the customer app", () => {
    expect(productColor({ brand_color: "#FF3A30", app_design: { color: "#5B2EE5" } })).toBe("#ff3a30");
    expect(productColor({ brand_color: null, app_design: { color: "#C2410C" } })).toBe("#c2410c");
    expect(productColor({ brand_color: "red", app_design: null })).toBeNull();
    expect(productStyle(null, null, "a", "#c2410c").brand).toBe("#c2410c");
    expect("brand" in productStyle(null, null, "a", null)).toBe(false);
    expect(sanitizeStyleChoice({ brand: "#C2410C" })).toEqual({ brand: "#c2410c" });
    expect(sanitizeStyleChoice({ brand: "javascript:1" })).toBeNull();
  });
  it("always gets a text colour that reads on it, whatever the colour", () => {
    for (let i = 0; i < 4096; i += 7) {
      const hex = `#${((i >> 8) & 15).toString(16).repeat(2)}${((i >> 4) & 15).toString(16).repeat(2)}${(i & 15).toString(16).repeat(2)}`;
      expect(contrast(hex, readableOn(hex))).toBeGreaterThanOrEqual(TEXT_CONTRAST);
    }
    // The pair that shipped on Queens Savers: near-black on this orange measured 3.8 to 1.
    expect(readableOn("#c2410c")).toBe("#ffffff");
  });
  it("is installed as the primary colour on every look, readable and visible on light and dark", () => {
    for (const slug of ["obsidian", "vivid", "meridian", "bloom", "kinetic", "substrate", "atelier", "monolith"]) {
      const pkg = getDesignSystem(slug)!;
      expect(pkg, slug).toBeTruthy();
      for (const brand of ["#c2410c", "#ff3a30", "#1f2937", "#f5f5f0", "#5b2ee5"]) {
        const o = brandOverrides(pkg, pkg.meta.default_accent, brand)!;
        for (const mode of [o.light, o.dark].filter(Boolean) as Array<Record<string, string>>) {
          expect(contrast(mode["primary"]!, mode["primary-foreground"]!), `${slug} ${brand}`).toBeGreaterThanOrEqual(TEXT_CONTRAST);
        }
        const block = renderTokenBlock(pkg, pkg.meta.default_accent, brand);
        expect(block).toContain(`brand=${brand}`);
        expect(block).toContain(`--primary-foreground: ${o.light["primary-foreground"]}`);
      }
      // A colour that would vanish into a white page is moved until it can be seen; one that stands out is kept as it is.
      const pale = brandOverrides(pkg, pkg.meta.default_accent, "#fefefe")!;
      expect(contrast(pale.light["primary"]!, "#ffffff") >= SHAPE_CONTRAST || slug === "obsidian").toBe(true);
    }
    const vivid = getDesignSystem("vivid")!;
    expect(brandOverrides(vivid, vivid.meta.default_accent, "#c2410c")!.light["primary"]).toBe("#c2410c");
    expect(visualsFromPackage(vivid, vivid.meta.default_accent, "#c2410c").package).toEqual({ systemId: "vivid", accent: vivid.meta.default_accent, brand: "#c2410c" });
    expect(visualsFromPackage(vivid, vivid.meta.default_accent).package).toEqual({ systemId: "vivid", accent: vivid.meta.default_accent });
  });
  it("a measured contrast finding is a design finding, never advice", () => {
    const f = "/ (390px): colour contrast: \"Open an account\" is #0a0b0d text on #c2410c, 3.8 to 1 where 4.5 to 1 is needed at 390px wide.";
    expect(isFirstScreenDefect(f)).toBe(true);
    expect(partitionVerificationDefects([f]).visual).toContain(f);
  });
});
