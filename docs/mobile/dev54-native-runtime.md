# Dev54 native runtime contract

Runtime version 1.1.0, implemented 1 December 2026. API/runner publication and physical-device acceptance are separate from source implementation.

## Ownership and integration

Petal supplies one owned native runtime through its existing signed wrapper-source flow. Dev54 uses `window.dev54`; do not inject a second native adapter or URL-scheme command transport. The standalone delivery kit is not a second production runner. No customer-supplied arbitrary initial scripts are accepted.

Privileged native methods are exposed only to the configured website's exact HTTPS origin and main frame. Associated link domains do not grant native privileges to third-party frames or OAuth/payment pages. Android uses origin-restricted `WebViewCompat` messages, not a globally exposed `JavascriptInterface`; iOS validates both the message frame and current top origin. Existing Capacitor delegates and authentication/navigation are retained.

## Build submission

Continue using `POST https://api.custardai.dev/api/public/v1/mobile/builds` with the existing Dev54 developer bearer key.

```json
{
  "appName": "Customer App",
  "url": "https://customerapp.com",
  "bundleId": "com.customer.app",
  "platform": "android",
  "delivery": "preview",
  "backgroundColor": "#006B68",
  "statusBarTheme": "auto",
  "features": ["haptics", "biometrics", "sharing"],
  "associatedDomains": ["customerapp.com", "app.customerapp.com"],
  "urlScheme": "customerapp",
  "watermark": true
}
```

- `statusBarTheme`: `light` / `dark` means status-bar **icon/text brightness**, not website theme; `auto` is the default and derives contrast from the current `theme-color` or build background.
- The six existing features remain `haptics`, `biometrics`, `sharing`, `camera`, `microphone`, `push`. Selected bridge features are enforced natively as well as in JavaScript. Clipboard and status bar need no additional feature flag.
- Existing Android signing fields and iOS `delivery: "testflight"` rules are unchanged. This work does not create a new Apple-account connection, tester-invitation flow, or store-submission product.
- Accepted responses include `nativeBridgeVersion: "1.0.0"` and `statusBarTheme`.

## Runtime methods

`window.dev54.platform` is `android` or `ios`; `version` is `1.0.0`.

| Method | Result |
|---|---|
| `haptics.impact({style})` | Promise; light / medium / heavy / soft / rigid; Android approximates patterns according to hardware |
| `haptics.notification({type})` | Promise; success / warning / error |
| `haptics.selection()` | Promise |
| `biometrics.isAvailable()` | Promise of boolean |
| `biometrics.authenticate({reason})` | Promise of `{success, error?}`; cancellation/unavailable never counts as success |
| `share({title?,text?,url?})` | Promise of `{success}`; Android means the chooser opened, iOS means sharing completed |
| `clipboard.writeText(text)` | Promise of void |
| `clipboard.readText()` | Promise of string; OS paste privacy/permission behavior applies |
| `statusBar.setStyle({style,backgroundColor?})` | Promise; explicit override stops automatic theme observation for that document |

Rejected requests preserve safe `code` values such as `feature_disabled`, `biometrics_busy`, `native_timeout`, `native_operation_failed`. Biometrics are not a replacement for website authentication or transaction authorization.

## Safe areas and launch styling

The native document-start script publishes `--dev54-safe-top`, `--dev54-safe-bottom`, `--dev54-safe-left`, `--dev54-safe-right` in CSS pixels, updates on native layout/insets changes, and emits `dev54:insets` with the new values. Keyboard occlusion is separate: `--dev54-keyboard-height`; it is not added to `safe-bottom`.

The earliest measurable snapshot is injected; unavailable native layout initially yields zero until layout reports actual values. Do not promise nonzero insets before the OS has measured its view. The website must consume these variables deliberately; universal body padding would double-inset already safe-area-aware sites. Android requires a System WebView supporting document-start scripts and restricted web messages.

Android and iOS use the configured launch/background color and centered app imagery. The status bar follows `meta[name="theme-color"]` changes; opaque CSS colors are normalized, with the build background as fallback. OS edge-to-edge rules may control the Android status-bar background itself, while icon brightness remains adjustable.

## Verified links and certificate evidence

