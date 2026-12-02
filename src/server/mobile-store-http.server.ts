import { appleToken, googleToken } from '../../packages/dev54-kit/lib/provider-auth.mjs';
import type { StoreCredentials } from './mobile-subscription-contract';

export class StoreSetupError extends Error {
  constructor(public code: string, public retryable = false, public providerStatus: number | null = null) { super(code); }
}
export function safeStoreError(error: unknown) {
  const e = error instanceof StoreSetupError ? error : new StoreSetupError('store_unavailable', true);
  return { code: e.code, retryable: e.retryable, providerStatus: e.providerStatus };
}
export type StoreClient = Awaited<ReturnType<typeof storeClient>>;
export async function storeClient(credentials: StoreCredentials, fetcher: typeof fetch = fetch) {
  const origin = credentials.provider === 'apple' ? 'https://api.appstoreconnect.apple.com' : 'https://androidpublisher.googleapis.com';
  let token: string;
  try { token = credentials.provider === 'apple' ? await appleToken(credentials) : await googleToken(credentials, 'https://www.googleapis.com/auth/androidpublisher', fetcher); }
  catch { throw new StoreSetupError('store_authentication_failed'); }
  const deadline = Date.now() + 45000;
  async function call(path: string, method = 'GET', body?: unknown): Promise<Record<string, any>> {
    const url = new URL(path, origin);
    if (url.origin !== origin || url.username || url.password) throw new StoreSetupError('unsafe_provider_link');
    if (Date.now() >= deadline) throw new StoreSetupError('setup_time_budget', true);
    let response: Response;
    try { response = await fetcher(url.href, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(8000), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); }
    catch { throw new StoreSetupError('store_unavailable', true); }
    if (!response.ok) {
      const code = response.status === 401 ? 'store_authentication_failed' : response.status === 403 ? 'store_permission_denied' : response.status === 409 ? 'store_conflict' : response.status === 429 ? 'store_rate_limited' : response.status >= 500 ? 'store_unavailable' : 'store_request_rejected';
      throw new StoreSetupError(code, response.status === 429 || response.status >= 500, response.status);
    }
    if (response.status === 204) return {};
    try { return await response.json(); } catch { throw new StoreSetupError('invalid_store_response', true); }
  }
  async function list(path: string): Promise<Array<Record<string, any>>> {
    const rows: Array<Record<string, any>> = [];
    let next: string | null = path;
    for (let page = 0; next && page < 20; page++) {
      const data = await call(next);
      if (!Array.isArray(data['data'])) throw new StoreSetupError('invalid_store_response', true);
      rows.push(...data['data']); next = data['links']?.next ?? null;
    }
    if (next) throw new StoreSetupError('store_catalog_too_large');
    return rows;
  }
  return { call, list };
}