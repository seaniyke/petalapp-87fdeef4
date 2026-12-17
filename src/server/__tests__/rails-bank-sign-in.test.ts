import { describe, expect, it } from "vitest";
import { GOOGLE_FRESH_MINUTES, googleProof, signInId, usernameOf } from "../rails/bank";

describe("what a customer may type to sign in", () => {
  it("takes an email address", () => {
    expect(signInId(" Ada@Example.com ")).toEqual({ kind: "email", email: "ada@example.com" });
    expect(signInId("ada@")).toBeNull();
    expect(signInId("ada@example")).toBeNull();
  });
  it("takes a username, with or without the @", () => {
    expect(signInId("@Ada_01")).toEqual({ kind: "username", username: "ada_01" });
    expect(signInId("ada_01")).toEqual({ kind: "username", username: "ada_01" });
  });
  it("a username is 3 to 20 letters, numbers or underscores, starting with a letter", () => {
    expect(usernameOf("ab")).toBeNull();
    expect(usernameOf("a".repeat(21))).toBeNull();
    expect(usernameOf("1ada")).toBeNull();
    expect(usernameOf("ada okafor")).toBeNull();
    expect(usernameOf("ada-okafor")).toBeNull();
    expect(usernameOf("a".repeat(20))).toBe("a".repeat(20));
  });
  it("refuses names that pass for the bank itself", () => {
    for (const n of ["admin", "support", "security", "bank"]) expect(usernameOf(n)).toBeNull();
  });
});

describe("Google's word for an email", () => {
  const now = Date.parse("2026-12-17T17:00:00Z");
  const fresh = "2026-12-17T16:58:00Z";
  const user = (over: Record<string, unknown> = {}, identity: Record<string, unknown> = {}) => ({
    email: "ada@example.com", email_confirmed_at: "2026-01-01T00:00:00Z", last_sign_in_at: fresh,
    identities: [{ provider: "google", last_sign_in_at: fresh, identity_data: { email: "Ada@Example.com", email_verified: true, given_name: "Ada", family_name: "Okafor" }, ...identity }],
    ...over,
  });
  it("accepts a Google sign-in for the same address made minutes ago", () => {
    expect(googleProof(user(), now)).toEqual({ email: "ada@example.com", first: "Ada", last: "Okafor" });
  });
  it("refuses an account with no Google sign-in", () => {
    expect(googleProof(user({ identities: [{ provider: "email", identity_data: { email: "ada@example.com" } }] }), now)).toBeNull();
    expect(googleProof(user({ identities: [] }), now)).toBeNull();
  });
  it("refuses a Google sign-in for a different address", () => {
    expect(googleProof(user({}, { identity_data: { email: "someone@else.com", email_verified: true } }), now)).toBeNull();
  });
  it("refuses an address Google has not verified, or an unconfirmed account", () => {
    expect(googleProof(user({}, { identity_data: { email: "ada@example.com", email_verified: false } }), now)).toBeNull();
    expect(googleProof(user({ email_confirmed_at: null }), now)).toBeNull();
  });
  it(`refuses a sign-in older than ${GOOGLE_FRESH_MINUTES} minutes`, () => {
    const old = "2026-12-17T16:49:00Z";
    expect(googleProof(user({ last_sign_in_at: old }, { last_sign_in_at: old }), now)).toBeNull();
    expect(googleProof(user({ last_sign_in_at: null }, { last_sign_in_at: null }), now)).toBeNull();
  });
  it("refuses a fresh password sign-in on an account whose Google sign-in is old", () => {
    expect(googleProof(user({ last_sign_in_at: fresh }, { last_sign_in_at: "2026-12-01T10:00:00Z" }), now)).toBeNull();
  });
  it("accepts a fresh Google sign-in whatever the account's own time says", () => {
    expect(googleProof(user({ last_sign_in_at: null }), now)).not.toBeNull();
  });
  it("refuses nothing-shaped input", () => {
    expect(googleProof(null, now)).toBeNull();
    expect(googleProof({}, now)).toBeNull();
  });
});
