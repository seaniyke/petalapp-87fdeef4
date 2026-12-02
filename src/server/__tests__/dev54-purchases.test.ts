import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { WrapperBuildSchema, buildWrapperSource, signWrapperSourceLink, verifyWrapperSourceLink } from '../mobile-wrapper.server';

const base = { appName: 'Purchase Test', url: 'https://store.example', bundleId: 'dev.dev54.store', platform: 'android' };
const sdkKeys = { androidApiKey: 'goog_publicSDK1234', iosApiKey: 'appl_publicSDK1234' };
const script = readFileSync('src/server/mobile-runtime/dev54-bridge.js', 'utf8');
const customerInfo = { originalAppUserId: 'customer-42', entitlements: { active: { pro: { isActive: true } } } };
const aPackage = { identifier: '$rc_monthly', product: { identifier: 'pro_monthly', priceString: '$9.99' }, presentedOfferingContext: { offeringIdentifier: 'default' } };
const offerings = { current: { identifier: 'default', availablePackages: [aPackage] }, all: { special: { availablePackages: [{ ...aPackage, identifier: 'annual' }] } } };
function runtime(features = ['purchases'], configured = false, extra: Record<string, unknown> = {}) {
  const events = new Map<string, () => void>();
  let listener: ((info: unknown) => void) | undefined;
  const nativePromise = vi.fn(async (_plugin: string, method: string, _options: unknown): Promise<any> => {
    if (method === 'isConfigured') return { isConfigured: configured };
    if (method === 'getOfferings') return offerings;
    if (method === 'logIn') return { customerInfo, created: false };
    return { customerInfo };
  });
  const ctx: any = {
    URL, location: { origin: base.url, href: base.url },
    document: { documentElement: { style: { setProperty: vi.fn() } }, addEventListener: vi.fn(), querySelector: () => null },
    MutationObserver: class { observe() {} disconnect() {} }, CustomEvent: class { constructor(public type: string, public options: unknown) {} },
    setTimeout: () => 1, clearTimeout: vi.fn(), dispatchEvent: vi.fn(), addEventListener: (name: string, cb: () => void) => events.set(name, cb),
    Dev54Channel: { postMessage: vi.fn() },
    Capacitor: { nativePromise, nativeCallback: vi.fn((_p: string, _m: string, _o: unknown, cb: (value: unknown) => void) => { listener = cb; return 'listener-1'; }) },
    __DEV54_NATIVE_CONFIG__: { origin: base.url, platform: 'android', features, backgroundColor: '#FFFFFF', statusBarTheme: 'auto', purchases: { apiKey: sdkKeys.androidApiKey }, ...extra },
  };
  ctx.window = ctx; ctx.self = ctx; ctx.top = ctx;
  vm.runInNewContext(script, ctx);
  return { ctx, api: ctx.dev54.purchases, nativePromise, events, emit: (info: unknown) => listener?.(info) };
}

