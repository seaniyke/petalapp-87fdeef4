import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRelay } from './relay.mjs';
const token = 'test-only-relay-token-01234567890123456789';
async function run(fn, fetchImpl) {
  const server = createRelay({ token, quidaxKey: 'test-only-quidax-key', fetchImpl });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address();
  try { await fn(`http://127.0.0.1:${address.port}`); } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}
test('unauthorized requests never reach providers', async () => {
  await run(async base => assert.equal((await fetch(base + '/safehaven/accounts')).status, 401), () => { throw new Error('must not call'); });
});
test('Safe Haven OAuth body and account headers preserved; shared token not forwarded', async () => {
  const calls = [];
  await run(async base => {
    const headers = { 'X-Relay-Token': token, Authorization: 'Bearer test-bank-token', ClientID: 'test-client' };
    const r = await fetch(base + '/safehaven/oauth2/token', { method: 'POST', headers, body: '{"client_assertion":"test-assertion"}' });
    assert.equal(r.status, 201);
    await fetch(base + '/safehaven/accounts?limit=2', { headers });
  }, async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}', { status: 201 }); });
  assert.equal(calls[0].url, 'https://api.safehavenmfb.com/oauth2/token');
  assert.equal(calls[0].init.body.toString(), '{"client_assertion":"test-assertion"}');
  assert.equal(calls[1].url, 'https://api.safehavenmfb.com/accounts?limit=2');
  assert.equal(calls[1].init.headers.ClientID, 'test-client');
  assert.equal(calls[1].init.headers.Authorization, 'Bearer test-bank-token');
  assert.equal(calls[1].init.headers['X-Relay-Token'], undefined);
});
test('Quidax receives server key, never caller authorization', async () => {
  await run(async base => assert.equal((await fetch(base + '/quidax/users', { headers: { 'X-Relay-Token': token, Authorization: 'Bearer malicious-caller' } })).status, 200), async (url, init) => {
    assert.equal(url, 'https://openapi.quidax.io/exchange-open-api/api/v1/users');
    assert.equal(init.headers.Authorization, 'Bearer test-only-quidax-key');
    assert.equal(init.headers['X-Relay-Token'], undefined);
    return new Response('{}');
  });
});
test('unknown providers and traversal rejected before fetch', async () => {
  await run(async base => {
    for (const path of ['/other/accounts', '/safehaven/%2e%2e/accounts', '/quidax/%5csecret', '/safehaven//evil.test']) {
      const r = await fetch(base + path, { headers: { 'X-Relay-Token': token } });
      assert.ok(r.status === 400 || r.status === 404);
    }
  }, () => { throw new Error('must not call'); });
});
test('redirects refused without following or retrying', async () => {
  let count = 0;
  await run(async base => assert.equal((await fetch(base + '/safehaven/transfers', { method: 'POST', headers: { 'X-Relay-Token': token }, body: '{}' })).status, 502), async (_, init) => {
    count++; assert.equal(init.redirect, 'manual'); return new Response('', { status: 302, headers: { Location: 'https://evil.test' } });
  }); assert.equal(count, 1);
});
test('body over 2 MiB rejected', async () => {
  await run(async base => assert.equal((await fetch(base + '/quidax/users', { method: 'POST', headers: { 'X-Relay-Token': token }, body: 'x'.repeat(2 * 1024 * 1024 + 1) })).status, 413), () => { throw new Error('must not call'); });
});
test('unsupported upstream origins refused at startup', () => {
  assert.throws(() => createRelay({ token, quidaxKey: 'test', safehavenBase: 'https://evil.test' }));
  assert.throws(() => createRelay({ token: 'short', quidaxKey: 'test' }));
});
test('Maplerad keeps the caller authorization and its /v1 base path', async () => {
  await run(async base => assert.equal((await fetch(base + '/maplerad/issuing/card-1/fund', { method: 'POST', headers: { 'X-Relay-Token': token, Authorization: 'Bearer test-maplerad-key' }, body: '{"amount":500}' })).status, 200), async (url, init) => {
    assert.equal(url, 'https://api.maplerad.com/v1/issuing/card-1/fund');
    assert.equal(init.headers.Authorization, 'Bearer test-maplerad-key');
    assert.equal(init.headers['X-Relay-Token'], undefined);
    return new Response('{}');
  });
});
