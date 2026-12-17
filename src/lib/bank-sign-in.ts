/**
 * What a bank's customer may type to sign in: their email address or their username. Pure, shared by the
 * sign-in screen (to know when "Continue" makes sense) and the server (which decides again, with its own rules).
 */
const TAKEN_NAMES = new Set(["admin", "support", "help", "bank", "quarter", "security", "official", "staff", "system", "root", "customer", "account"]);

/** A customer's username at one business: 3 to 20 letters, numbers or underscores, starting with a letter. A leading @ is ignored. */
export function usernameOf(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().replace(/^@/, "").toLowerCase() : "";
  return /^[a-z][a-z0-9_]{2,19}$/.test(s) && !TAKEN_NAMES.has(s) ? s : null;
}

export type SignInId = { kind: "email"; email: string } | { kind: "username"; username: string };

export function signInId(v: unknown): SignInId | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.indexOf("@") > 0) return s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) ? { kind: "email", email: s.toLowerCase() } : null;
  const u = usernameOf(s);
  return u ? { kind: "username", username: u } : null;
}

/** Typing a username: lower case, only the characters a username may hold. */
export const usernameTyped = (v: string): string => v.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
