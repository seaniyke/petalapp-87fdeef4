import test from 'node:test';
import assert from 'node:assert/strict';
import { createIntegrations } from '../shell/native/integrations.mjs';
import { dependenciesFor } from '../lib/dependencies.mjs';
function sessions(sdk) {
  let ready;
  const initialize = sdk.init;
  sdk.registerSessionReadyListener = async callback => { ready = callback; };
  sdk.isSessionReady = async () => true;
  sdk.init = async value => { await initialize(value); ready?.(); };
  return sdk;
}

test('camera captures only after the OS explicitly grants permission', async () => {
  let captures = 0;
  const api = createIntegrations({ camera: true }, { Camera: {
    requestPermissions: async () => ({ camera: 'denied' }), getPhoto: async () => { captures++; },
  } });
  await assert.rejects(api.takePhoto(), /permission/);
  assert.equal(captures, 0);
});
test('camera capture uses native camera and does not silently save to the gallery', async () => {
  let options;
  const api = createIntegrations({ camera: true }, { Camera: {
    requestPermissions: async () => ({ camera: 'granted' }), getPhoto: async value => { options = value; return { path: 'photo' }; },
  } });
  assert.deepEqual(await api.takePhoto(), { path: 'photo' });
  assert.equal(options.source, 'CAMERA'); assert.equal(options.saveToGallery, false);
});
test('push denial never registers a device', async () => {
  let count = 0;
  const api = createIntegrations({ push: true }, { PushNotifications: {
    addListener: async () => {}, checkPermissions: async () => ({ receive: 'prompt' }),
    requestPermissions: async () => ({ receive: 'denied' }), register: async () => { count++; },
  } });
  assert.deepEqual(await api.requestPushPermission(), { granted: false }); assert.equal(count, 0);
});
test('push registers listeners before registration and forwards the actual token', async () => {
  const callbacks = new Map(); const events = [];
  const api = createIntegrations({ push: true }, { PushNotifications: {
    addListener: async (name, callback) => { callbacks.set(name, callback); },
    checkPermissions: async () => ({ receive: 'granted' }),
    register: async () => { assert.equal(callbacks.size, 4); callbacks.get('registration')({ value: 'test-token' }); },
  } }, (name, value) => events.push([name, value]));
  assert.deepEqual(await api.requestPushPermission(), { granted: true });
  assert.deepEqual(events, [['push-registration', { value: 'test-token' }]]);
});
test('AppsFlyer never starts or records an event without explicit consent', async () => {
  let starts = 0;
  const api = createIntegrations({ appsFlyer: { devKey: 'test-only-key' } }, { AppsFlyer: { start: async () => { starts++; } } });
  await assert.rejects(api.logAttributionEvent('purchase'), /consent/);
  await assert.rejects(api.setAttributionConsent({}), /Explicit/);
  assert.equal(starts, 0);
});
test('AppsFlyer disables advertising identifiers before starting and honours revocation', async () => {
  const calls = [];
  const sdk = Object.fromEntries(['setDisableAdvertisingIdentifiers','setDisableIDFVCollection',
    'setDisableAppleAdsAttribution','setConsentData','init','stop','start','logEvent'].map(name => [name, async value => { calls.push([name, value]); }]));
  const api = createIntegrations({ platform:'ios', appsFlyer: { devKey: 'test-only-key', appleAppId: '123456789' } }, { AppsFlyer: sessions(sdk) });
  await api.setAttributionConsent({ dataUsage: true, subjectToGDPR: true });
  assert.deepEqual(calls[0], ['setDisableAdvertisingIdentifiers', { disable: true }]);
  assert.deepEqual(calls.find(([name]) => name === 'init'), ['init', { devKey: 'test-only-key', appId: '123456789' }]);
  await api.logAttributionEvent('purchase', { amount: 25 });
  assert.deepEqual(calls.at(-1), ['logEvent', { eventName: 'purchase', eventValues: { amount: 25 } }]);
  await api.setAttributionConsent({ dataUsage: false, subjectToGDPR: true });
  assert.deepEqual(calls.at(-1), ['stop', { shouldStop: true }]);
  await assert.rejects(api.logAttributionEvent('purchase'), /consent/);
});
test('racing AppsFlyer startup and revocation finish stopped, never restart afterwards', async () => {
  let running = false;
  const sdk = Object.fromEntries(['setDisableAdvertisingIdentifiers','setDisableIDFVCollection','setDisableAppleAdsAttribution',
    'setConsentData','init'].map(name => [name, async () => {}]));
  sdk.start = async () => { running = true; }; sdk.stop = async value => { running = !value.shouldStop; };
  const api = createIntegrations({ appsFlyer: { devKey: 'test-only-key' } }, { AppsFlyer: sessions(sdk) });
  await Promise.all([api.setAttributionConsent({ dataUsage: true, subjectToGDPR: false }),
    api.setAttributionConsent({ dataUsage: false, subjectToGDPR: false })]);
  assert.equal(running, false);
});
test('selected SDKs are installed at exact versions; unselected SDKs are absent', () => {
  const plain = dependenciesFor('ios', {});
  assert.equal(plain['@capacitor/push-notifications'], undefined);
  const full = dependenciesFor('ios', { camera: true, push: true, appsFlyer: {} });
  assert.equal(full['@capacitor/camera'], '8.2.7');
  assert.equal(full['@capacitor/push-notifications'], '8.1.3');
  assert.equal(full['appsflyer-capacitor-plugin'], '7.0.4');
});
test('Android attribution never calls iOS-only RPC methods', async () => {
  let starts = 0;
  const sdk = Object.fromEntries(['setDisableAdvertisingIdentifiers','setConsentData','init','stop'].map(name => [name, async () => {}]));
  sdk.setDisableIDFVCollection = async () => { throw new Error('iOS-only method'); };
  sdk.setDisableAppleAdsAttribution = async () => { throw new Error('iOS-only method'); };
  sdk.start = async () => { starts++; };
  const api = createIntegrations({ platform:'android', appsFlyer:{devKey:'test-only-key'} },{AppsFlyer:sessions(sdk)});
  await api.setAttributionConsent({dataUsage:true,subjectToGDPR:false});
  assert.equal(starts,1);
});