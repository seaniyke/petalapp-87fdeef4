/**
 * Quarter's own sign-up and password-reset emails. They are made and sent by Quarter through Resend, so no
 * sign-in email leaves from another service. Pure rules only; the work is in quarter-auth.server.ts.
 */
import { z } from "zod";
import { isPrivateHost } from "@/server/public-origin";
import { isQuarterHost } from "./console";

const Email = z.string().trim().toLowerCase().max(200).regex(/^[^\s@<>,;"']+@[^\s@<>,;"']+\.[a-z]{2,24}$/, "an email address");
export const ResetInput = z.object({ email: Email });
export const SignUpInput = z.object({ email: Email, password: z.string().min(8).max(200) });

/** At most this many sign-in emails to one address, and in all, in an hour. A ceiling on what an open form can send. */
export const AUTH_PER_ADDRESS_HOUR = 3;
export const AUTH_ALL_HOUR = 200;
export const mayEmail = (toAddress: number, inAll: number): boolean => toAddress < AUTH_PER_ADDRESS_HOUR && inAll < AUTH_ALL_HOUR;

/**
 * The address a link in the email opens. Never the caller's choice: the page's own address when that is
 * Quarter's, a preview or a local run, and Quarter's dashboard address otherwise.
 */
export function authOrigin(requestUrl: string, env: Record<string, string | undefined>): string {
  const fallback = (env["QUARTER_DASHBOARD_ORIGIN"] || "https://usequarter.com").replace(/\/+$/, "");
  try {
    const u = new URL(requestUrl), host = u.hostname.toLowerCase();
    if (isPrivateHost(host)) return u.origin;
    if (u.protocol === "https:" && (isQuarterHost(host) || host.endsWith(".lovable.app"))) return u.origin;
  } catch { /* an unreadable address uses Quarter's */ }
  return fallback;
}

export type AuthPage = "reset-password" | "confirm-email";
/** The link carries a one-time proof that the page itself hands in, so opening the link alone changes nothing. */
export const authLink = (origin: string, page: AuthPage, tokenHash: string): string => `${origin}/${page}?token_hash=${encodeURIComponent(tokenHash)}`;

export type SignUpResult = { ok: true } | { ok: false; code: "registered" | "password" | "busy" | "unavailable" };
/** Why the sign-in service refused a new account, from its own words. */
export function signUpRefusal(code: unknown, message: unknown): "registered" | "password" | "unavailable" {
  const text = `${typeof code === "string" ? code : ""} ${typeof message === "string" ? message : ""}`.toLowerCase();
  if (text.includes("registered") || text.includes("email_exists") || text.includes("user_already_exists")) return "registered";
  return text.includes("password") ? "password" : "unavailable";
}
