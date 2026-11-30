/**
 * Thin adapters over Safe Haven MFB and Quidax. Credentials come only from
 * process.env (read per call — Workers inject env per request). Every call
 * returns { ok, status, data } and never throws provider details at the
 * caller; the router decides what partners see.
 */

import { issuerFromAssertion, signClientAssertion } from "./safehaven-assertion";

export type ProviderResult = { ok: boolean; status: number; data: any };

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

const shBase = () => (process.env["SAFEHAVEN_BASE_URL"] || "https://api.sandbox.safehavenmfb.com").replace(/\/$/, "");

async function safeHavenAssertion(): Promise<string | undefined> {
  const pem = process.env["SAFEHAVEN_PRIVATE_KEY"];
  const stored = process.env["SAFEHAVEN_CLIENT_ASSERTION"];
  if (!pem) return stored;
  return signClientAssertion({
    privateKeyPem: pem,
    clientId: process.env["SAFEHAVEN_CLIENT_ID"] ?? "",
    issuer: process.env["SAFEHAVEN_ISSUER"] || shBase(), // confirmed working issuer (30 Nov 2026)
    audience: shBase(),
  });
}

let shToken: { token: string; ibsClientId: string; exp: number } | null = null;

async function safeHavenAuth(): Promise<{ token: string; ibsClientId: string } | ProviderResult> {
  if (shToken && shToken.exp > Date.now() + 30_000) return shToken;
  let assertion: string | undefined;
  try { assertion = await safeHavenAssertion(); } catch { return { ok: false, status: 500, data: { message: "safehaven_key_invalid" } }; }
  const r = await call(`${shBase()}/oauth2/token`, {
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
  if (!safeHavenConfigured()) return { ok: false, status: 503, data: { message: "safehaven_not_configured" } };
  const auth = await safeHavenAuth();
  if ("ok" in auth) return auth;
  return call(`${shBase()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth.token}`, ClientID: auth.ibsClientId },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

// ───────────────────────────── Quidax ─────────────────────────────

export function quidaxConfigured(): boolean {
  return Boolean(process.env["QUIDAX_SECRET_KEY"] || process.env["QUIDAX_RELAY_URL"]);
}

const qxBase = () => (process.env["QUIDAX_BASE_URL"] || "https://www.quidax.com/api/v1").replace(/\/$/, "");

export async function quidax(method: string, path: string, body?: unknown): Promise<ProviderResult> {
  // Quidax only accepts allow-listed IPs; Workers have none, so calls go through
  // the fixed-IP relay (which holds the Quidax key) when one is configured.
  const relay = process.env["QUIDAX_RELAY_URL"];
  if (relay) {
    return call(`${relay.replace(/\/$/, "")}${path}`, {
      method,
      headers: { "Content-Type": "application/json", "X-Relay-Token": process.env["QUIDAX_RELAY_TOKEN"] ?? "" },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  }
  if (!quidaxConfigured()) return { ok: false, status: 503, data: { message: "quidax_not_configured" } };
  return call(`${qxBase()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env["QUIDAX_SECRET_KEY"]}` },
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