iOS merges `applinks:<host>` entitlements, preserves unrelated capabilities, and enables Associated Domains before obtaining signing profiles. The customer must host a matching `/.well-known/apple-app-site-association` containing the correct Apple team and bundle identifiers.

Android configures verified HTTPS intent filters. Dev54 must guide customers to host `/.well-known/assetlinks.json`. Cold and warm links reuse the existing App plugin, mapping verified domains/custom schemes to the configured website origin while preserving path, query and fragment. A launch link is not replayed on every later navigation.

On completed Android builds, `GET .../mobile/builds/:buildId` returns:

```text
signing.android.certificateSha256Fingerprint  32 uppercase colon-separated bytes
signing.android.certificateKind              "installed-apk" or "upload"
signing.android.bundleId                     the built package identifier
```

The certificate is extracted from the actual produced artifact. `signing` is `null` on old builds, iOS builds, failures or unavailable/invalid certificate evidence. Metadata retrieval is bounded, authenticated to the runner only, disallows untrusted hosts and redirects, and never returns raw runner payloads or signing secrets.

**Important:** A preview APK fingerprint applies to that exact debug-signed APK. An AAB fingerprint is the **upload certificate**, not Google's Play App Signing certificate. Production Play-installed `assetlinks.json` must include the Play App Signing certificate from the customer's Play account; this API does not invent or substitute it.

## Acceptance evidence and deployment

Local tests exercise bridge request/results, origin/frame refusal, feature flags, safe/keyboard insets, theme changes, cold/warm links, iOS entitlement merging, Android installation, certificate extraction parsing, secure artifact retrieval and the actual API handlers. Local HTTP checks using Dev54's credential confirm connection validation, invalid theme rejection and signed native source retrieval.

Before telling Dev54 these features are live:

1. Publish the API and deploy the committed runner recipe; the builder health version is `2026-12-01-dev54-modern-mobile`.
2. Compile a fresh APK and a signed iPhone build, inspect the packaged runtime and certificate response.
3. On physical devices verify notch/rotation/keyboard, biometrics success/cancel/unavailable, native sharing/clipboard, runtime theme changes, launch imagery and cold/warm verified links.
4. Verify installed Play app links with the Play App Signing certificate and iOS links with the customer's association file/provisioning entitlement.

No new physical-device, signed-iOS, or production deployment acceptance is claimed by the local tests.
## Modern mobile additions (runtime 1.1.0)

Both approved phases extend the same `window.dev54` runtime; existing feature flags and partner build endpoints remain unchanged. No second SDK adapter, independent notification provider or native build pipeline is introduced.

| API | Contract |
| --- | --- |
| `browser.open({url})` | HTTPS only; iOS Safari View Controller / Android Custom Tabs. Resolves `{opened:true}`, not proof of checkout/sign-in completion. |
| `browser.authenticate({url,callbackScheme})` | OS auth session on iOS, Custom Tabs + app callback on Android. The scheme must be configured by `urlScheme`. Resolves `{url}` or rejects with a safe cancellation/failure/timeout code. |
| `network.getStatus()` | `{connected:boolean}`; connectivity is not a guarantee that the website/server is healthy. |
| `app.getState()` | `{state:'active'|'inactive'|'background'}`. |
| `download({url,filename?})` | App-owned blob or HTTPS; fetch uses browser same-origin cookie/CORS rules. Bounded to 20 MiB even without Content-Length; exports through native Save/share sheet. `{opened:true,filename}` means sheet opened, not that the user saved. |
| `push.requestPermission()` | Existing Capacitor PushNotifications permissions, `{receive:...}`. Explicit user action required; never prompts on launch. Requires `push` feature. |
| `push.getToken()` | After granted permission, registers with the existing SDK and returns `{token,provider:'apns'|'fcm'}`. Concurrent callers share registration. Missing Android setup rejects `push_not_configured`; unavailable SDK, denial, registration failure and timeout have distinct codes. |
| `review.request()` | Native Apple/Play review request, `{requested:true}`. The OS may suppress the prompt; no rating or display guarantee. Play eligibility requires a suitable Play-distributed app/account. |

### Events