describe('Dev54 purchases configuration and source contract', () => {
  it('accepts Test Store only with explicit mode in a watermarked Android preview', () => {
    const purchases = { mode: 'test_store', testApiKey: 'test_publicSDK1234' };
    expect(WrapperBuildSchema.parse({ ...base, features: ['purchases'], purchases }).purchases).toEqual(purchases);
    for (const change of [{ watermark: false }, { delivery: 'signed' }, { platform: 'ios', delivery: 'testflight' }]) {
      expect(WrapperBuildSchema.safeParse({ ...base, features: ['purchases'], purchases, ...change }).success).toBe(false);
    }
    for (const invalid of [{ testApiKey: 'test_publicSDK1234' }, { mode: 'test_store', testApiKey: 'goog_publicSDK1234' }, { ...purchases, ...sdkKeys }, { mode: 'test_store', testApiKey: 'sk_secretSDK1234' }]) {
      expect(WrapperBuildSchema.safeParse({ ...base, features: ['purchases'], purchases: invalid }).success).toBe(false);
    }
  });
  it('round-trips the preview test key without production keys and refuses a non-preview source', async () => {
    const cfg = WrapperBuildSchema.parse({ ...base, features: ['purchases'], purchases: { mode: 'test_store', testApiKey: 'test_publicSDK1234' } });
    const link = new URL(await signWrapperSourceLink({ config: cfg, secret: 'test-secret', baseUrl: base.url, nowSeconds: 1000 }));
    const c = link.searchParams.get('c'), sig = link.searchParams.get('s');
    if (!c || !sig) throw new Error('Missing signature');
    const verified = await verifyWrapperSourceLink({ c, sig, exp: Number(link.searchParams.get('e')), secret: 'test-secret', nowSeconds: 1001 });
    if (!verified) throw new Error('Missing config');
    const native = buildWrapperSource(verified).files.find(f => f.path === 'petal.native.json');
    if (!native) throw new Error('Missing native config');
    expect(JSON.parse(native.content).purchases).toEqual(cfg.purchases);
    expect(JSON.parse(native.content).delivery).toBe('preview');
    expect(() => buildWrapperSource({ ...verified, delivery: 'signed' })).toThrow();
    expect(() => buildWrapperSource({ ...verified, watermark: false })).toThrow();
  });
  it('requires the public SDK key matching the selected store', () => {
    expect(WrapperBuildSchema.safeParse({ ...base, features: ['purchases'] }).success).toBe(false);
    expect(WrapperBuildSchema.safeParse({ ...base, features: ['purchases'], purchases: { iosApiKey: sdkKeys.iosApiKey } }).success).toBe(false);
    expect(WrapperBuildSchema.parse({ ...base, features: ['purchases'], purchases: sdkKeys }).purchases).toEqual(sdkKeys);
    expect(WrapperBuildSchema.safeParse({ ...base, platform: 'ios', delivery: 'testflight', features: ['purchases'], purchases: { iosApiKey: sdkKeys.iosApiKey } }).success).toBe(true);
  });
  it('rejects secret REST keys, mock/test keys and unrelated fields', () => {
    for (const purchases of [{ androidApiKey: 'sk_privateCredential' }, { androidApiKey: 'test_fakeKey12345' }, { ...sdkKeys, secretApiKey: 'must-not-travel' }]) {
      expect(WrapperBuildSchema.safeParse({ ...base, features: ['purchases'], purchases }).success).toBe(false);
    }
  });
  it('rejects unused purchase settings and preserves existing no-purchases builds', () => {
    expect(WrapperBuildSchema.safeParse({ ...base, purchases: sdkKeys }).success).toBe(false);
    expect(WrapperBuildSchema.parse(base).features).toEqual([]);
  });
  it('carries public keys through signed source verification into native settings', async () => {
    const config = WrapperBuildSchema.parse({ ...base, features: ['purchases'], purchases: sdkKeys });
    const link = new URL(await signWrapperSourceLink({ config, secret: 'test-secret', baseUrl: base.url, nowSeconds: 1000 }));
    const c = link.searchParams.get('c'), sig = link.searchParams.get('s');
    if (!c || !sig) throw new Error('Signed source missing');
    const verified = await verifyWrapperSourceLink({ c, sig, exp: Number(link.searchParams.get('e')), secret: 'test-secret', nowSeconds: 1001 });
    if (!verified) throw new Error('Source did not verify');
    const native = buildWrapperSource(verified).files.find(f => f.path === 'petal.native.json');
    if (!native) throw new Error('Missing native config');
    expect(JSON.parse(native.content).purchases).toEqual(sdkKeys);
  });
});

