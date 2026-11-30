/**
 * Signs Safe Haven OAuth client assertions (RS256 JWT) from the project's
 * RSA private key, so tokens refresh without a hand-pasted assertion.
 * Accepts PKCS#8 ("BEGIN PRIVATE KEY") or PKCS#1 ("BEGIN RSA PRIVATE KEY").
 */

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const b64urlText = (s: string) => b64url(new TextEncoder().encode(s));

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  while (n > 0) { out.unshift(n & 0xff); n >>= 8; }
  return [0x80 | out.length, ...out];
}

/** Wraps a PKCS#1 RSAPrivateKey in a PKCS#8 PrivateKeyInfo envelope. */
export function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const algId = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLength(pkcs1.length)];
  const body = [0x02, 0x01, 0x00, ...algId, ...octet];
  const total = body.length + pkcs1.length;
  const out = new Uint8Array(1 + derLength(total).length + total);
  out.set([0x30, ...derLength(total), ...body]);
  out.set(pkcs1, out.length - pkcs1.length);
  return out;
}

export function parsePrivateKeyPem(pem: string): Uint8Array {
  const text = pem.replace(/\\n/g, "\n").trim();
  const isPkcs1 = /BEGIN RSA PRIVATE KEY/.test(text);
  const b64 = text.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  if (!b64) throw new Error("empty private key");
  const der = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return isPkcs1 ? pkcs1ToPkcs8(der) : der;
}

export async function signClientAssertion(opts: {
  privateKeyPem: string; clientId: string; issuer: string; audience: string; nowSec?: number; ttlSec?: number;
}): Promise<string> {
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = { iss: opts.issuer, sub: opts.clientId, aud: opts.audience, iat: now, exp: now + (opts.ttlSec ?? 3600) };
  const input = `${b64urlText(JSON.stringify(header))}.${b64urlText(JSON.stringify(payload))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8", parsePrivateKeyPem(opts.privateKeyPem) as BufferSource,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(input)));
  return `${input}.${b64url(sig)}`;
}

/** Reads `iss` from an older hand-made assertion, if one is stored. */
export function issuerFromAssertion(jwt: string | undefined): string | undefined {
  try {
    const part = jwt?.split(".")[1];
    if (!part) return undefined;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const iss = JSON.parse(json)?.iss;
    return typeof iss === "string" ? iss : undefined;
  } catch { return undefined; }
}
