import type { Json } from '@/integrations/supabase/types';
import { accountBinding, targetKey, SubscriptionManifestSchema, type SubscriptionManifest, type StoreCredentials } from './mobile-subscription-contract';
import { storeClient, safeStoreError, StoreSetupError } from './mobile-store-http.server';
import { previewSubscriptions, applySubscriptions } from './mobile-store-provisioning.server';

async function db() { const { supabaseAdmin } = await import('@/integrations/supabase/client.server'); return supabaseAdmin; }
const asJson = (v: unknown): NonNullable<Json> => {
  const parsed: Json = JSON.parse(JSON.stringify(v));
  if (parsed === null) throw new StoreSetupError('invalid_manifest');
  return parsed;
};
export async function createSubscriptionPlan(caller: string, manifest: SubscriptionManifest, credentials: StoreCredentials) {
  const client = await storeClient(credentials);
  const preview = await previewSubscriptions(manifest, client);
  const sb = await db();
  const { data, error } = await sb.from('mobile_subscription_jobs').insert({ caller_tag: caller, target_key: targetKey(manifest), account_binding: accountBinding(credentials), manifest: asJson(manifest), preview: asJson(preview) }).select('id,expires_at').single();
  if (error || !data) throw new StoreSetupError('setup_storage_unavailable', true);
  return { jobId: data.id, status: 'planned', expiresAt: data.expires_at, actions: preview,
    warnings: manifest.platform === 'ios' ? ['New Apple product prices are resolved after draft creation; unsupported exact price points stop setup without substituting a price.', 'Apple review metadata, screenshots, agreements and approval remain required.'] : ['Base plans remain draft unless activateBasePlans is explicitly approved.', 'Store agreements, app upload and merchant setup remain required.'] };
}
export async function readSubscriptionJob(caller: string, jobId: string) {
  const sb = await db();
  const { data, error } = await sb.from('mobile_subscription_jobs').select('id,caller_tag,manifest,account_binding,preview,status,results,expires_at,lease_until').eq('id', jobId).eq('caller_tag', caller).maybeSingle();
  if (error) throw new StoreSetupError('setup_storage_unavailable', true);
  return data;
}
export async function runSubscriptionJob(caller: string, jobId: string, credentials: StoreCredentials) {
  const job = await readSubscriptionJob(caller, jobId);
  if (!job) throw new StoreSetupError('setup_not_found');
  if (job.account_binding !== accountBinding(credentials)) throw new StoreSetupError('store_account_mismatch');
  if (job.status === 'completed') return { jobId, status: 'completed', results: job.results };
  if (Date.parse(job.expires_at) <= Date.now()) throw new StoreSetupError('setup_expired');
  const manifest = SubscriptionManifestSchema.parse(job.manifest);
  const sb = await db();
  const claim = await sb.rpc('claim_mobile_subscription_run', { p_id: jobId, p_caller: caller });
  if (claim.error) throw new StoreSetupError('setup_storage_unavailable', true);
  if (!claim.data) throw new StoreSetupError('setup_busy', true);
  let outcome: { status: 'partial' | 'completed'; results: unknown };
  try { outcome = await applySubscriptions(manifest, await storeClient(credentials)); }
  catch (error) { outcome = { status: 'partial', results: [{ status: 'failed', error: safeStoreError(error) }] }; }
  const saved = await sb.from('mobile_subscription_jobs').update({ status: outcome.status, results: asJson(outcome.results), lease_until: null, run_token: null, updated_at: new Date().toISOString() }).eq('id', jobId).eq('caller_tag', caller).eq('run_token', claim.data).eq('status', 'running').select('id').maybeSingle();
  if (saved.error || !saved.data) throw new StoreSetupError('setup_progress_unconfirmed', true);
  return { jobId, ...outcome };
}