- `dev54:networkChange`: `{connected}`.
- `dev54:appState`: `{state}`; the website decides how to pause/resume its activity. Native apps may be suspended before asynchronous website work finishes.
- `dev54:pushToken`: `{token,provider}` including rotated tokens; Dev54/customer backend must register/update these securely for the signed-in customer and remove associations on logout.
- `dev54:pushNotificationReceived`: existing SDK notification payload.
- `dev54:pushNotificationOpened`: `{actionId,data}`. An optional `data.url` navigates only to the website’s exact origin (relative paths supported); external targets are not opened automatically.
- `dev54:downloadError` / `dev54:browserError`: safe `{code}` for caller logging.

Push tap listeners install once per document as soon as the SDK is ready, including retained launch events, without prompting or registering on launch. Website-owned sign-in/session state is never replaced by native biometrics or notification tokens.

### Navigation and offline behavior

Android system Back uses the WebView’s actual navigation stack, delegating to the normal OS behavior only when no back entry exists; it does not guess from `history.length`. iOS enables WebView back/forward swipe gestures. External HTTPS navigation opens the native browser unless the hostname is explicitly allowed for in-WebView navigation; anchors and external popups are covered by the bridge, native navigation covers top-level redirects. Same-origin form/history behavior is not rewritten. Applications relying on a JavaScript popup handle / `postMessage` must integrate the explicit authentication API instead.

A native, app-branded load-failure screen provides Retry and connectivity-restored retry on both platforms. Already loaded content is not erased just because connectivity drops. This is not an offline data store, does not make server workflows work offline, and does not guarantee store approval under Apple’s minimum-functionality requirements.

Use `browser.authenticate` for OAuth, not ordinary Safari View Controller alone. The caller must create/validate OAuth state and PKCE, register the configured redirect scheme with the provider, exchange the authorization code securely, and hydrate the website’s session. Petal never injects credentials into arbitrary outbound URLs or promises that moving an existing WebView login automatically authenticates the website. The 120-second bridge deadline applies; Android releases an abandoned auth session shortly before it.

### Native files and downloads

The bridge intercepts `download` anchors and app-owned blob URLs. Android’s download listener fetches in the trusted website context, then shares through a non-exported FileProvider restricted to `dev54-exports/` cache files, without broad storage permission. Old Android cache exports expire after 24 hours when a later export runs; the OS can also reclaim cache. iOS navigation delegates preserve Capacitor’s unhandled callbacks and support native WKDownload attachments/non-displayable main-frame content. Native WKDownload requires a declared length at most 20 MiB; unknown-length downloads should use `dev54.download`, which streams with the same bound. Third-party HTTPS exports require CORS approval or a signed download URL; app cookies are never forwarded to arbitrary third-party hosts. Files are never persisted to public storage silently.

### Android push setup through the same API

When requesting Android notifications, provide the public Firebase Android app configuration (not a server/service-account credential):

```text
features: ["push", ...]
push.android.googleServicesJson: JSON string containing the app's public google-services.json
```

The API validates that this configuration contains the requested `bundleId`, rejects private-key/service-account fields and ships only allow-listed public application metadata. The runner installs the already-used Capacitor push SDK, copies the config and applies Google Services resources. A build may still proceed without configuration, but the POST response includes `configurationWarnings:[{code:"push_not_configured",...}]`, and token calls refuse explicitly. No customer Firebase server key or Apple push key travels in the source link. iOS uses the existing APNs callbacks, entitlement and signing flow; the sender still needs its own push-provider setup. Petal is not automatically sending notifications on the customer's behalf.

### Validation for this update

- 104 mobile runtime/wrapper/API/navigation regression tests passed, including permission denial, no launch prompt, concurrent registration, token rotation, internal-only tap routing, OAuth callback isolation, unsafe URL refusal, over-limit/chunked download cancellation, public config validation and restricted export paths.
- The real Capacitor 8 Android shell compiled with Android SDK 36 / Java 21 and the native browser/review dependencies. This is compiler evidence, not a device test or a production runner deployment.
- Chromium exercised external-link interception, notification registration/tap rejection, network/lifecycle events, and real blob fetching/encoding through simulated native transport; no page errors. Native UI appearance and actual APNs/FCM delivery were not simulated as acceptance evidence.
- Signed iOS compilation and physical-device acceptance remain required; this environment has no Xcode or iOS device. Publishing and deployment of the updated runner recipe are still required before partners receive these capabilities.

Pull-to-refresh and customizable scroll bouncing were not part of the two approved phases and remain unchanged.
