import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  for (const name of ['RAILS_RELAY_URL', 'RAILS_RELAY_TOKEN', 'SAFEHAVEN_RELAY_URL', 'SAFEHAVEN_RELAY_TOKEN', 'QUIDAX_RELAY_URL', 'QUIDAX_RELAY_TOKEN', 'SAFEHAVEN_PRIVATE_KEY']) vi.stubEnv(name, '');
  vi.stubEnv('SAFEHAVEN_CLIENT_ID', 'test-client');
  vi.stubEnv('SAFEHAVEN_CLIENT_ASSERTION', 'test-assertion');
  vi.stubEnv('SAFEHAVEN_BASE_URL', 'https://api.safehavenmfb.com');
  vi.stubEnv('QUIDAX_SECRET_KEY', 'test-only-key');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('unified provider relay', () => {
  it('sends Safe Haven OAuth and banking through the same relay', async () => {
    vi.stubEnv('RAILS_RELAY_URL', 'https://relay.example.test');
    vi.stubEnv('RAILS_RELAY_TOKEN', 'test-token');
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ access_token: 'test-access', ibs_client_id: 'test-ibs', expires_in: 2400 }), { status: 201 })).mockResolvedValueOnce(new Response('{"statusCode":200}'));
    vi.stubGlobal('fetch', fetcher);
    const { safeHaven } = await import('../rails/providers.server');
    expect((await safeHaven('GET', '/accounts')).ok).toBe(true);
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://relay.example.test/safehaven/oauth2/token');
    expect(fetcher.mock.calls[1]?.[0]).toBe('https://relay.example.test/safehaven/accounts');
    const init = fetcher.mock.calls[1]?.[1] as RequestInit;
    const headers = new Headers(init.headers);
    expect(headers.get('ClientID')).toBe('test-ibs');
    expect(headers.get('Authorization')).toBe('Bearer test-access');
    expect(headers.get('X-Relay-Token')).toBe('test-token');
  });
  it('sends Quidax through unified relay without the cloud provider key', async () => {
    vi.stubEnv('RAILS_RELAY_URL', 'https://relay.example.test/'); vi.stubEnv('RAILS_RELAY_TOKEN', 'test-token');
    const fetcher = vi.fn().mockResolvedValue(new Response('{}')); vi.stubGlobal('fetch', fetcher);
    const { quidax } = await import('../rails/providers.server'); await quidax('POST', '/users', { name: 'test' });
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://relay.example.test/quidax/users');
    const init = fetcher.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).has('Authorization')).toBe(false);
    expect(init.body).toBe('{"name":"test"}');
  });
  it('preserves existing provider-specific relay URLs', async () => {
    vi.stubEnv('QUIDAX_RELAY_URL', 'https://legacy.example.test'); vi.stubEnv('QUIDAX_RELAY_TOKEN', 'legacy-token');
    const fetcher = vi.fn().mockResolvedValue(new Response('{}')); vi.stubGlobal('fetch', fetcher);
    const { quidax } = await import('../rails/providers.server'); await quidax('GET', '/users');
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://legacy.example.test/users');
    expect(new Headers((fetcher.mock.calls[0]?.[1] as RequestInit).headers).get('X-Relay-Token')).toBe('legacy-token');
  });
  it('never falls back to direct traffic if a relay token is missing', async () => {
    vi.stubEnv('RAILS_RELAY_URL', 'https://relay.example.test');
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    const { quidax, safeHaven } = await import('../rails/providers.server');
    expect((await quidax('POST', '/withdrawals', {})).status).toBe(503);
    expect((await safeHaven('GET', '/accounts')).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
