(function () {
  'use strict';
  var config = window.__DEV54_NATIVE_CONFIG__;
  if (!config || window.top !== window.self || location.origin !== config.origin) return;
  if (window.__dev54RuntimeInstalled) return;
  window.__dev54RuntimeInstalled = true;
  var pending = new Map(), next = 0;
  var documentId = Math.random().toString(36).slice(2) + Date.now();
  function trusted() { return window.top === window.self && location.origin === config.origin; }
  window.__dev54Reply = function (id, result, error) {
    var request = pending.get(id);
    if (!request || !trusted()) return;
    pending.delete(id); clearTimeout(request.timer);
    if (error) request.reject(Object.assign(new Error(error.message), { code: error.code }));
    else request.resolve(result);
  };
  function call(action, options, feature) {
    if (!trusted()) return Promise.reject(new Error('Untrusted document'));
    if (feature && config.features.indexOf(feature) < 0) return Promise.reject(Object.assign(new Error(feature + ' is not enabled'), { code: 'feature_disabled' }));
    return new Promise(function (resolve, reject) {
      var id = documentId + ':' + (++next);
      var timer = setTimeout(function () { pending.delete(id); reject(Object.assign(new Error('Native request timed out'), { code: 'native_timeout' })); }, 120000);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      try {
        var message = { id: id, action: action, options: options || {} };
        if (config.platform === 'ios') window.webkit.messageHandlers.dev54.postMessage(message);
        else window.Dev54Channel.postMessage(JSON.stringify(message));
      } catch (_) { window.__dev54Reply(id, null, { code: 'native_unavailable', message: 'Native channel unavailable' }); }
    });
  }
  var insets = config.insets || { top: 0, bottom: 0, left: 0, right: 0, keyboard: 0 };
  function applyInsets(value) {
    insets = value;
    if (!document.documentElement) return;
    ['top', 'bottom', 'left', 'right'].forEach(function (edge) {
      document.documentElement.style.setProperty('--dev54-safe-' + edge, Math.max(0, Number(value[edge]) || 0) + 'px');
    });
    document.documentElement.style.setProperty('--dev54-keyboard-height', Math.max(0, Number(value.keyboard) || 0) + 'px');
  }
  window.__dev54Insets = function (value) { if (trusted()) { applyInsets(value); window.dispatchEvent(new CustomEvent('dev54:insets', { detail: value })); } };
  applyInsets(insets);
  // document_start can precede creation of the root element.
  var rootObserver = new MutationObserver(function () { applyInsets(insets); if (document.documentElement) rootObserver.disconnect(); });
  if (!document.documentElement) rootObserver.observe(document, { childList: true });
  function valid(value, choices, field) { if (choices.indexOf(value) < 0) throw new TypeError('Invalid ' + field); return value; }
  var explicitStyle = false;
  function style(options) {
    valid(options.style, ['light', 'dark'], 'status bar style');
    if (options.backgroundColor && !/^#[0-9a-f]{6}$/i.test(options.backgroundColor)) throw new TypeError('Invalid backgroundColor');
    return call('statusBar', options);
  }
  window.dev54 = {
    platform: config.platform, version: '1.0.0',
    haptics: {
      impact: function (options) { return call('impact', { style: valid(options.style, ['light', 'medium', 'heavy', 'soft', 'rigid'], 'impact style') }, 'haptics'); },
      notification: function (options) { return call('notification', { type: valid(options.type, ['success', 'warning', 'error'], 'notification type') }, 'haptics'); },
      selection: function () { return call('selection', {}, 'haptics'); }
    },
    biometrics: {
      isAvailable: function () { return call('biometricsAvailable', {}, 'biometrics').then(function (r) { return r.available === true; }); },
      authenticate: function (options) { return call('authenticate', { reason: String(options.reason || 'Authenticate').slice(0, 200) }, 'biometrics'); }
    },
    share: function (data) { return call('share', data, 'sharing'); },
    clipboard: {
      writeText: function (text) { return call('clipboardWrite', { text: String(text) }).then(function () {}); },
      readText: function () { return call('clipboardRead').then(function (r) { return r.text; }); }
    },
    statusBar: { setStyle: function (options) { var result = style(options); explicitStyle = true; return result; } }
  };
  function themeColor(value) {
    if (!value) return null;
    if (/^#[0-9a-f]{6}$/i.test(value)) return value;
    if (/^#[0-9a-f]{3}$/i.test(value)) return '#' + value.slice(1).split('').map(function (c) { return c + c; }).join('');
    // Normalize CSS color names/rgb() without inserting an observer-triggering DOM node.
    try {
      if (!window.CSS || !CSS.supports('color', value)) return null;
      var canvas = document.createElement('canvas'), context = canvas.getContext('2d');
      if (!context) return null;
      context.fillStyle = value;
      return /^#[0-9a-f]{6}$/i.test(context.fillStyle) ? context.fillStyle : null;
    } catch (_) { return null; }
  }
  function theme() {
    if (explicitStyle) return;
    var meta = document.querySelector('meta[name="theme-color"]');
    var color = themeColor(meta && meta.content) || config.backgroundColor;
    var rgb = [1, 3, 5].map(function (n) { return parseInt(color.slice(n, n + 2), 16); });
    var icons = config.statusBarTheme === 'auto' ? (rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114 < 150 ? 'light' : 'dark') : config.statusBarTheme;
    style({ style: icons, backgroundColor: color }).catch(function () {});
  }
  new MutationObserver(theme).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['content', 'name'] });
  document.addEventListener('DOMContentLoaded', function () { applyInsets(insets); theme(); });
  theme();
  call('insets').then(window.__dev54Insets).catch(function () {});
  // Reuse the shell's existing App plugin for cold/warm link delivery.
  function openLink(value) {
    if (!trusted() || !value || !value.url) return;
    try {
      var url = new URL(value.url), target = new URL(config.origin);
      var allowed = url.protocol === 'https:' && (config.linkHosts || []).indexOf(url.hostname) >= 0;
      var scheme = (config.linkSchemes || []).indexOf(url.protocol.slice(0, -1)) >= 0;
      if (!allowed && !scheme) return;
      target.pathname = scheme ? '/' + url.host + url.pathname : url.pathname;
      target.search = url.search; target.hash = url.hash;
      if (target.href !== location.href) location.assign(target.href);
    } catch (_) {}
  }
  var linkAttempts = 0;
  function listenLinks() {
    var cap = window.Capacitor;
    if (cap && cap.nativeCallback && cap.nativePromise) {
      cap.nativeCallback('App', 'addListener', { eventName: 'appUrlOpen' }, openLink);
      cap.nativePromise('App', 'getLaunchUrl', {}).then(function (value) {
        // A launch link must not hijack every later full-page navigation.
        try {
          if (sessionStorage.getItem('__dev54_launch_handled')) return;
          sessionStorage.setItem('__dev54_launch_handled', '1');
        } catch (_) {}
        openLink(value);
      }).catch(function () {});
    } else if (++linkAttempts < 100) setTimeout(listenLinks, 50);
  }
  if ((config.linkHosts || []).length || (config.linkSchemes || []).length) listenLinks();
  window.addEventListener('pagehide', function () { pending.forEach(function (r) { clearTimeout(r.timer); r.reject(new Error('Document closed')); }); pending.clear(); });
})();