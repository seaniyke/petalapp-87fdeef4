import { money, sameDecimal, type SubscriptionManifest, type SubscriptionProduct } from './mobile-subscription-contract';
import { StoreSetupError, safeStoreError, type StoreClient } from './mobile-store-http.server';

type Resource = Record<string, any>;
export type SetupAction = { productId: string; action: 'create' | 'complete_metadata' | 'activate' | 'unchanged'; prices: SubscriptionProduct['prices'] };
const periods = { P1W: 'ONE_WEEK', P1M: 'ONE_MONTH', P2M: 'TWO_MONTHS', P3M: 'THREE_MONTHS', P6M: 'SIX_MONTHS', P1Y: 'ONE_YEAR' };
const id = (v: Resource | undefined): string => { if (typeof v?.['id'] !== 'string') throw new StoreSetupError('invalid_store_response'); return v['id']; };
const relation = (type: string, resourceId: string) => ({ data: { type, id: resourceId } });
const conflict = () => { throw new StoreSetupError('existing_product_conflict'); };

async function appleCatalog(m: Extract<SubscriptionManifest, { platform: 'ios' }>, c: StoreClient) {
  await c.call(`/v1/apps/${m.appId}`);
  const groups = await c.list(`/v1/apps/${m.appId}/subscriptionGroups?limit=200`);
  const selected = groups.filter(g => g['attributes']?.referenceName === m.groupName);
  if (selected.length > 1) conflict();
  const products = new Map<string, Resource>();
  for (const g of groups) {
    const items = await c.list(`/v1/subscriptionGroups/${encodeURIComponent(id(g))}/subscriptions?limit=200`);
    for (const item of items) {
      if (!m.products.some(p => p.productId === item['attributes']?.productId)) continue;
      if (g !== selected[0] || products.has(item['attributes'].productId)) conflict();
      products.set(item['attributes'].productId, item);
    }
  }
  // The territory currency is authoritative; never assume an exchange rate or currency.
  for (const price of m.products.flatMap(p => p.prices)) {
    const territory = await c.call(`/v1/territories/${price.region}`);
    if (territory['data']?.attributes?.currency !== price.currency) throw new StoreSetupError('territory_currency_mismatch');
  }
  return { group: selected[0], products };
}
async function appleMetadata(m: Extract<SubscriptionManifest, { platform: 'ios' }>, p: SubscriptionProduct, resource: Resource, c: StoreClient) {
  if (resource['attributes']?.subscriptionPeriod !== periods[p.period] || resource['attributes']?.name !== p.name) conflict();
  const productId = encodeURIComponent(id(resource));
  const localizations = await c.list(`/v1/subscriptions/${productId}/subscriptionLocalizations?limit=200`);
  const locale = localizations.find(l => l['attributes']?.locale === m.locale);
  if (locale && (locale['attributes']?.name !== p.name || locale['attributes']?.description !== p.description)) conflict();
  const prices = await c.list(`/v1/subscriptions/${productId}/prices?include=subscriptionPricePoint,territory&limit=200`);
  const requested = [];
  for (const price of p.prices) {
    const points = await c.list(`/v1/subscriptions/${productId}/pricePoints?filter%5Bterritory%5D=${price.region}&limit=8000`);
    const point = points.find(pt => typeof pt['attributes']?.customerPrice === 'string' && sameDecimal(pt['attributes'].customerPrice, price.amount));
    if (!point) throw new StoreSetupError('apple_price_point_unavailable');
    const existing = prices.filter(v => v['relationships']?.territory?.data?.id === price.region);
    if (existing.some(v => v['relationships']?.subscriptionPricePoint?.data?.id !== id(point))) conflict();
    requested.push({ price, pointId: id(point), exists: existing.length > 0 });
  }
  return { locale, requested, complete: !!locale && requested.every(v => v.exists) };
}

