import { z } from 'zod';
import { MOBILE_WRAPPER_API_ENABLED } from '@/lib/site-flags';
import { callerOf, json, verifyApiCaller } from './service-api.server';
import { SubscriptionPlanSchema, SubscriptionApplySchema } from './mobile-subscription-contract';
import { createSubscriptionPlan, readSubscriptionJob, runSubscriptionJob } from './mobile-subscription-jobs.server';
import { safeStoreError, StoreSetupError } from './mobile-store-http.server';

function reply(body: unknown, status = 200) { const response = json(body, status); response.headers.set('Cache-Control', 'no-store'); return response; }
async function authorize(request: Request) {
  if (!MOBILE_WRAPPER_API_ENABLED) return { denied: reply({ error: 'not_available' }, 404), caller: '' };
  const denied = await verifyApiCaller(request);
  if (denied) { denied.headers.set('Cache-Control', 'no-store'); return { denied, caller: '' }; }
  const caller = callerOf(request);
  if (!caller) return { denied: reply({ error: 'unauthorized' }, 401), caller: '' };
  return { denied: null, caller: caller.kind === 'developer' ? `key:${caller.keyId}` : 'service' };
}
async function input(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > 64000) throw new StoreSetupError('request_too_large');
  try { return JSON.parse(text); } catch { throw new StoreSetupError('invalid_json'); }
}
function failure(error: unknown) {
  if (error instanceof z.ZodError) return reply({ error: 'invalid_request', issues: error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) }, 400);
  const safe = safeStoreError(error);
  const status = safe.code === 'setup_not_found' ? 404 : safe.code === 'setup_busy' || safe.code === 'existing_product_conflict' || safe.code === 'store_account_mismatch' ? 409 : safe.code === 'setup_expired' ? 410 : safe.retryable ? 503 : 400;
  const response = reply({ error: safe.code, details: safe }, status);
  if (safe.retryable) response.headers.set('Retry-After', '30');
  return response;
}
export async function subscriptionPlan(request: Request) {
  const auth = await authorize(request); if (auth.denied) return auth.denied;
  try { const body = SubscriptionPlanSchema.parse(await input(request)); return reply(await createSubscriptionPlan(auth.caller, body.manifest, body.credentials), 201); }
  catch (error) { return failure(error); }
}
export async function subscriptionStatus(request: Request, jobId: string) {
  const auth = await authorize(request); if (auth.denied) return auth.denied;
  try {
    z.string().uuid().parse(jobId);
    const job = await readSubscriptionJob(auth.caller, jobId);
    if (!job) throw new StoreSetupError('setup_not_found');
    return reply({ jobId: job.id, status: job.status, expiresAt: job.expires_at, actions: job.preview, results: job.results });
  } catch (error) { return failure(error); }
}
export async function subscriptionApply(request: Request, jobId: string) {
  const auth = await authorize(request); if (auth.denied) return auth.denied;
  try {
    z.string().uuid().parse(jobId);
    const body = SubscriptionApplySchema.parse(await input(request));
    return reply(await runSubscriptionJob(auth.caller, jobId, body.credentials));
  } catch (error) { return failure(error); }
}