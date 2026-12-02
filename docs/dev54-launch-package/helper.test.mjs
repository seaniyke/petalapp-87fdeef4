import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('./dev54-web-helper.js', import.meta.url), 'utf8');
function load(native) {
  const listeners = new Map();
  const attributes = new Map();
  const window = {
    ...(native ? { dev54: native } : {}),
    document: { documentElement: { toggleAttribute: (name, on) => attributes.set(name, on) }, addEventListener: (name, fn) => listeners.set(name, fn) },
    addEventListener: (name, fn) => listeners.set(name, fn),
  };
  vm.runInNewContext(source, { window });
  return { window, listeners, attributes };
}
test('SSR evaluation needs no browser globals', () => { vm.runInNewContext(source, {}); });
test('normal website invokes no native authentication or feedback', async () => {
  const { window } = load();
  assert.equal(window.Dev54Web.isNative(), false);
  assert.equal(await window.Dev54Web.impact(), false);
  assert.equal(await window.Dev54Web.confirmLocalPresence(), false);
});
test('native feedback preserves the requested style', async () => {
  let observed;
  const { window } = load({ haptics: { impact: async value => { observed = value; } } });
  assert.equal(await window.Dev54Web.impact('medium'), true);
  assert.equal(observed.style, 'medium');
});
test('optional haptic errors cannot block website operations', async () => {
  const { window } = load({ haptics: { impact: async () => { throw new Error('disabled'); } } });
  assert.equal(await window.Dev54Web.impact(), false);
});
test('unavailable biometrics do not attempt authentication', async () => {
  let called = false;
  const { window } = load({ biometrics: { isAvailable: async () => false, authenticate: async () => { called = true; } } });
  assert.equal(await window.Dev54Web.confirmLocalPresence(), false);
  assert.equal(called, false);
});
test('biometric cancellation is not converted into a successful confirmation', async () => {
  const { window } = load({ biometrics: { isAvailable: async () => true, authenticate: async () => { throw new Error('canceled'); } } });
  await assert.rejects(window.Dev54Web.confirmLocalPresence(), /canceled/);
});
test('successful biometric confirmation forwards reason without storing credentials', async () => {
  let reason;
  const { window } = load({ biometrics: { isAvailable: async () => true, authenticate: async value => { reason = value.reason; } } });
  assert.equal(await window.Dev54Web.confirmLocalPresence('Unlock saved session'), true);
  assert.equal(reason, 'Unlock saved session');
  assert.equal(window.localStorage, undefined);
});
test('late runtime installation is detected and adapter does not replace the bridge', () => {
  const { window, listeners, attributes } = load();
  const bridge = { version: '1.3.0' };
  window.dev54 = bridge;
  listeners.get('dev54:insets')();
  assert.equal(window.Dev54Web.isNative(), true);
  assert.equal(attributes.get('data-dev54-native'), true);
  assert.equal(window.dev54, bridge);
  const helper = window.Dev54Web;
  vm.runInNewContext(source, { window });
  assert.equal(window.Dev54Web, helper);
});