function googlePath(m: Extract<SubscriptionManifest, { platform: 'android' }>, productId?: string) {
  return `/androidpublisher/v3/applications/${m.packageName}/subscriptions${productId ? '/' + encodeURIComponent(productId) : ''}`;
}
async function googleProduct(m: Extract<SubscriptionManifest, { platform: 'android' }>, p: SubscriptionProduct, c: StoreClient) {
  try { return await c.call(googlePath(m, p.productId)); }
  catch (e) { if (e instanceof StoreSetupError && e.providerStatus === 404) return null; throw e; }
}
function googleBody(m: Extract<SubscriptionManifest, { platform: 'android' }>, p: SubscriptionProduct) {
  return { packageName: m.packageName, productId: p.productId,
    listings: [{ languageCode: m.locale, title: p.name, description: p.description }],
    basePlans: [{ basePlanId: m.basePlanId, autoRenewingBasePlanType: { billingPeriodDuration: p.period },
      regionalConfigs: p.prices.map(v => ({ regionCode: v.region, newSubscriberAvailability: true, price: money(v.amount, v.currency) })) }],
  };
}
function googleEquivalent(m: Extract<SubscriptionManifest, { platform: 'android' }>, p: SubscriptionProduct, actual: Resource) {
  const plan = actual['basePlans']?.find((b: Resource) => b['basePlanId'] === m.basePlanId);
  const listing = actual['listings']?.find((l: Resource) => l['languageCode'] === m.locale);
  if (actual['archived'] || !plan || !listing || listing['title'] !== p.name || listing['description'] !== p.description || plan['autoRenewingBasePlanType']?.billingPeriodDuration !== p.period) conflict();
  for (const v of p.prices) {
    const region = plan['regionalConfigs']?.find((r: Resource) => r['regionCode'] === v.region);
    const expected = money(v.amount, v.currency);
    if (!region || region['newSubscriberAvailability'] !== true || region['price']?.currencyCode !== expected.currencyCode || String(region['price']?.units ?? '0') !== expected.units || Number(region['price']?.nanos ?? 0) !== expected.nanos) conflict();
  }
  return plan;
}
async function googleRegions(m: Extract<SubscriptionManifest, { platform: 'android' }>, c: StoreClient) {
  const first = m.products[0]?.prices[0];
  if (!first) throw new StoreSetupError('invalid_manifest');
  const converted = await c.call(`/androidpublisher/v3/applications/${m.packageName}/pricing:convertRegionPrices`, 'POST', { price: money(first.amount, first.currency) });
  const version = converted['regionVersion']?.version;
  if (typeof version !== 'string') throw new StoreSetupError('invalid_store_response');
  for (const v of m.products.flatMap(p => p.prices)) {
    if (converted['convertedRegionPrices']?.[v.region]?.price?.currencyCode !== v.currency) throw new StoreSetupError('territory_currency_mismatch');
  }
  return version;
}

async function prepareSubscriptions(m: SubscriptionManifest, c: StoreClient) {
  const actions: SetupAction[] = [];
  if (m.platform === 'ios') {
    const catalog = await appleCatalog(m, c);
    for (const p of m.products) {
      const resource = catalog.products.get(p.productId);
      const metadata = resource ? await appleMetadata(m, p, resource, c) : null;
      actions.push({ productId: p.productId, action: !resource ? 'create' : metadata?.complete ? 'unchanged' : 'complete_metadata', prices: p.prices });
    }
    return { actions, catalog, version: null };
  } else {
    const version = await googleRegions(m, c);
    for (const p of m.products) {
      const resource = await googleProduct(m, p, c);
      const plan = resource ? googleEquivalent(m, p, resource) : null;
      actions.push({ productId: p.productId, action: !resource ? 'create' : m.activateBasePlans && plan?.['state'] !== 'ACTIVE' ? 'activate' : 'unchanged', prices: p.prices });
    }
    return { actions, catalog: null, version };
  }
}
export async function previewSubscriptions(m: SubscriptionManifest, c: StoreClient): Promise<SetupAction[]> {
  return (await prepareSubscriptions(m, c)).actions;
}

