import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { custardGoLink, goLink, isAllowedGoUrl, isAllowedPreviewUrl, isQuarterBankUrl, phonePreviewUrl, quarterBankGoUrl, testflightLink } from "../custard-go";

const PID = "955a00dc-0a1c-40ea-907e-af983697f5a3";

describe("Custard Go phone preview", () => {
  it("phones open the app screens on the project's preview address", () => {
    expect(phonePreviewUrl(PID)).toBe("https://preview--955a00dc0a1c40ea907eaf983697f5a3.sites.custardai.dev/?petal_app=1");
  });
  it("deep link opens that address inside Custard Go", () => {
    expect(custardGoLink(PID)).toBe(`custardgo://open?url=${encodeURIComponent(phonePreviewUrl(PID))}`);
  });
  it("Custard Go only loads Custard preview addresses", () => {
    expect(isAllowedPreviewUrl(phonePreviewUrl(PID))).toBe(true);
    expect(isAllowedPreviewUrl("https://evil.com/?x=preview--a.sites.custardai.dev")).toBe(false);
    expect(isAllowedPreviewUrl("http://preview--a.sites.custardai.dev/")).toBe(false);
    expect(isAllowedPreviewUrl("https://shop.sites.custardai.dev/")).toBe(false);
  });
  it("also opens a business's bank on Quarter's own address, and nothing else there", () => {
    expect(quarterBankGoUrl("monex")).toBe("https://usequarter.com/bank/monex");
    expect(quarterBankGoUrl("Monex Bank")).toBeNull();
    expect(quarterBankGoUrl(null)).toBeNull();
    expect(goLink("https://usequarter.com/bank/monex")).toBe("custardgo://open?url=https%3A%2F%2Fusequarter.com%2Fbank%2Fmonex");
    for (const yes of ["https://usequarter.com/bank/monex", "https://www.usequarter.com/bank/monex/", "https://usequarter.com/bank/monex?petal_app=1"]) expect(isAllowedGoUrl(yes)).toBe(true);
    for (const no of ["https://usequarter.com/dashboard", "https://usequarter.com/bank/monex/extra", "http://usequarter.com/bank/monex", "https://usequarter.com.evil.com/bank/monex", "https://evil.com/bank/monex", "https://user@usequarter.com/bank/monex", "https://usequarter.com:8443/bank/monex"]) expect(isQuarterBankUrl(no)).toBe(false);
    expect(isAllowedGoUrl(phonePreviewUrl(PID))).toBe(true);
  });
  it("the app itself carries the same rule", () => {
    const page = readFileSync("mobile/custard-go/public/index.html", "utf8");
    const rule = new RegExp(page.match(/var ALLOWED=\/(.+)\/;/)![1]!);
    for (const u of ["https://usequarter.com/bank/monex", "https://www.usequarter.com/bank/monex/", "https://usequarter.com/bank/monex?petal_app=1", "https://usequarter.com/dashboard", "https://usequarter.com/bank/monex/extra", "https://usequarter.com.evil.com/bank/monex", phonePreviewUrl(PID), "https://shop.sites.custardai.dev/"]) expect(rule.test(new URL(u).href)).toBe(isAllowedGoUrl(u));
  });
  it("shows the test app's link only when it is Apple's own invitation link", () => {
    expect(testflightLink("https://testflight.apple.com/join/AbC123xy")).toBe("https://testflight.apple.com/join/AbC123xy");
    for (const bad of [undefined, "", "https://testflight.apple.com.evil.com/join/AbC123xy", "http://testflight.apple.com/join/AbC123xy", "https://example.com/join/AbC123xy", "javascript:alert(1)"]) expect(testflightLink(bad)).toBeNull();
  });
});
