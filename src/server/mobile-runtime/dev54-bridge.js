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
    // Native marker so websites can hide marketing chrome with CSS alone.
    var rootEl = document.documentElement;
    if (rootEl.setAttribute) rootEl.setAttribute('data-dev54-native', '');
    if (rootEl.classList) rootEl.classList.add('dev54-native');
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
  function nativePlugin(plugin, method, options) {
    var cap = window.Capacitor;
    if (!trusted() || !cap || !cap.nativePromise) return Promise.reject(Object.assign(new Error('Native SDK unavailable'), { code: 'sdk_unavailable' }));
    return cap.nativePromise(plugin, method, options || {});
  }
  function httpsURL(value) {
    var url = new URL(value, location.href);
    if (url.protocol !== 'https:' || url.username || url.password) throw new TypeError('An HTTPS URL without credentials is required');
    return url.href;
  }
  var purchaseReady = null, purchaseListener = null, purchaseBusy = false;
  function purchaseError(error) {
    var detail = error || {};
    // Capacitor native RevenueCat errors may encode details as JSON in message.
    try { var parsed = JSON.parse(detail.message); if (parsed && typeof parsed === 'object') detail = parsed; } catch (_) {}
    var canceled = detail.userCancelled === true || String(detail.code) === '1';
    return Object.assign(new Error(canceled ? 'Purchase canceled' : 'Store operation failed'), {
      code: canceled ? 'purchase_canceled' : 'purchase_failed',
      providerCode: detail.code == null ? null : String(detail.code), userCancelled: canceled
    });
  }
  function purchaseSDK(method, options) {
    return nativePlugin('Purchases', method, options).catch(function (error) {
      if (error && (error.code === 'sdk_unavailable' || error.code === 'UNIMPLEMENTED')) throw Object.assign(new Error('Purchases SDK unavailable'), { code: 'sdk_unavailable' });
      throw purchaseError(error);
    });
  }
  function readyPurchases() {
    if (!trusted()) return Promise.reject(Object.assign(new Error('Untrusted document'), { code: 'untrusted_document' }));
    if (config.features.indexOf('purchases') < 0) return Promise.reject(Object.assign(new Error('Purchases is not enabled'), { code: 'feature_disabled' }));
    if (!config.purchases || !config.purchases.apiKey) return Promise.reject(Object.assign(new Error('Purchases configuration missing'), { code: 'purchases_not_configured' }));
    var testStore = config.purchases.mode === 'test_store';
    if ((testStore && (config.platform !== 'android' || !/^test_/.test(config.purchases.apiKey))) || (!testStore && /^test_/.test(config.purchases.apiKey))) return Promise.reject(Object.assign(new Error('Purchase environment does not match its SDK key'), { code: 'purchases_not_configured' }));
    if (!purchaseReady) {
      purchaseReady = purchaseSDK('isConfigured').then(function (r) {
        // The native singleton survives full-page navigation. Never reconfigure an identified customer.
        return r.isConfigured ? undefined : purchaseSDK('configure', { apiKey: config.purchases.apiKey });
      }).then(function () {
        var cap = window.Capacitor;
        if (cap && cap.nativeCallback && !purchaseListener) {
          purchaseListener = cap.nativeCallback('Purchases', 'addCustomerInfoUpdateListener', {}, function (info) {
            if (trusted()) window.dispatchEvent(new CustomEvent('dev54:customerInfoUpdated', { detail: info }));
          });
        }
      }).catch(function (error) { purchaseReady = null; throw error; });
    }
    return purchaseReady;
  }
  function purchasesRead(method) {
    return readyPurchases().then(function () { if (!trusted()) throw new Error('Untrusted document'); return purchaseSDK(method); });
  }
  function purchasesMutation(operation) {
    return readyPurchases().then(async function () {
      if (!trusted()) throw new Error('Untrusted document');
      if (purchaseBusy) throw Object.assign(new Error('A purchase or account operation is already in progress'), { code: 'purchase_busy' });
      purchaseBusy = true;
      try { return await operation(); } finally { purchaseBusy = false; }
    });
  }
  var pushInstalled = false, pushRegistering = false, pushToken = null, tokenWaiters = [], activeAuthScheme = null;
  function installPush() {
    if (config.features.indexOf('push') < 0) return Promise.reject(Object.assign(new Error('Push is not enabled'), { code: 'feature_disabled' }));
    if (config.pushConfigured === false) return Promise.reject(Object.assign(new Error('Push configuration is missing'), { code: 'push_not_configured' }));
    var cap = window.Capacitor;
    if (!cap || !cap.nativeCallback) return Promise.reject(Object.assign(new Error('Push SDK unavailable'), { code: 'sdk_unavailable' }));
    if (!pushInstalled) {
      pushInstalled = true;
      cap.nativeCallback('PushNotifications', 'addListener', { eventName: 'registration' }, function (r) {
        pushRegistering = false;
        if (!r || typeof r.value !== 'string' || !r.value) return;
        pushToken = { token: r.value, provider: config.platform === 'ios' ? 'apns' : 'fcm' };
        tokenWaiters.splice(0).forEach(function (w) { clearTimeout(w.timer); w.resolve(pushToken); });
        window.dispatchEvent(new CustomEvent('dev54:pushToken', { detail: pushToken }));
      });
      cap.nativeCallback('PushNotifications', 'addListener', { eventName: 'registrationError' }, function () {
        pushRegistering = false;
        var pushError = Object.assign(new Error('Push registration failed'), { code: 'push_registration_failed' });
        tokenWaiters.splice(0).forEach(function (w) { clearTimeout(w.timer); w.reject(pushError); });
      });
      cap.nativeCallback('PushNotifications', 'addListener', { eventName: 'pushNotificationActionPerformed' }, function (r) {
        var data = r.notification && r.notification.data || {};
        window.dispatchEvent(new CustomEvent('dev54:pushNotificationOpened', { detail: { actionId: r.actionId, data: data } }));
        // A notification may route only to the website's own origin, never arbitrary external URLs.
        try { if (data.url && new URL(data.url, config.origin).origin === config.origin) location.assign(new URL(data.url, config.origin).href); } catch (_) {}
      });
      cap.nativeCallback('PushNotifications', 'addListener', { eventName: 'pushNotificationReceived' }, function (r) { window.dispatchEvent(new CustomEvent('dev54:pushNotificationReceived', { detail: r })); });
    }
    return Promise.resolve();
  }
  async function downloadFile(options) {
    var url = new URL(options.url, location.href);
    if (url.protocol !== 'https:' && !(url.protocol === 'blob:' && url.origin === config.origin)) throw new TypeError('Download must be HTTPS or an app-owned blob');
    if (url.username || url.password) throw new TypeError('URL credentials are not allowed');
    var response = await fetch(url.href, { credentials: 'same-origin' });
    if (!response.ok) throw Object.assign(new Error('Download failed'), { code: 'download_failed' });
    var limit = 20 * 1024 * 1024;
    if (Number(response.headers.get('content-length')) > limit) { if (response.body) await response.body.cancel(); throw Object.assign(new Error('File exceeds 20 MB'), { code: 'file_too_large' }); }
    if (!response.body) throw Object.assign(new Error('Download body unavailable'), { code: 'download_failed' });
    var reader = response.body.getReader(), chunks = [], length = 0;
    while (true) { var part = await reader.read(); if (part.done) break; length += part.value.length; if (length > limit) { await reader.cancel(); throw Object.assign(new Error('File exceeds 20 MB'), { code: 'file_too_large' }); } chunks.push(part.value); }
    var blob = new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
    var base64 = await new Promise(function (resolve, reject) { var r = new FileReader(); r.onload = function () { resolve(String(r.result).split(',')[1]); }; r.onerror = reject; r.readAsDataURL(blob); });
    return call('saveFile', { filename: ('file-' + String(options.filename || url.pathname.split('/').pop() || 'download').replace(/[^a-zA-Z0-9._-]/g, '_')).slice(0, 120), data: base64, mimeType: blob.type });
  }
  window.__dev54Event = function (name, detail) { if (trusted()) window.dispatchEvent(new CustomEvent('dev54:' + name, { detail: detail })); };
  window.dev54 = {
    platform: config.platform, version: '1.3.0',
    purchases: {
      environment: config.purchases && config.purchases.mode === 'test_store' ? 'test_store' : 'store',
      getOfferings: function () { return purchasesRead('getOfferings'); },
      getCustomerInfo: function () { return purchasesRead('getCustomerInfo').then(function (r) { return r.customerInfo; }); },
      purchasePackage: function (identifier, offeringIdentifier) {
        if (typeof identifier !== 'string' || !identifier || (offeringIdentifier != null && typeof offeringIdentifier !== 'string')) return Promise.reject(new TypeError('A package identifier is required'));
        return purchasesMutation(async function () {
          var offerings = await purchaseSDK('getOfferings');
          var offering = offeringIdentifier ? (offerings.all || {})[offeringIdentifier] : offerings.current;
          var selected = offering && (offering.availablePackages || []).find(function (p) { return p.identifier === identifier; });
          if (!selected) throw Object.assign(new Error('Package is not available in this offering'), { code: 'package_unavailable' });
          return purchaseSDK('purchasePackage', { aPackage: selected });
        });
      },
      restorePurchases: function () { return purchasesMutation(function () { return purchaseSDK('restorePurchases'); }).then(function (r) { return r.customerInfo; }); },
      logIn: function (appUserID) {
        if (typeof appUserID !== 'string' || !appUserID.trim() || appUserID.length > 256) return Promise.reject(new TypeError('A stable customer identifier is required'));
        return purchasesMutation(function () { return purchaseSDK('logIn', { appUserID: config.purchases.mode === 'test_store' ? 'dev54-test:' + appUserID : appUserID }); });
      },
      logOut: function () { return purchasesMutation(function () { return purchaseSDK('logOut'); }).then(function (r) { return r.customerInfo; }); }
    },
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
    browser: {
      open: function (options) { return call('browserOpen', { url: httpsURL(options.url) }); },
      authenticate: function (options) {
        if ((config.linkSchemes || []).indexOf(options.callbackScheme) < 0) return Promise.reject(Object.assign(new Error('Callback scheme is not configured'), { code: 'invalid_callback_scheme' }));
        if (activeAuthScheme) return Promise.reject(Object.assign(new Error('Authentication is already open'), { code: 'authentication_busy' }));
        var authUrl = httpsURL(options.url); activeAuthScheme = options.callbackScheme;
        return call('browserAuth', { url: authUrl, callbackScheme: options.callbackScheme }).finally(function () { activeAuthScheme = null; });
      }
    },
    network: { getStatus: function () { return call('networkStatus'); } },
    app: { getState: function () { return call('appState'); } },
    download: downloadFile,
    push: {
      requestPermission: function () { return installPush().then(function () { return nativePlugin('PushNotifications', 'requestPermissions'); }); },
      getToken: function () { return installPush().then(function () { return nativePlugin('PushNotifications', 'checkPermissions'); }).then(function (permissions) {
        if (permissions.receive !== 'granted') throw Object.assign(new Error('Notification permission has not been granted'), { code: 'permission_denied' });
        if (pushToken) return pushToken;
        return new Promise(function (resolve, reject) {
          var waiter = { resolve: resolve, reject: reject, timer: null };
          waiter.timer = setTimeout(function () { tokenWaiters = tokenWaiters.filter(function (w) { return w !== waiter; }); if (tokenWaiters.length === 0) pushRegistering = false; reject(Object.assign(new Error('Push registration timed out'), { code: 'push_timeout' })); }, 30000);
          tokenWaiters.push(waiter);
          if (!pushRegistering) {
            pushRegistering = true;
            nativePlugin('PushNotifications', 'register').catch(function () {
              pushRegistering = false;
              tokenWaiters.splice(0).forEach(function (w) { clearTimeout(w.timer); w.reject(Object.assign(new Error('Push registration failed'), { code: 'push_registration_failed' })); });
            });
          }
        });
      }); }
    },
    review: { request: function () { return call('review'); } },
    statusBar: { setStyle: function (options) { var result = style(options); explicitStyle = true; return result; } }
  };
  document.addEventListener('click', function (event) {
    if (!trusted() || event.defaultPrevented || event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var anchor = event.target && event.target.closest && event.target.closest('a[href]');
    if (!anchor) return;
    try {
      var url = new URL(anchor.href, location.href);
      if (anchor.hasAttribute('download') || url.protocol === 'blob:') {
        event.preventDefault(); downloadFile({ url: url.href, filename: anchor.getAttribute('download') || undefined }).catch(function (error) { window.__dev54Event('downloadError', { code: error.code || 'download_failed' }); });
      } else if (url.protocol === 'https:' && url.origin !== config.origin && !allowedNavigation(url)) {
        event.preventDefault(); window.dev54.browser.open({ url: url.href }).catch(function () { window.__dev54Event('browserError', { code: 'browser_unavailable' }); });
      }
    } catch (_) {}
  }, false);
  function allowedNavigation(url) {
    return (config.allowedHosts || []).some(function (host) { return host === url.hostname || (host.indexOf('*.') === 0 && url.hostname.endsWith('.' + host.slice(2))); });
  }
  var originalOpen = window.open;
  window.open = function (url, target, features) {
    try { var u = new URL(url, location.href); if (u.protocol === 'https:' && u.origin !== config.origin && !allowedNavigation(u)) { window.dev54.browser.open({ url: u.href }).catch(function () {}); return null; } } catch (_) {}
    return originalOpen ? originalOpen.call(window, url, target, features) : null;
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
      if (activeAuthScheme && url.protocol === activeAuthScheme + ":") return;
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
  // Attach retained notification/tap listeners as soon as Capacitor is ready; never prompt on launch.
  var pushAttempts = 0;
  function listenPush() {
    if (config.features.indexOf('push') < 0 || config.pushConfigured === false) return;
    if (window.Capacitor && window.Capacitor.nativeCallback) { installPush().catch(function () {}); }
    else if (++pushAttempts < 100) setTimeout(listenPush, 50);
  }
  listenPush();
  window.addEventListener('pagehide', function () {
    if (purchaseListener && trusted()) { purchaseSDK('removeCustomerInfoUpdateListener', { listenerToRemove: purchaseListener }).catch(function () {}); purchaseListener = null; }
    pending.forEach(function (r) { clearTimeout(r.timer); r.reject(new Error('Document closed')); }); pending.clear(); tokenWaiters.splice(0).forEach(function (w) { clearTimeout(w.timer); w.reject(new Error('Document closed')); });
  });
})();