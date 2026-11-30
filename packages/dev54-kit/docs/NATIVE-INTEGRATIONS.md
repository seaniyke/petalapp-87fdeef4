# Dev54 native integration contract — v0.2.0

## Implementation and evidence

The iOS microphone/biometric refusal is replaced by native implementations. Camera, push and AppsFlyer now accept valid configuration. The runner installs selected SDKs at exact versions and bundles their actual JavaScript proxies for remote websites.

Custard AI's existing iOS app works in TestFlight and awaits App Store review, as confirmed by its owner. These NEW integrations require their own signed-build/device acceptance; an older app cannot prove new SDK behaviour. This source package does not deploy Dev54 itself.

## Immutable configuration

Use `config.example.json`, selecting `camera`, `push`, `microphone`, `biometrics` as booleans. Enable AppsFlyer with `appsFlyer: {devKey: <mobile SDK dev key>, appleAppId: <numeric App Store ID>}`. The Apple ID is required on iOS. SDK dev keys are shipped in mobile binaries; NEVER put account API tokens, signing keys or service-account JSON into app configuration.

`microphoneOrigins` contains exact, verified HTTPS origins, including the app's origin. Voice frames require separate explicit approval; no wildcard hosts. `permissionDescriptions` can override `NSMicrophoneUsageDescription`, `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription` and `NSFaceIDUsageDescription` with the customer's actual purpose. Preview/store status comes only from the authorized workflow, not a browser-provided flag.

## Website API

Only the exact verified HTTPS main page receives `window.Dev54AppNative`; unrelated origins and child frames do not. Ordinary browsers do not gain native permissions.

```js
const native = window.Dev54AppNative;
const photo = await native.takePhoto(); // explicit OS permission, native camera, URI result
const chosen = await native.choosePhoto(); // OS photo picker
const permission = await native.requestPushPermission(); // user action, not automatic
await native.unregisterPush(); // also revoke the saved token server-side
await native.lock();

window.addEventListener('dev54:push-registration', event => {
  // event.detail.value is APNs on iOS / FCM on Android.
  // Send via authenticated HTTPS to the customer's server and then an app-scoped
  // Dev54 registration handler. Never log tokens or place them in URLs.
});
window.addEventListener('dev54:push-received', event => { /* foreground payload */ });
window.addEventListener('dev54:push-action', event => { /* validate navigation target */ });
window.addEventListener('dev54:push-error', event => { /* inline failure state */ });

// Call only after your consent UI has obtained the person's decision.
await native.setAttributionConsent({dataUsage: true, subjectToGDPR: true});
await native.logAttributionEvent('purchase', {currency: 'NGN', amount: 1000});
await native.setAttributionConsent({dataUsage: false, subjectToGDPR: true});
```

Permission denial is not registration success. Tokens arrive asynchronously through the registration event, not `register()`'s return value. The customer's server must persist end-user consent and registration/revocation. Dev54's app owner is not automatically the signed-in end user of the customer's app; registration must verify that customer's identity/session before accepting a recipient reference.

## iOS native behaviour

- `Dev54ViewController.swift` preserves Capacitor's navigation, OAuth callbacks, dialogs and file picker behind a wrapped UI delegate; it does not replace the router or globally intercept history.
- Native bridge messages are forwarded only for the trusted main frame while the trusted top page is active.
- Web capture permits microphone-only requests from approved origins and a trusted top page, with explicit OS permission and a top-page recheck after the prompt. Camera-only and mixed audio/video web requests are denied; camera access uses the explicit native action.
- Selected usage purposes, a required-reason UserDefaults manifest, APNs entitlements, and push AppDelegate callbacks are generated. SDK packages include their own privacy manifests. Review the customer's real privacy disclosures; a shell cannot certify the website's practices.
- Native Face ID/passcode overlay protects launch and returns after more than 60 seconds in the background. Cancellation keeps it covered. A phone without a passcode stays covered with a passcode reminder. This is privacy protection, not website login/payment authorization.
- Preview watermark is outside the website DOM. `preventScreenshots` on iOS covers recent-app/background content; iOS does NOT provide Android-style general screenshot blocking. Never claim otherwise.

## Push credentials and sending

Android: put this app's Firebase `google-services.json` into its encrypted runner group as `DEV54_GOOGLE_SERVICES_JSON`. The package name must equal `appId`. The push plugin supplies FCM integration and Android notification declarations. Google Play credentials are not automatically Firebase messaging credentials.

iOS: the workflow creates/selects the bundle identifier and enables `PUSH_NOTIFICATIONS` before fetching signing profiles. TestFlight/App Store uses production APNs; development-device tokens use sandbox deliberately. AppDelegate forwards real registration success/failure to Capacitor.

`lib/push.mjs` implements server-side sending:

- `sendApplePush`: APNs `.p8`, key ID, Apple team ID, matching bundle ID and registered device token. APNs credentials are DIFFERENT from App Store Connect credentials. Obsolete token responses ask the caller to remove the token.
- `sendAndroidPush`: Firebase service-account JSON with messaging rights and its project ID; scoped Google OAuth and FCM v1.
- Authenticate the caller and verify app/recipient scope BEFORE these helpers. Provider acceptance is not proof a notification appeared or was read. No credentials in browser code.
- Apply `002_native_integrations.sql` after `001_dev54.sql`. Push tokens are encrypted, app-bound, server-only, and consent/revocation-aware. Do not expose token lists to customer web pages.

## AppsFlyer privacy

Uses the official Capacitor 8 RPC SDK and its js-core peer. iOS launch options are forwarded while Capacitor retains link handling. Strict CocoaPods mode excludes IDFA; advertising identifiers and Apple Ads attribution are disabled before start. Explicit consent controls attribution/events; revocation stops collection, including racing startup/revocation. No automatic consent or startup occurs.

This supports consented attribution/events, NOT cross-app advertising tracking. It does not invent ATT consent. Advertising tracking would require a separately reviewed ATT/consent/privacy configuration; it is not silently enabled for every app.

## Store evidence and first-time account requirements

`lib/provider-auth.mjs` signs short-lived Apple authorization and obtains scoped Google access using Web Crypto; verified server handlers obtain keys from the vault. `lib/store-delivery.mjs` reads the exact app/build version:

- Apple uploading/processing/failure, then processed; `testers_available` requires a valid processed build assigned to an internal group containing testers. This means assigned access, not a confirmed installation.
- Google creates a temporary read edit, checks the internal track's exact version, then discards the edit. Drafts/unmatched versions are not available. A completed release still requires testers to join the customer's authorized list.

The customer selects/creates the App Store app record and internal testers in guided initial setup. APIs cannot accept legal agreements or guarantee review. Google may require a first manual upload. Those are real account requirements, not missing native SDKs.

## Release gate

Run `node --test tests/*.test.mjs`, then the actual signed Android/iOS workflows with authorized customer accounts. On Android/iPhone verify login, voice calls, denial/revocation, background transitions, biometrics/passcode cancellation, photo capture/picker, foreground/background push, attribution consent and revocation. Confirm exact versions through store reads and preserve redacted logs, lockfiles and artifact hashes. Passing local tests is not a substitute for signed-device evidence.