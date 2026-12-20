import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mailBrand, senderHeader } from "../mail-sender";
import { AUTH_ALL_HOUR, AUTH_PER_ADDRESS_HOUR, authLink, authOrigin, mayEmail, ResetInput, signUpRefusal, SignUpInput } from "../rails/quarter-auth";

const ENV = { QUARTER_RESEND_FROM_ADDRESS: "Quarter <hello@usequarter.com>", RESEND_FROM_ADDRESS: "Petal <noreply@buildwithpetal.com>" };

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

describe("every email leaves through Resend", () => {
  it("no code hands an email to the queue or lets the sign-in service send one", () => {
    // The old queue worker and the generated database types are the only places these names may remain.
    const allowed = [/routes\/lovable\/email\/queue\/process\.ts$/, /integrations\/supabase\/types\.ts$/, /__tests__\//];
    // Text Petal writes into the apps it builds is not Petal sending email.
    const generated = [/server\/backend-kit\.ts$/, /server\/shared-backend-kit\.ts$/, /server\/examples-pack\.ts$/, /server\/scaffold-kit/, /server\/generate\.server\.ts$/, /server\/dynamic-prompts\.server\.ts$/];
    const offenders: string[] = [];
    for (const path of files("src")) {
      if (allowed.some((r) => r.test(path))) continue;
      const text = readFileSync(path, "utf8");
      if (/enqueue_email|sendLovableEmail/.test(text)) offenders.push(`${path}: queue`);
      if (!generated.some((r) => r.test(path)) && /supabase\.auth\.(resetPasswordForEmail|signUp|signInWithOtp|resend)\(/.test(text)) offenders.push(`${path}: sign-in service email`);
    }
    expect(offenders).toEqual([]);
  });

  it("sends Quarter and customer emails from Quarter's address and the rest from Petal's", () => {
    for (const name of ["customer-sign-in-code", "customer-alert", "quarter-business-welcome", "crypto-orders-waiting"]) expect(mailBrand(name)).toBe("quarter");
    for (const name of ["ai-gateway-down", "partner-low-balance", "payment-success"]) expect(mailBrand(name)).toBe("petal");
    expect(senderHeader("quarter", null, ENV)).toBe("Quarter <hello@usequarter.com>");
    expect(senderHeader("quarter", "Monex", ENV)).toBe("Monex <hello@usequarter.com>");
    expect(senderHeader("petal", null, ENV)).toBe("Petal <noreply@buildwithpetal.com>");
  });

  it("never lets a sender name carry a second address, and sends nothing without a sender", () => {
    expect(senderHeader("quarter", "Evil <x@evil.com>", ENV)).toBe("Evil xevil.com <hello@usequarter.com>");
    expect(senderHeader("petal", null, {})).toBe(null);
    expect(senderHeader("quarter", null, { QUARTER_RESEND_FROM_ADDRESS: "not an address" })).toBe(null);
  });
});

describe("Quarter's own sign-up and reset emails", () => {
  it("opens links on Quarter's address, never one the caller chose", () => {
    expect(authOrigin("https://usequarter.com/_serverFn/x", {})).toBe("https://usequarter.com");
    expect(authOrigin("https://www.usequarter.com/x", {})).toBe("https://www.usequarter.com");
    expect(authOrigin("http://localhost:8080/x", {})).toBe("http://localhost:8080");
    expect(authOrigin("https://evil.example/x", {})).toBe("https://usequarter.com");
    expect(authOrigin("https://usequarter.com.evil.example/x", {})).toBe("https://usequarter.com");
    expect(authOrigin("https://bank.monex.ng/x", { QUARTER_DASHBOARD_ORIGIN: "https://usequarter.com/" })).toBe("https://usequarter.com");
    expect(authLink("https://usequarter.com", "reset-password", "a b")).toBe("https://usequarter.com/reset-password?token_hash=a%20b");
  });

  it("stops at three emails to one address and at the hourly total", () => {
    expect(mayEmail(0, 0)).toBe(true);
    expect(mayEmail(AUTH_PER_ADDRESS_HOUR - 1, 0)).toBe(true);
    expect(mayEmail(AUTH_PER_ADDRESS_HOUR, 0)).toBe(false);
    expect(AUTH_PER_ADDRESS_HOUR).toBe(3);
    expect(mayEmail(0, AUTH_ALL_HOUR)).toBe(false);
  });

  it("accepts only a real address and a password of eight characters or more", () => {
    expect(ResetInput.parse({ email: " Owner@Example.com " }).email).toBe("owner@example.com");
    expect(ResetInput.safeParse({ email: "a@b.c, x@evil.com" }).success).toBe(false);
    expect(SignUpInput.safeParse({ email: "owner@example.com", password: "short" }).success).toBe(false);
    expect(SignUpInput.safeParse({ email: "owner@example.com", password: "long-enough" }).success).toBe(true);
  });

  it("tells an owner apart from a weak password and a fault", () => {
    expect(signUpRefusal("email_exists", "A user with this email address has already been registered")).toBe("registered");
    expect(signUpRefusal("weak_password", "Password should be at least 8 characters")).toBe("password");
    expect(signUpRefusal(undefined, "Database error")).toBe("unavailable");
  });
});
