import { describe, expect, it, vi } from 'vitest';
import { SubscriptionPlanSchema, SubscriptionManifestSchema, money, sameDecimal, type StoreCredentials } from '../mobile-subscription-contract';
import { storeClient, safeStoreError } from '../mobile-store-http.server';
import { applySubscriptions, previewSubscriptions } from '../mobile-store-provisioning.server';

const product = { productId: 'pro_monthly', name: 'Pro Monthly', description: 'Premium access', period: 'P1M', prices: [{ region: 'USA', currency: 'USD', amount: '9.99' }] };
const appleManifest = SubscriptionManifestSchema.parse({ platform: 'ios', appId: '1234567890', groupName: 'Pro', locale: 'en-US', products: [product] });
const googleManifest = SubscriptionManifestSchema.parse({ platform: 'android', packageName: 'dev.dev54.store', locale: 'en-US', products: [{ ...product, prices: [{ region: 'US', currency: 'USD', amount: '9.99' }] }] });
async function credentials(provider: 'apple' | 'google'): Promise<StoreCredentials> {
  const key = await crypto.subtle.generateKey(provider === 'apple' ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', key.privateKey));
  const pem = '-----BEGIN PRIVATE KEY-----\n' + btoa(String.fromCharCode(...der)) + '\n-----END PRIVATE KEY-----';
  return provider === 'apple' ? { provider, issuerId: 'd8c6bb6e-8fc5-4c22-a3b0-8de87b6a8e76', keyId: 'ABC1234567', privateKey: pem } : { provider, client_email: 'test@test-project.iam.gserviceaccount.com', private_key: pem };
}
function appleStore() {
  const groups: any[] = [], products: any[] = [], locales: any[] = [], prices: any[] = [], groupLocales: any[] = [];
  const point = { id: 'point-999', attributes: { customerPrice: '9.99' }, relationships: { territory: { data: { id: 'USA' } } } };
  let losePriceReply = false;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname, method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (method === 'GET') {
      if (path === '/v1/apps/1234567890') return Response.json({ data: { id: '1234567890' } });
      if (path.includes('/territories/')) return Response.json({ data: { attributes: { currency: 'USD' } } });
      if (path.endsWith('/subscriptionGroups')) return Response.json({ data: groups });
      if (path.endsWith('/subscriptions')) return Response.json({ data: products });
      if (path.endsWith('/subscriptionGroupLocalizations')) return Response.json({ data: groupLocales });
      if (path.endsWith('/subscriptionLocalizations')) return Response.json({ data: locales });
      if (path.endsWith('/pricePoints')) return Response.json({ data: [point] });
      if (path.endsWith('/prices')) return Response.json({ data: prices });
    } else {
      const resource = { ...body.data, id: 'resource-' + (groups.length + products.length + locales.length + prices.length + groupLocales.length) };
      if (path === '/v1/subscriptionGroups') groups.push(resource);
      else if (path === '/v1/subscriptions') products.push(resource);
      else if (path === '/v1/subscriptionLocalizations') locales.push(resource);
      else if (path === '/v1/subscriptionGroupLocalizations') groupLocales.push(resource);
      else if (path === '/v1/subscriptionPrices') { prices.push(resource); if (losePriceReply) { losePriceReply = false; throw new Error('response lost'); } }
      else throw new Error('Unexpected write');
      return Response.json({ data: resource }, { status: 201 });
    }
    throw new Error('Unexpected provider path');
  });
  return { fetcher, groups, products, locales, prices, point, loseReply: () => { losePriceReply = true; } };
}
function googleStore() {
  let resource: any = null;
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input)), method = init?.method ?? 'GET';
    if (url.origin === 'https://oauth2.googleapis.com') return Response.json({ access_token: 'test-access-token' });
    if (url.pathname.endsWith(':convertRegionPrices')) return Response.json({ regionVersion: { version: 'provider-version-2026' }, convertedRegionPrices: { US: { price: { currencyCode: 'USD' } } } });
    if (method === 'GET') return resource ? Response.json(resource) : Response.json({ error: 'not found' }, { status: 404 });
    if (url.pathname.endsWith(':activate')) { resource.basePlans[0].state = 'ACTIVE'; return Response.json(resource); }
    const body = JSON.parse(String(init?.body));
    expect(url.searchParams.get('regionsVersion.version')).toBe('provider-version-2026');
    resource = { ...body, basePlans: body.basePlans.map((b: any) => ({ ...b, state: 'DRAFT' })) };
    return Response.json(resource);
  });
  return { fetcher, get: () => resource };
}
describe('store setup price and scope contract', () => {
  it('preserves 9.99 exactly as 9 units and 990000000 nanos, not rounded floating point', () => {
    expect(money('9.99', 'USD')).toEqual({ currencyCode: 'USD', units: '9', nanos: 990000000 });
    expect(money('0.000000001', 'USD').nanos).toBe(1);
    expect(sameDecimal('9.990', '9.99')).toBe(true); expect(sameDecimal('9.99', '9.98')).toBe(false);
  });
  it('rejects wrong territory lengths, duplicate IDs and mixed platform credentials', async () => {
    expect(SubscriptionManifestSchema.safeParse({ ...googleManifest, products: [product] }).success).toBe(false);
    expect(SubscriptionManifestSchema.safeParse({ ...appleManifest, products: [product, product] }).success).toBe(false);
    expect(SubscriptionPlanSchema.safeParse({ manifest: appleManifest, credentials: await credentials('google') }).success).toBe(false);
  });
});
describe('Apple create-only provisioning against a stateful provider transport', () => {
  it('previews without external writes, then creates and reads back group, product, localization and exact price', async () => {
    const s = appleStore(), c = await storeClient(await credentials('apple'), s.fetcher);
    expect((await previewSubscriptions(appleManifest, c))[0]?.action).toBe('create');
    expect(s.fetcher.mock.calls.every(v => v[1]?.method === 'GET')).toBe(true);
    const outcome = await applySubscriptions(appleManifest, c);
    expect(outcome.status).toBe('completed'); expect(s.groups).toHaveLength(1); expect(s.products).toHaveLength(1); expect(s.locales).toHaveLength(1); expect(s.prices).toHaveLength(1);
    expect(s.products[0].attributes.subscriptionPeriod).toBe('ONE_MONTH');
    expect(s.prices[0].relationships.subscriptionPricePoint.data.id).toBe('point-999');
    const writes = s.fetcher.mock.calls.filter(v => v[1]?.method === 'POST').length;
    expect((await applySubscriptions(appleManifest, c)).status).toBe('completed');
    expect(s.fetcher.mock.calls.filter(v => v[1]?.method === 'POST')).toHaveLength(writes);
  });
  it('recovers a lost successful write response by reading provider state, without replaying that price write', async () => {
    const s = appleStore(), c = await storeClient(await credentials('apple'), s.fetcher); s.loseReply();
    expect((await applySubscriptions(appleManifest, c)).status).toBe('partial'); expect(s.prices).toHaveLength(1);
    expect((await applySubscriptions(appleManifest, c)).status).toBe('completed'); expect(s.prices).toHaveLength(1);
  });
  it('stops on unsupported exact prices without substituting an approximate tier', async () => {
    const s = appleStore(), c = await storeClient(await credentials('apple'), s.fetcher); s.point.attributes.customerPrice = '10.99';
    const outcome = await applySubscriptions(appleManifest, c);
    expect(outcome.status).toBe('partial'); expect(outcome.results[0]?.error?.code).toBe('apple_price_point_unavailable'); expect(s.prices).toHaveLength(0);
  });
  it('blocks incompatible existing products before creating or changing anything', async () => {
    const s = appleStore(), c = await storeClient(await credentials('apple'), s.fetcher);
    s.groups.push({ id: 'existing-group', attributes: { referenceName: 'Pro' } });
    s.products.push({ id: 'existing-product', attributes: { productId: 'pro_monthly', name: 'Pro Monthly', subscriptionPeriod: 'ONE_YEAR' } });
    await expect(applySubscriptions(appleManifest, c)).rejects.toMatchObject({ code: 'existing_product_conflict' });
    expect(s.fetcher.mock.calls.some(v => v[1]?.method === 'POST')).toBe(false);
  });
});
describe('Google native subscription provisioning', () => {
  it('uses Google’s regions version and exact price, leaves default plans draft, and safely reuses identical products', async () => {
    const s = googleStore(), c = await storeClient(await credentials('google'), s.fetcher);
    await previewSubscriptions(googleManifest, c);
    expect(s.get()).toBeNull();
    expect((await applySubscriptions(googleManifest, c)).status).toBe('completed');
    expect(s.get().basePlans[0].state).toBe('DRAFT');
    expect(s.get().basePlans[0].regionalConfigs[0].price).toEqual({ currencyCode: 'USD', units: '9', nanos: 990000000 });
    const writes = s.fetcher.mock.calls.filter(v => new URL(String(v[0])).pathname.endsWith('/subscriptions')).length;
    expect((await applySubscriptions(googleManifest, c)).status).toBe('completed');
    expect(s.fetcher.mock.calls.filter(v => new URL(String(v[0])).pathname.endsWith('/subscriptions'))).toHaveLength(writes);
  });
  it('activates a base plan only when explicitly present in the approved manifest', async () => {
    const m = SubscriptionManifestSchema.parse({ ...googleManifest, activateBasePlans: true });
    const s = googleStore(), c = await storeClient(await credentials('google'), s.fetcher);
    expect((await applySubscriptions(m, c)).status).toBe('completed'); expect(s.get().basePlans[0].state).toBe('ACTIVE');
  });
});
describe('store transport safety', () => {
  it('rejects cross-origin pagination before sending any store token there', async () => {
    const f = vi.fn(async () => Response.json({ data: [], links: { next: 'https://attacker.example/steal' } }));
    const c = await storeClient(await credentials('apple'), f);
    await expect(c.list('/v1/subscriptionGroups')).rejects.toMatchObject({ code: 'unsafe_provider_link' }); expect(f).toHaveBeenCalledOnce();
  });
  it('exposes allow-listed permission errors rather than raw provider bodies', async () => {
    const f = vi.fn(async () => Response.json({ private_payload: 'must-not-escape' }, { status: 403 }));
    const c = await storeClient(await credentials('apple'), f);
    try { await c.call('/v1/apps/1234567890'); throw new Error('Expected denial'); }
    catch (error) { expect(safeStoreError(error)).toEqual({ code: 'store_permission_denied', retryable: false, providerStatus: 403 }); }
  });
  it('does not retry an uncertain write after a transport failure', async () => {
    const f = vi.fn(async () => { throw new Error('network error with private data'); });
    const c = await storeClient(await credentials('apple'), f);
    await expect(c.call('/v1/subscriptions', 'POST', {})).rejects.toMatchObject({ code: 'store_unavailable' }); expect(f).toHaveBeenCalledOnce();
  });
});