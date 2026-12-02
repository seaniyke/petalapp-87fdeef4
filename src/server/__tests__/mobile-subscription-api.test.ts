import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ verify: vi.fn(), caller: vi.fn(), store: vi.fn(), preview: vi.fn(), apply: vi.fn(), rpc: vi.fn() }));
vi.mock('@/server/service-api.server', () => ({ verifyApiCaller: mocks.verify, callerOf: mocks.caller, json: (b: unknown, s = 200) => Response.json(b, { status: s }) }));
vi.mock('../mobile-store-http.server', async importOriginal => {
  const actual = await importOriginal<typeof import('../mobile-store-http.server')>(); return { ...actual, storeClient: mocks.store };
});
vi.mock('../mobile-store-provisioning.server', () => ({ previewSubscriptions: mocks.preview, applySubscriptions: mocks.apply }));
const database = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: { from: database.from, rpc: mocks.rpc } }));
import { subscriptionPlan, subscriptionStatus, subscriptionApply } from '../mobile-subscription-api.server';

const jobId = '189cdbf8-b9eb-4d72-9b7b-6491e604c0dc';
const runId = '8c9e6a7f-95a9-49df-855d-4fcd2b3c4080';
const creds = { provider: 'apple', issuerId: 'd8c6bb6e-8fc5-4c22-a3b0-8de87b6a8e76', keyId: 'ABC1234567', privateKey: '-----BEGIN PRIVATE KEY-----\n' + 'A'.repeat(100) + '\n-----END PRIVATE KEY-----' };
const manifest = { platform: 'ios', appId: '1234567890', groupName: 'Pro', locale: 'en-US', products: [{ productId: 'pro_monthly', name: 'Pro Monthly', description: 'Premium access', period: 'P1M', prices: [{ region: 'USA', currency: 'USD', amount: '9.99' }] }] };
let row: any = null;
let insertData: any;
function request(body: unknown) { return new Request('https://api.custardai.dev/api/public/v1/mobile/subscriptions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
beforeEach(() => {
  vi.resetAllMocks(); row = null; insertData = null;
  mocks.verify.mockResolvedValue(null); mocks.caller.mockReturnValue({ kind: 'developer', keyId: 'dev54-key' });
  mocks.store.mockResolvedValue({}); mocks.preview.mockResolvedValue([{ productId: 'pro_monthly', action: 'create', prices: manifest.products[0]?.prices }]);
  mocks.apply.mockResolvedValue({ status: 'completed', results: [{ productId: 'pro_monthly', status: 'ready', resourceId: 'store-product-id' }] });
  mocks.rpc.mockImplementation(async (_name: string, args: any) => {
    if (!row || row.id !== args.p_id || row.caller_tag !== args.p_caller || row.status === 'running') return { data: null, error: null };
    row.status = 'running'; row.run_token = runId; return { data: runId, error: null };
  });
  database.from.mockImplementation(() => {
    let update: any = null;
    const filters: Array<[string, unknown]> = [];
    const query: any = {
      select: () => query,
      eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
      insert: (value: any) => { insertData = value; row = { ...value, id: jobId, status: 'planned', results: [], expires_at: new Date(Date.now() + 86400000).toISOString() }; return query; },
      update: (value: any) => { update = value; return query; },
      single: async () => ({ data: row, error: null }),
      maybeSingle: async () => {
        if (!row || !filters.every(([k, v]) => row[k] === v)) return { data: null, error: null };
        if (update) row = { ...row, ...update };
        return { data: row, error: null };
      },
    }; return query;
  });
});
async function plan() { const response = await subscriptionPlan(request({ manifest, credentials: creds })); expect(response.status).toBe(201); return response; }
describe('actual subscription API and durable job behavior', () => {
  it('stores only the reviewed manifest and safe preview, never customer private keys', async () => {
    const response = await plan();
    expect(insertData.manifest).toEqual(manifest); expect(insertData.caller_tag).toBe('key:dev54-key');
    expect(insertData).not.toHaveProperty('credentials'); expect(JSON.stringify(insertData)).not.toContain(creds.privateKey);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect((await response.json()).jobId).toBe(jobId); expect(mocks.apply).not.toHaveBeenCalled();
  });
  it('authenticates before parsing credentials or reaching a provider', async () => {
    mocks.verify.mockResolvedValue(Response.json({ error: 'unauthorized' }, { status: 401 }));
    expect((await subscriptionPlan(request({ manifest, credentials: creds }))).status).toBe(401);
    expect(mocks.store).not.toHaveBeenCalled(); expect(database.from).not.toHaveBeenCalled();
  });
  it('binds job reads and applies to the same developer key', async () => {
    await plan(); mocks.caller.mockReturnValue({ kind: 'developer', keyId: 'other-partner' });
    expect((await subscriptionStatus(request({}), jobId)).status).toBe(404);
    expect((await subscriptionApply(request({ confirm: true, credentials: creds }), jobId)).status).toBe(404);
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(mocks.apply).not.toHaveBeenCalled();
  });
  it('requires explicit confirmation and the same store account as the preview', async () => {
    await plan();
    expect((await subscriptionApply(request({ confirm: false, credentials: creds }), jobId)).status).toBe(400);
    const other = { ...creds, issuerId: 'ed42dc71-4734-4e9a-bd42-280a32746b2b' };
    const response = await subscriptionApply(request({ confirm: true, credentials: other }), jobId);
    expect(response.status).toBe(409); expect((await response.json()).error).toBe('store_account_mismatch'); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('executes the stored manifest, reads progress back and never replays a completed job', async () => {
    await plan(); const response = await subscriptionApply(request({ confirm: true, credentials: creds }), jobId);
    expect(response.status).toBe(200); expect((await response.json()).status).toBe('completed');
    expect(mocks.apply.mock.calls[0]?.[0]).toEqual(manifest);
    const status = await subscriptionStatus(request({}), jobId); expect((await status.json()).results[0].resourceId).toBe('store-product-id');
    await subscriptionApply(request({ confirm: true, credentials: creds }), jobId); expect(mocks.apply).toHaveBeenCalledOnce();
  });
  it('reports concurrent setup as retryable rather than starting another store mutation', async () => {
    await plan(); row.status = 'running';
    const response = await subscriptionApply(request({ confirm: true, credentials: creds }), jobId);
    expect(response.status).toBe(409); expect(response.headers.get('Retry-After')).toBe('30'); expect(mocks.apply).not.toHaveBeenCalled();
  });
  it('persists partial results for retry while keeping unknown provider payloads private', async () => {
    await plan(); mocks.apply.mockRejectedValue(new Error('private credential payload must not escape'));
    const response = await subscriptionApply(request({ confirm: true, credentials: creds }), jobId);
    const body = await response.json(); expect(body.status).toBe('partial'); expect(body.results[0].error.code).toBe('store_unavailable');
    expect(JSON.stringify(body)).not.toContain('private credential');
    expect(row.status).toBe('partial');
    mocks.apply.mockResolvedValue({ status: 'completed', results: [] });
    await subscriptionApply(request({ confirm: true, credentials: creds }), jobId); expect(mocks.apply).toHaveBeenCalledTimes(2);
  });
  it('fences an old execution from replacing a newer execution’s result', async () => {
    await plan(); mocks.apply.mockImplementation(async () => { row.run_token = 'new-run'; return { status: 'completed', results: [] }; });
    const response = await subscriptionApply(request({ confirm: true, credentials: creds }), jobId);
    expect(response.status).toBe(503); expect((await response.json()).error).toBe('setup_progress_unconfirmed'); expect(row.status).toBe('running');
  });
  it('rejects expired uncompleted approvals before claiming a lease or contacting the store', async () => {
    await plan(); row.expires_at = '2026-01-01T00:00:00Z';
    expect((await subscriptionApply(request({ confirm: true, credentials: creds }), jobId)).status).toBe(410); expect(mocks.rpc).not.toHaveBeenCalled();
  });
});