export async function applySubscriptions(m: SubscriptionManifest, c: StoreClient) {
  // Validate every existing product before making the first external mutation.
  const prepared = await prepareSubscriptions(m, c);
  const results: Array<{ productId: string; status: 'ready' | 'failed'; resourceId?: string; error?: ReturnType<typeof safeStoreError> }> = [];
  let group: Resource | undefined;
  let version = '';
  if (m.platform === 'ios') {
    group = prepared.catalog?.group;
    if (!group) {
      const created = await c.call('/v1/subscriptionGroups', 'POST', { data: { type: 'subscriptionGroups', attributes: { referenceName: m.groupName }, relationships: { app: relation('apps', m.appId) } } });
      group = created['data']; id(group);
    }
    const locales = await c.list(`/v1/subscriptionGroups/${encodeURIComponent(id(group))}/subscriptionGroupLocalizations?limit=200`);
    if (!locales.some(l => l['attributes']?.locale === m.locale)) await c.call('/v1/subscriptionGroupLocalizations', 'POST', { data: { type: 'subscriptionGroupLocalizations', attributes: { locale: m.locale, name: m.groupName }, relationships: { subscriptionGroup: relation('subscriptionGroups', id(group)) } } });
  } else {
    if (!prepared.version) throw new StoreSetupError('invalid_store_response');
    version = prepared.version;
  }
  for (const p of m.products) {
    try {
      if (m.platform === 'ios') {
        let resource = prepared.catalog?.products.get(p.productId);
        if (!resource) {
          const created = await c.call('/v1/subscriptions', 'POST', { data: { type: 'subscriptions', attributes: { productId: p.productId, name: p.name, subscriptionPeriod: periods[p.period], groupLevel: 1 }, relationships: { group: relation('subscriptionGroups', id(group)) } } });
          resource = created['data'];
        }
        if (!resource) throw new StoreSetupError('invalid_store_response');
        const metadata = await appleMetadata(m, p, resource, c);
        if (!metadata.locale) await c.call('/v1/subscriptionLocalizations', 'POST', { data: { type: 'subscriptionLocalizations', attributes: { locale: m.locale, name: p.name, description: p.description }, relationships: { subscription: relation('subscriptions', id(resource)) } } });
        for (const v of metadata.requested) if (!v.exists) await c.call('/v1/subscriptionPrices', 'POST', { data: { type: 'subscriptionPrices', attributes: { preserveCurrentPrice: true }, relationships: { subscription: relation('subscriptions', id(resource)), territory: relation('territories', v.price.region), subscriptionPricePoint: relation('subscriptionPricePoints', v.pointId) } } });
        // Read back through the provider; success is not just a successful POST.
        if (!(await appleMetadata(m, p, resource, c)).complete) throw new StoreSetupError('store_changes_processing', true);
        results.push({ productId: p.productId, resourceId: id(resource), status: 'ready' });
      } else {
        let resource = await googleProduct(m, p, c);
        if (!resource) resource = await c.call(`${googlePath(m)}?productId=${encodeURIComponent(p.productId)}&regionsVersion.version=${encodeURIComponent(version)}`, 'POST', googleBody(m, p));
        const plan = googleEquivalent(m, p, resource);
        if (m.activateBasePlans && plan['state'] !== 'ACTIVE') await c.call(`${googlePath(m, p.productId)}/basePlans/${m.basePlanId}:activate`, 'POST', {});
        const verified = await googleProduct(m, p, c);
        if (!verified) throw new StoreSetupError('store_changes_processing', true);
        const verifiedPlan = googleEquivalent(m, p, verified);
        if (m.activateBasePlans && verifiedPlan['state'] !== 'ACTIVE') throw new StoreSetupError('store_changes_processing', true);
        results.push({ productId: p.productId, resourceId: p.productId, status: 'ready' });
      }
    } catch (error) { results.push({ productId: p.productId, status: 'failed', error: safeStoreError(error) }); break; }
  }
  return { status: results.length === m.products.length && results.every(r => r.status === 'ready') ? 'completed' as const : 'partial' as const, results };
}