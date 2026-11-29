import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const script = readFileSync(new URL('./startup-navigation.js', import.meta.url), 'utf8');
function runtime(origin = 'https://getmonex.app', pathname = '/') {
  const events = [], timers = [];
  const location = { origin, pathname };
  const history = { state: null, replaceState(state, title, url) {
    this.state = state;
    if (url != null) location.pathname = new URL(url, origin).pathname;
    return 'preserved-result';
  } };
  const original = history.replaceState;
  runInNewContext(script, { location, history,
    window: { dispatchEvent: event => events.push(event) },
    setTimeout: fn => timers.push(fn),
    PopStateEvent: class { constructor(type, options) { this.type = type; this.state = options.state; } },
  });
  return { events, timers, history, original };
}
test('initial redirect notifies after mount once and preserves auth/history state', () => {
  const r = runtime();
  const state = { usr: { returnTo: '/dashboard' }, key: 'login', idx: 0 };
  assert.equal(r.history.replaceState(state, '', '/login'), 'preserved-result');
  assert.equal(r.events.length, 0);
  r.timers.forEach(fn => fn());
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0]?.type, 'popstate');
  assert.equal(r.events[0]?.state, state);
  r.history.replaceState(state, '', '/dashboard');
  assert.equal(r.timers.length, 1);
});
test('does not intercept other origins or direct non-root launches', () => {
  for (const [origin, path] of [['https://custardai.dev', '/'], ['https://getmonex.app.attacker.test', '/'], ['https://getmonex.app', '/login']]) {
    const r = runtime(origin, path);
    assert.equal(r.history.replaceState, r.original);
  }
});
test('router initialization without a URL does not schedule a notification', () => {
  const r = runtime();
  r.history.replaceState({ idx: 0 }, '');
  assert.equal(r.timers.length, 0);
});