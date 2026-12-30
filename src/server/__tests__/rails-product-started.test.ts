import { describe, expect, it } from "vitest";
import { render } from "@react-email/render";
import * as React from "react";
import { productReadyKey, productStartedKey } from "@/server/rails/product";
import { QuarterProductStartedEmail, productStartedSubject } from "@/lib/email-templates/quarter-account";

describe("the email sent when a build starts", () => {
  const data = { businessName: "Queens Savers", dashboard: "https://usequarter.com/dashboard" };

  it("is one email per business, separate from the ready email", () => {
    expect(productStartedKey("abc")).toBe("quarter-product-started-abc");
    expect(productStartedKey("abc")).not.toBe(productReadyKey("abc"));
  });

  it("says the build has started and that Quarter will say when it is ready", async () => {
    const text = await render(React.createElement(QuarterProductStartedEmail, data), { plainText: true });
    expect(productStartedSubject(data)).toBe("We have started building Queens Savers");
    expect(text).toMatch(/your build has started/i);
    expect(text).toContain("We will email you the moment it is ready to view.");
    expect(text).toContain("https://usequarter.com/dashboard");
  });

  it("asks for no money and nothing to do", async () => {
    const text = await render(React.createElement(QuarterProductStartedEmail, data), { plainText: true });
    expect(text).toContain("Free");
    expect(text).toContain("There is nothing you need to do.");
    expect(text).not.toMatch(/\$|top up|credit/i);
  });
});
