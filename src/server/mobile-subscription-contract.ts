import { z } from 'zod';

const price = z.object({
  region: z.string().regex(/^[A-Z]{2,3}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  // Decimal strings avoid rounding a customer's price through floating point.
  amount: z.string().regex(/^(0|[1-9]\d{0,5})(\.\d{1,9})?$/).refine(v => Number(v) > 0, 'Price must be positive'),
}).strict();
const product = z.object({
  productId: z.string().regex(/^[a-z][a-z0-9._]{0,99}$/),
  name: z.string().trim().min(1).max(30),
  description: z.string().trim().min(1).max(55),
  period: z.enum(['P1W', 'P1M', 'P2M', 'P3M', 'P6M', 'P1Y']),
  prices: z.array(price).min(1).max(5).refine(p => new Set(p.map(v => v.region)).size === p.length, 'Regions must be unique'),
}).strict();
const common = {
  locale: z.string().regex(/^[a-z]{2,3}(-[A-Z]{2})?$/),
  products: z.array(product).min(1).max(5).refine(p => new Set(p.map(v => v.productId)).size === p.length, 'Product IDs must be unique'),
};
export const SubscriptionManifestSchema = z.discriminatedUnion('platform', [
  z.object({ ...common, platform: z.literal('ios'), appId: z.string().regex(/^\d{5,20}$/), groupName: z.string().trim().min(1).max(64) }).strict(),
  z.object({ ...common, platform: z.literal('android'), packageName: z.string().regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/), basePlanId: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/).default('standard'), activateBasePlans: z.boolean().default(false) }).strict(),
]).superRefine((m, ctx) => {
  const length = m.platform === 'ios' ? 3 : 2;
  for (const p of m.products) if (p.prices.some(v => v.region.length !== length)) ctx.addIssue({ code: 'custom', path: ['products'], message: m.platform === 'ios' ? 'Apple territories use three-letter codes' : 'Google regions use two-letter codes' });
});
const pem = z.string().min(80).max(12000).regex(/^-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----\s*$/);
export const StoreCredentialsSchema = z.discriminatedUnion('provider', [
  z.object({ provider: z.literal('apple'), issuerId: z.string().uuid(), keyId: z.string().regex(/^[A-Z0-9]{10}$/), privateKey: pem }).strict(),
  z.object({ provider: z.literal('google'), client_email: z.string().email().refine(v => v.endsWith('.iam.gserviceaccount.com')), private_key: pem }).strict(),
]);
export const SubscriptionPlanSchema = z.object({ manifest: SubscriptionManifestSchema, credentials: StoreCredentialsSchema }).strict().superRefine((v, ctx) => {
  if ((v.manifest.platform === 'ios') !== (v.credentials.provider === 'apple')) ctx.addIssue({ code: 'custom', path: ['credentials'], message: 'Store credentials must match the selected platform' });
});
export const SubscriptionApplySchema = z.object({ credentials: StoreCredentialsSchema, confirm: z.literal(true) }).strict();
export type SubscriptionManifest = z.infer<typeof SubscriptionManifestSchema>;
export type StoreCredentials = z.infer<typeof StoreCredentialsSchema>;
export type SubscriptionProduct = SubscriptionManifest['products'][number];
export function accountBinding(c: StoreCredentials): string { return c.provider === 'apple' ? `apple:${c.issuerId}` : `google:${c.client_email}`; }
export function targetKey(m: SubscriptionManifest): string { return m.platform === 'ios' ? `apple:${m.appId}` : `google:${m.packageName}`; }
export function money(amount: string, currency: string) {
  const [units = '0', fraction = ''] = amount.split('.');
  return { currencyCode: currency, units, nanos: Number(fraction.padEnd(9, '0')) };
}
export function sameDecimal(a: string, b: string): boolean {
  const normalize = (v: string) => { const [u = '0', f = ''] = v.split('.'); return `${u.replace(/^0+(?=\d)/, '')}.${f.padEnd(9, '0')}`; };
  return normalize(a) === normalize(b);
}