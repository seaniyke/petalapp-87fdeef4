import test from 'node:test';
import assert from 'node:assert/strict';
import { validateConfig, audioResources } from '../lib/config.mjs';
import { seal, open } from '../lib/vault.mjs';
import { runner } from '../lib/runner.mjs';
const base = { appId: 'dev.dev54.example', appName: 'Example', webUrl: 'https://example.com', backgroundColor: '#006B68', microphone: true, microphoneOrigins: ['https://example.com'] };
test('microphone grants audio only, never all requested resources', () => {
  const c = validateConfig(base);
  assert.deepEqual(audioResources(c, c.origin, c.origin, ['android.webkit.resource.AUDIO_CAPTURE', 'android.webkit.resource.VIDEO_CAPTURE'], true), ['android.webkit.resource.AUDIO_CAPTURE']);
});
test('microphone requires OS permission', () => assert.deepEqual(audioResources(validateConfig(base), 'https://example.com', 'https://example.com', ['android.webkit.resource.AUDIO_CAPTURE'], false), []));
test('lookalike and untrusted pages cannot capture', () => {
  const c = validateConfig(base);
  for (const origin of ['https://example.com.evil.com', 'http://example.com', 'https://sub.example.com']) assert.deepEqual(audioResources(c, origin, c.origin, ['android.webkit.resource.AUDIO_CAPTURE'], true), []);
  assert.deepEqual(audioResources(c, c.origin, 'https://evil.com', ['android.webkit.resource.AUDIO_CAPTURE'], true), []);
});
test('explicit microphone enablement is required', () => assert.deepEqual(audioResources({ ...validateConfig(base), microphone: false }, 'https://example.com', 'https://example.com', ['android.webkit.resource.AUDIO_CAPTURE'], true), []));
test('private and insecure launch URLs are refused', () => {
  for (const webUrl of ['http://example.com', 'https://127.0.0.1', 'https://app.local', 'https://user:pass@example.com']) assert.throws(() => validateConfig({ ...base, webUrl }));
});
test('camera and push are selectable real integrations', () => {
  const config = validateConfig({ ...base, camera: true, push: true });
  assert.equal(config.camera, true); assert.equal(config.push, true);
});
test('AppsFlyer requires an SDK key and a numeric Apple app ID when supplied', () => {
  assert.throws(() => validateConfig({ ...base, appsFlyer: true }));
  assert.throws(() => validateConfig({ ...base, appsFlyer: { devKey: 'test-only-key', appleAppId: 'wrong' } }));
  assert.equal(validateConfig({ ...base, appsFlyer: { devKey: 'test-only-key', appleAppId: '123456789' } }).appsFlyer.appleAppId, '123456789');
});
test('private credentials and unknown fields never enter the native app configuration', () => {
  const config = validateConfig({ ...base, applePrivateKey:'test-only-value',
    appsFlyer:{devKey:'test-only-key',apiToken:'test-only-value'},
    permissionDescriptions:{NSMicrophoneUsageDescription:'Voice calls',privateKey:'test-only-value'} });
  assert.equal(config.applePrivateKey,undefined);
  assert.equal(config.appsFlyer.apiToken,undefined);
  assert.equal(config.permissionDescriptions.privateKey,undefined);
});
test('vault decrypts only for the correct app and credential type', async () => {
  const master = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const blob = await seal(master, 'app-a', 'apple', 'test-only-credential');
  assert.equal(await open(master, 'app-a', 'apple', blob), 'test-only-credential');
  await assert.rejects(open(master, 'app-b', 'apple', blob));
  await assert.rejects(open(master, 'app-a', 'google', blob));
  assert.notEqual(await seal(master, 'app-a', 'apple', 'test-only-credential'), blob);
});
test('runner sends only selected secure groups and correct workflow', async () => {
  let captured;
  const client = runner('test-only-token', async (url, init) => { captured = JSON.parse(init.body); return new Response(JSON.stringify({ buildId: 'job1' })); });
  assert.deepEqual(await client.start({ appId: 'app1', workflowId: 'dev54-preview', groups: ['app1-config'] }), { id: 'job1', status: 'queued' });
  assert.deepEqual(captured.environment, { groups: ['app1-config'] });
  await assert.rejects(client.start({ appId: 'app1', workflowId: 'unknown' }));
});
test('runner failures never expose response secrets', async () => {
  const client = runner('test-only-token', async () => new Response('sensitive-provider-body', { status: 401 }));
  await assert.rejects(client.read('job1'), { message: 'Runner request failed (401)' });
});