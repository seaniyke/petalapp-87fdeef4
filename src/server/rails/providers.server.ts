/**
 * Thin adapters over Safe Haven MFB and Quidax. Credentials come only from
 * process.env (read per call — Workers inject env per request). Every call
 * returns { ok, status, data } and never throws provider details at the
 * caller; the router decides what partners see.
 */

import { issuerFromAssertion, signClientAssertion } from "./safehaven-assertion";

/** `unsent` marks a call that never left this server (not set up, or no sign-in with the provider): certainly nothing happened. */
export type ProviderResult = { ok: boolean; status: number; data: any; unsent?: boolean };

async function call(url: string, init: RequestInit): Promise<ProviderResult> {
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    let data: any = text;
    try { data = JSON.parse(text); } catch { /* keep text */ }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 502, data: { message: e instanceof Error ? e.message : "network error" } };
  }
}

// ───────────────────────── Safe Haven MFB ─────────────────────────

export function safeHavenConfigured(): boolean {
  return Boolean(process.env["SAFEHAVEN_CLIENT_ID"] && (process.env["SAFEHAVEN_PRIVATE_KEY"] || process.env["SAFEHAVEN_CLIENT_ASSERTION"]));
}

export const safeHavenBaseUrl = () => (process.env["SAFEHAVEN_BASE_URL"] || "https://api.sandbox.safehavenmfb.com").replace(/\/$/, "");

// Provider-specific settings override the unified relay; a configured relay
// never falls back to a direct call (including when its token is missing).
type RelayProvider = "SAFEHAVEN" | "QUIDAX" | "SUDO" | "MAPLERAD";
function relaySettings(provider: RelayProvider): { url: string; token: string } | null {
  const specific = process.env[`${provider}_RELAY_URL`];
  const unified = process.env["RAILS_RELAY_URL"];
  if (!specific && !unified) return null;
  return {
    url: specific || `${unified?.replace(/\/$/, "")}/${provider.toLowerCase()}`,
    token: (specific ? process.env[`${provider}_RELAY_TOKEN`] : undefined) || process.env["RAILS_RELAY_TOKEN"] || "",
  };
}

async function providerCall(provider: RelayProvider, base: string, path: string, init: RequestInit): Promise<ProviderResult> {
  const relay = relaySettings(provider);
  if (!relay) return call(`${base}${path}`, init);
  if (!relay.token || !relay.url.startsWith("https://")) return { ok: false, status: 503, data: { message: "relay_not_configured" }, unsent: true };
  const headers = new Headers(init.headers);
  headers.set("X-Relay-Token", relay.token);
  // The relay owns the Quidax credential. Safe Haven's JWT stays in Petal.
  if (provider === "QUIDAX") headers.delete("Authorization");
  return call(`${relay.url.replace(/\/$/, "")}${path}`, { ...init, headers, redirect: "manual" });
}

async function safeHavenAssertion(): Promise<string | undefined> {
  const pem = process.env["SAFEHAVEN_PRIVATE_KEY"];
  const stored = process.env["SAFEHAVEN_CLIENT_ASSERTION"];
  if (!pem) return stored;
  return signClientAssertion({
    privateKeyPem: pem,
    clientId: process.env["SAFEHAVEN_CLIENT_ID"] ?? "",
    issuer: process.env["SAFEHAVEN_ISSUER"] || safeHavenBaseUrl(), // confirmed working issuer (30 Nov 2026)
    audience: safeHavenBaseUrl(),
  });
}

let shToken: { token: string; ibsClientId: string; exp: number } | null = null;

async function safeHavenAuth(): Promise<{ token: string; ibsClientId: string } | ProviderResult> {
  if (shToken && shToken.exp > Date.now() + 30_000) return shToken;
  let assertion: string | undefined;
  try { assertion = await safeHavenAssertion(); } catch { return { ok: false, status: 500, data: { message: "safehaven_key_invalid" } }; }
  const r = await providerCall("SAFEHAVEN", safeHavenBaseUrl(), "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: process.env["SAFEHAVEN_CLIENT_ID"],
      client_assertion: assertion,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    }),
  });
  if (!r.ok || !r.data?.access_token) return { ok: false, status: r.status || 502, data: { message: "safehaven_auth_failed" } };
  shToken = {
    token: r.data.access_token,
    ibsClientId: r.data.ibs_client_id ?? process.env["SAFEHAVEN_CLIENT_ID"] ?? "",
    exp: Date.now() + Number(r.data.expires_in ?? 1800) * 1000,
  };
  return shToken;
}

