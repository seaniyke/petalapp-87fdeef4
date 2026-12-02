/* Optional website adapter. Uses the installed Dev54 bridge; no SDK or auth storage. */
(function (root) {
  'use strict';
  if (!root || root.Dev54Web) return;
  function runtime() { return root.dev54 || null; }
  function refresh() {
    var native = runtime();
    if (root.document && root.document.documentElement) {
      root.document.documentElement.toggleAttribute('data-dev54-native', !!native);
    }
    return !!native;
  }
  root.Dev54Web = Object.freeze({
    isNative: function () { return !!runtime(); },
    /* Inside the app only: leave public marketing paths for the app entry. Website decides sign-in. */
    skipLanding: function (options) {
      var o = options || {};
      if (!runtime() || !root.location) return false;
      var landing = o.landingPaths || ['/'];
      if (landing.indexOf(root.location.pathname) < 0) return false;
      var target = o.isSignedIn ? (o.appPath || '/dashboard') : (o.signInPath || '/login');
      if (target === root.location.pathname || target.charAt(0) !== '/' || target.charAt(1) === '/') return false;
      root.location.replace(target);
      return true;
    },
    refresh: refresh,
    impact: async function (style) {
      var native = runtime();
      if (!native || !native.haptics) return false;
      try { await native.haptics.impact({ style: style || 'light' }); return true; }
      catch (_) { return false; } // Optional feedback never blocks a website action.
    },
    confirmLocalPresence: async function (reason) {
      var native = runtime();
      if (!native || !native.biometrics) return false;
      if (!(await native.biometrics.isAvailable())) return false;
      await native.biometrics.authenticate({ reason: reason || 'Confirm it is you' });
      return true; // Device presence only; never a website login or server authorization.
    }
  });
  if (root.addEventListener) root.addEventListener('dev54:insets', refresh);
  if (root.document) root.document.addEventListener('DOMContentLoaded', refresh);
  refresh();
})(typeof window === 'undefined' ? null : window);