describe('Test Store uses the same purchase SDK, never local synthetic entitlements', () => {
  const testConfig = { purchases: { mode: 'test_store', apiKey: 'test_publicSDK1234' } };
  it('uses Test Store SDK offerings, purchases and restoration with sandbox evidence intact', async () => {
    const r = runtime(undefined, false, testConfig);
    const sandboxInfo = { ...customerInfo, entitlements: { active: { pro: { isActive: true, isSandbox: true } } } };
    r.nativePromise.mockImplementation(async (_plugin: string, method: string) => {
      if (method === 'isConfigured') return { isConfigured: false };
      if (method === 'getOfferings') return offerings;
      return { customerInfo: sandboxInfo };
    });
    expect(r.api.environment).toBe('test_store');
    expect(await r.api.getOfferings()).toEqual(offerings);
    expect(r.nativePromise).toHaveBeenCalledWith('Purchases', 'configure', { apiKey: 'test_publicSDK1234' });
    expect(await r.api.purchasePackage('$rc_monthly')).toEqual({ customerInfo: sandboxInfo });
    expect(await r.api.restorePurchases()).toEqual(sandboxInfo);
    expect(r.nativePromise.mock.calls.filter(c => c[1] === 'configure')).toHaveLength(1);
  });
  it('isolates explicit test customer IDs while keeping production IDs unchanged', async () => {
    const r = runtime(undefined, false, testConfig);
    await r.api.logIn('customer-42');
    expect(r.nativePromise).toHaveBeenCalledWith('Purchases', 'logIn', { appUserID: 'dev54-test:customer-42' });
    expect(runtime().api.environment).toBe('store');
  });
  it('propagates canceled and failed test purchases without returning successful customer info', async () => {
    const r = runtime(undefined, false, testConfig); await r.api.getOfferings();
    r.nativePromise.mockImplementation(async (_p: string, method: string) => {
      if (method === 'getOfferings') return offerings;
      throw { code: 1, userCancelled: true };
    });
    await expect(r.api.purchasePackage('$rc_monthly')).rejects.toMatchObject({ code: 'purchase_canceled' });
    r.nativePromise.mockRejectedValue({ code: 10 });
    await expect(r.api.restorePurchases()).rejects.toMatchObject({ code: 'purchase_failed' });
  });
  it('never falls back to simulation on missing SDK and rejects mismatched environment keys', async () => {
    const r = runtime(undefined, false, testConfig); r.ctx.Capacitor = null;
    await expect(r.api.getCustomerInfo()).rejects.toMatchObject({ code: 'sdk_unavailable' });
    for (const purchases of [{ apiKey: 'test_publicSDK1234' }, { mode: 'test_store', apiKey: 'goog_publicSDK1234' }]) {
      const invalid = runtime(undefined, false, { purchases });
      await expect(invalid.api.getCustomerInfo()).rejects.toMatchObject({ code: 'purchases_not_configured' });
      expect(invalid.nativePromise).not.toHaveBeenCalled();
    }
  });
});

