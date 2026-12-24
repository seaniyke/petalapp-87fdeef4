import { describe, expect, it } from "vitest";
import { campaignAudience, CampaignInput, isQuarterAuthUrl, quarterUnsubscribeEmail, quarterUnsubscribeToken, replaceableBy } from "../rails/quarter-email";

const SECRET = "test-only-quarter-signing-secret";

describe("Quarter Resend auth routing", () => {
  it("recognises only auth returns to the partner dashboard or password recovery", () => {
    expect(isQuarterAuthUrl("https://example.com/auth/v1/verify?token=abc&type=signup&redirect_to=https%3A%2F%2Fusequarter.com%2Fdashboard")).toBe(true);
    expect(isQuarterAuthUrl("https://example.com/auth/v1/verify?token=abc&type=recovery&redirect_to=http%3A%2F%2Flocalhost%3A8080%2Freset-password")).toBe(true);
    expect(isQuarterAuthUrl("https://example.com/auth/v1/verify?token=abc&type=signup&redirect_to=https%3A%2F%2Fbuildwithpetal.com%2Fbuilder")).toBe(false);
    expect(isQuarterAuthUrl("https://example.com/auth/v1/verify?token=abc&type=signup")).toBe(false);
  });
});

describe("Quarter marketing opt-out links", () => {
  it("round-trips a signed address and rejects any changed token", () => {
    const token = quarterUnsubscribeToken("Owner@Example.com", SECRET);
    expect(quarterUnsubscribeEmail(token, SECRET)).toBe("owner@example.com");
    expect(quarterUnsubscribeEmail(`${token.slice(0, -2)}xx`, SECRET)).toBe(null);
    expect(quarterUnsubscribeEmail(token, "another-secret")).toBe(null);
  });
});

describe("Quarter campaign audience and content", () => {
  it("deduplicates addresses and removes every suppressed recipient", () => {
    const result = campaignAudience([
      { id: "1", name: "One", marketing_email: "one@example.com" },
      { id: "2", name: "Duplicate", marketing_email: "ONE@example.com" },
      { id: "3", name: "Blocked", marketing_email: "blocked@example.com" },
      { id: "4", name: "Two", marketing_email: "two@example.com" },
    ], new Set(["blocked@example.com"]));
    expect(result.recipients.map((r) => r.id)).toEqual(["1", "4"]);
    expect(result.suppressed).toBe(1);
  });

  it("requires a safe https button address and its label", () => {
    expect(CampaignInput.safeParse({ subject: "New at Quarter", body_text: "A useful update for partners.", link_url: "javascript:alert(1)", link_label: "Open" }).success).toBe(false);
    expect(CampaignInput.safeParse({ subject: "New at Quarter", body_text: "A useful update for partners.", link_url: "https://usequarter.com/quarter", link_label: "See what is new" }).success).toBe(true);
  });
});

describe("Quarter email log: delivery events only move a record forward", () => {
  it("a late 'sent' event never undoes delivered, bounced or complained", () => {
    const from = replaceableBy("accepted") ?? [];
    expect(from).toContain("accepted");
    for (const final of ["delivered", "bounced", "complained"]) expect(from).not.toContain(final);
  });
  it("'delivered' replaces accepted but never a bounce or a complaint", () => {
    const from = replaceableBy("delivered") ?? [];
    expect(from).toContain("accepted");
    expect(from).not.toContain("bounced");
    expect(from).not.toContain("complained");
  });
  it("a bounce or a complaint is always recorded", () => {
    expect(replaceableBy("bounced")).toBeNull();
    expect(replaceableBy("complained")).toBeNull();
  });
});
