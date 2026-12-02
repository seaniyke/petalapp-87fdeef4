# Dev54 Native Integration & Launch Package v1.2
2 December 2026

Start with `03-Send-to-Dev54.md`, the ready-to-send cover letter. The numbered guide is the consolidated partner contract; the prompts are optional instructions customers can paste into their existing website builders.

Contents:
- `01-Partner-Integration-Guide-v1.2.md`: ownership, customer journey, API, runtime, Steps 1–3, limits and joint acceptance.
- `02-Website-Builder-Prompts.md`: mobile layout, biometric session unlock, explicit OAuth and native purchases.
- `03-Send-to-Dev54.md`: cover letter and questions for the partner.
- `dev54-web-helper.js` and `.css`: optional website adapter/opt-in safe-area classes. No native SDK, credentials or fake authentication.
- `helper.test.mjs`: standalone adapter tests; run `node --test helper.test.mjs`.

## Optional helper installation

Customer website owners host the JS/CSS on their own website and include them after reviewing existing layout and content security policy:

```html
<link rel="stylesheet" href="/dev54-web-helper.css">
<script src="/dev54-web-helper.js" defer></script>
```

For React/server-rendered apps, use this as a client-side asset; detect `window.Dev54Web` only after hydration. No API key belongs here. The injected native bridge remains `window.dev54`; this helper is `window.Dev54Web`. If runtime availability changes after the helper loads, the insets event refreshes detection, or call `Dev54Web.refresh()` after your own readiness handling.

```js
// Optional feedback after a meaningful user action; never automatic on launch.
await window.Dev54Web.impact('light');
// Optional local presence confirmation, only with a separately validated session.
try {
  const confirmed = await window.Dev54Web.confirmLocalPresence('Unlock saved session');
  // confirmed is not website sign-in and does not authorize server access.
} catch (error) {
  // Cancellation/failure: retain locked state and normal sign-in fallback.
}
```

Apply `.dev54-safe-top` or `.dev54-safe-bottom` only to an element whose content needs that inset. They set padding directly, so merge your existing spacing if necessary. Do not apply them to both page and child navigation, or add them to a layout already inset by the shell. Keyboard resizing requires separate layout/device checks.

This helper does not add a login screen, hold credentials, register notification tokens on a server, create paywalls or grant entitlements. Website changes are optional for basic wrapping but necessary for website-specific native actions. Compile/deploy/device acceptance are not performed by this document package.