describe('real SDK purchase bridge (mocked native transport, no store transaction)', () => {
  it('initializes once for concurrent reads, without prompting or purchasing on launch', async () => {
    const r = runtime(); expect(r.nativePromise).not.toHaveBeenCalled();
    const [actualOfferings, actualInfo] = await Promise.all([r.api.getOfferings(), r.api.getCustomerInfo()]);
    expect(actualOfferings).toEqual(offerings); expect(actualInfo).toEqual(customerInfo);
    expect(r.nativePromise.mock.calls.filter(c => c[1] === 'configure')).toHaveLength(1);
    expect(r.nativePromise).toHaveBeenCalledWith('Purchases', 'configure', { apiKey: sdkKeys.androidApiKey });
  });
  it('never resets native customer identity after a full-page navigation', async () => {
    const r = runtime(undefined, true); await r.api.getCustomerInfo();
    expect(r.nativePromise.mock.calls.some(c => c[1] === 'configure')).toBe(false);
  });
  it('passes the real SDK package and offering context to the native purchase sheet', async () => {
    const r = runtime(); expect(await r.api.purchasePackage('$rc_monthly')).toEqual({ customerInfo });
    expect(r.nativePromise).toHaveBeenCalledWith('Purchases', 'purchasePackage', { aPackage });
    await r.api.purchasePackage('annual', 'special');
    expect(r.nativePromise.mock.calls.at(-1)?.[2]).toEqual({ aPackage: { ...aPackage, identifier: 'annual' } });
  });
  it('rejects unavailable packages before opening any purchase sheet', async () => {
    const r = runtime(); await expect(r.api.purchasePackage('missing')).rejects.toMatchObject({ code: 'package_unavailable' });
    expect(r.nativePromise.mock.calls.some(c => c[1] === 'purchasePackage')).toBe(false);
  });
  it('restores verified SDK customer info and binds/unbinds the signed-in customer explicitly', async () => {
    const r = runtime(); expect(await r.api.restorePurchases()).toEqual(customerInfo);
    expect(await r.api.logIn('customer-42')).toEqual({ customerInfo, created: false });
    expect(r.nativePromise).toHaveBeenCalledWith('Purchases', 'logIn', { appUserID: 'customer-42' });
    expect(await r.api.logOut()).toEqual(customerInfo);
    await expect(r.api.logIn('')).rejects.toThrow();
  });
  it('preserves cancellation/provider codes without returning raw provider payloads', async () => {
    const r = runtime(); await r.api.getCustomerInfo();
    r.nativePromise.mockRejectedValueOnce({ message: JSON.stringify({ code: 1, userCancelled: true, message: 'raw private details' }) });
    await expect(r.api.restorePurchases()).rejects.toMatchObject({ code: 'purchase_canceled', providerCode: '1', userCancelled: true, message: 'Purchase canceled' });
    r.nativePromise.mockRejectedValueOnce({ code: 10 });
    await expect(r.api.getOfferings()).rejects.toMatchObject({ code: 'purchase_failed', providerCode: '10', userCancelled: false });
  });
  it('serializes purchase, restore and identity mutations; releases the lock after failure', async () => {
    const r = runtime(); await r.api.getOfferings();
    let release: ((value: unknown) => void) | undefined;
    r.nativePromise.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const first = r.api.restorePurchases(); await Promise.resolve();
    await expect(r.api.logOut()).rejects.toMatchObject({ code: 'purchase_busy' });
    if (!release) throw new Error('Restore not started'); release({ customerInfo }); await first;
    expect(await r.api.logOut()).toEqual(customerInfo);
  });
  it('emits customer updates only to the trusted origin and cleans up the retained SDK listener', async () => {
    const r = runtime(); await r.api.getCustomerInfo(); r.emit(customerInfo);
    expect(r.ctx.dispatchEvent.mock.calls.at(-1)?.[0].type).toBe('dev54:customerInfoUpdated');
    r.events.get('pagehide')?.();
    expect(r.nativePromise).toHaveBeenCalledWith('Purchases', 'removeCustomerInfoUpdateListener', { listenerToRemove: 'listener-1' });
    r.ctx.location.origin = 'https://other.example'; const count = r.ctx.dispatchEvent.mock.calls.length; r.emit(customerInfo);
    expect(r.ctx.dispatchEvent.mock.calls).toHaveLength(count);
    await expect(r.api.getCustomerInfo()).rejects.toMatchObject({ code: 'untrusted_document' });
  });
  it('fails closed when disabled, missing configuration or native SDK, never granting synthetic entitlements', async () => {
    const disabled = runtime([]); await expect(disabled.api.getCustomerInfo()).rejects.toMatchObject({ code: 'feature_disabled' }); expect(disabled.nativePromise).not.toHaveBeenCalled();
    await expect(runtime(undefined, false, { purchases: null }).api.getCustomerInfo()).rejects.toMatchObject({ code: 'purchases_not_configured' });
    const missing = runtime(); missing.ctx.Capacitor = null;
    await expect(missing.api.getCustomerInfo()).rejects.toMatchObject({ code: 'sdk_unavailable' });
  });
});