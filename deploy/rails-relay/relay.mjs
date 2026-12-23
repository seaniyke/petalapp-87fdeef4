// Node 22 LTS, no dependencies. Run only behind HTTPS Nginx on the fixed-IP VPS.
import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import dns from 'node:dns';

// Providers allow-list this server's IPv4 address; never reach them over IPv6.
dns.setDefaultResultOrder('ipv4first');

const MAX_BYTES = 2 * 1024 * 1024;
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(a).digest(), crypto.createHash('sha256').update(b).digest());
const reply = (res, status, error) => res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify({ error }));

export function createRelay({ token, quidaxKey, safehavenBase = 'https://api.safehavenmfb.com', quidaxBase = 'https://openapi.quidax.io/exchange-open-api/api/v1', sudoBase = 'https://api.sudo.africa', mapleradBase = 'https://api.maplerad.com/v1', fetchImpl = fetch }) {
  if (typeof token !== 'string' || token.length < 32 || !quidaxKey) throw new Error('Set RAILS_RELAY_TOKEN (32+ characters) and QUIDAX_SECRET_KEY');
  for (const [base, hosts] of [[safehavenBase, ['api.safehavenmfb.com', 'api.sandbox.safehavenmfb.com']], [quidaxBase, ['www.quidax.com', 'openapi.quidax.io']], [sudoBase, ['api.sudo.africa', 'api.sandbox.sudo.cards']], [mapleradBase, ['api.maplerad.com']]]) {
    const url = new URL(base);
    if (url.protocol !== 'https:' || !hosts.includes(url.hostname) || url.username || url.password || url.port || url.search || url.hash) throw new Error('Unsupported upstream URL');
  }
  return http.createServer(async (req, res) => {
    if (!same(String(req.headers['x-relay-token'] || ''), token)) return reply(res, 401, 'unauthorized');
    if (req.method === 'GET' && req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end('{"ok":true,"version":"1"}');
      return;
    }
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return reply(res, 405, 'method_not_allowed');
    const match = /^\/(safehaven|quidax|sudo|maplerad)(\/[^#]*)$/.exec(req.url || '');
    if (!match) return reply(res, 404, 'unknown_provider');
    const [, provider, suffix] = match;
    let decoded;
    try { decoded = decodeURIComponent(suffix.split('?')[0]); } catch { return reply(res, 400, 'invalid_path'); }
    if (decoded.includes('\\') || decoded.includes('//') || /[\x00-\x1f]/.test(decoded) || decoded.split('/').some(part => part === '.' || part === '..')) return reply(res, 400, 'invalid_path');
    const base = (provider === 'safehaven' ? safehavenBase : provider === 'sudo' ? sudoBase : provider === 'maplerad' ? mapleradBase : quidaxBase).replace(/\/$/, '');
    const url = new URL(base + suffix);
    if (url.origin !== new URL(base).origin) return reply(res, 400, 'invalid_path');
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (provider === 'quidax') headers.Authorization = `Bearer ${quidaxKey}`;
    else {
      const auth = req.headers['authorization'];
      const client = req.headers['clientid'];
      if (typeof auth === 'string') headers.Authorization = auth;
      if (typeof client === 'string' && provider === 'safehaven') headers.ClientID = client;
    }
    try {
      const chunks = []; let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > MAX_BYTES) { reply(res, 413, 'body_too_large'); req.resume(); return; }
        chunks.push(chunk);
      }
      const body = length ? Buffer.concat(chunks) : undefined;
      // Never retry a financial request and never forward credentials across redirects.
      const upstream = await fetchImpl(url.href, {
        method: req.method, headers, redirect: 'manual', signal: AbortSignal.timeout(25_000),
        ...(body && req.method !== 'GET' ? { body } : {}),
      });
      if (upstream.status >= 300 && upstream.status < 400) { await upstream.body?.cancel(); return reply(res, 502, 'upstream_redirect_refused'); }
      const reader = upstream.body?.getReader(); const output = []; let total = 0;
      if (reader) for (;;) {
        const part = await reader.read(); if (part.done) break;
        total += part.value.length;
        if (total > MAX_BYTES) { await reader.cancel(); return reply(res, 502, 'upstream_response_too_large'); }
        output.push(Buffer.from(part.value));
      }
      res.writeHead(upstream.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(Buffer.concat(output));
    } catch { if (!res.headersSent) reply(res, 502, 'relay_upstream_error'); }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createRelay({
    token: process.env.RAILS_RELAY_TOKEN || '', quidaxKey: process.env.QUIDAX_SECRET_KEY || '',
    safehavenBase: process.env.SAFEHAVEN_BASE_URL || 'https://api.safehavenmfb.com',
    quidaxBase: process.env.QUIDAX_BASE_URL || 'https://openapi.quidax.io/exchange-open-api/api/v1',
    sudoBase: process.env.SUDO_BASE_URL || 'https://api.sudo.africa',
    mapleradBase: process.env.MAPLERAD_BASE_URL || 'https://api.maplerad.com/v1',
  });
  server.requestTimeout = 30_000; server.headersTimeout = 10_000;
  server.listen(Number(process.env.PORT || 8787), '127.0.0.1', () => console.log('Rails relay listening on loopback'));
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { server.close(); setTimeout(() => process.exit(0), 30_000).unref(); });
}