export async function safeHaven(method: string, path: string, body?: unknown): Promise<ProviderResult> {
  if (!safeHavenConfigured()) return { ok: false, status: 503, data: { message: "safehaven_not_configured" }, unsent: true };
  const auth = await safeHavenAuth();
  if ("ok" in auth) return { ...auth, unsent: true };
  return providerCall("SAFEHAVEN", safeHavenBaseUrl(), path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.token}`, ClientID: auth.ibsClientId },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// ───────────────────────────── Quidax ─────────────────────────────

export function quidaxConfigured(): boolean {
  return Boolean(process.env["QUIDAX_SECRET_KEY"] || relaySettings("QUIDAX"));
}

const qxBase = () => (process.env["QUIDAX_BASE_URL"] || "https://openapi.quidax.io/exchange-open-api/api/v1").replace(/\/$/, "");

export async function quidax(method: string, path: string, body?: unknown): Promise<ProviderResult> {
  // Quidax only accepts allow-listed IPs; Workers have none, so calls go through
  // the fixed-IP relay (which holds the Quidax key) when one is configured.
  if (!quidaxConfigured()) return { ok: false, status: 503, data: { message: "quidax_not_configured" }, unsent: true };
  return providerCall("QUIDAX", qxBase(), path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env["QUIDAX_SECRET_KEY"]}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// ───────────────────────────── Sudo (cards) ─────────────────────────────

export function sudoConfigured(): boolean { return Boolean(process.env["SUDO_API_KEY"]); }
const sudoBase = () => (process.env["SUDO_BASE_URL"] || "https://api.sudo.africa").replace(/\/$/, "");

/** Sudo allow-lists IPs, so live calls go through the fixed-IP relay (Worker holds the key). */
export async function sudo(method: string, path: string, body?: unknown): Promise<ProviderResult> {
  if (!sudoConfigured()) return { ok: false, status: 503, data: { message: "sudo_not_configured" } };
  return providerCall("SUDO", sudoBase(), path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env["SUDO_API_KEY"]}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// ───────────────────────────── Maplerad (USD cards) ─────────────────────────────

export function mapleradConfigured(): boolean { return Boolean(process.env["MAPLERAD_SECRET_KEY"]); }
const mapleradBase = () => (process.env["MAPLERAD_BASE_URL"] || "https://api.maplerad.com/v1").replace(/\/$/, "");

/** Maplerad allow-lists server addresses in production, so live calls go through the fixed-IP relay (Worker holds the key). */
export async function maplerad(method: string, path: string, body?: unknown): Promise<ProviderResult> {
  if (!mapleradConfigured()) return { ok: false, status: 503, data: { message: "maplerad_not_configured" } };
  return providerCall("MAPLERAD", mapleradBase(), path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env["MAPLERAD_SECRET_KEY"]}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// ───────────────────────────── Didit (identity checks) ─────────────────────────────

export function diditConfigured(): boolean { return Boolean(process.env["DIDIT_API_KEY"] && (process.env["DIDIT_IDENTITY_WORKFLOW_ID"] || process.env["DIDIT_WORKFLOW_ID"])); }
const diditBase = () => (process.env["DIDIT_BASE_URL"] || "https://verification.didit.me/v3").replace(/\/$/, "");

/** Didit has no address allow-list, so calls go direct with the application key. */
export async function didit(method: string, path: string, body?: unknown): Promise<ProviderResult> {
  if (!diditConfigured()) return { ok: false, status: 503, data: { message: "didit_not_configured" } };
  return call(`${diditBase()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", "x-api-key": process.env["DIDIT_API_KEY"] ?? "" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// ───────────────────────────── crypto ─────────────────────────────

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function randomToken(prefix: string, len = 40): string {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint8Array(len * 2);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) { if (b < 248 && out.length < len) out += A[b % 62]; }
  return prefix + out;
}
