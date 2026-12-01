# Dev54 native runtime contract

Implemented 1 December 2026. API/runner publication and physical-device acceptance are separate from source implementation.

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

1. Publish the API and deploy the committed runner recipe; the builder health version is `2026-12-01-dev54-native-runtime`.
2. Compile a fresh APK and a signed iPhone build, inspect the packaged runtime and certificate response.
3. On physical devices verify notch/rotation/keyboard, biometrics success/cancel/unavailable, native sharing/clipboard, runtime theme changes, launch imagery and cold/warm verified links.
4. Verify installed Play app links with the Play App Signing certificate and iOS links with the customer's association file/provisioning entitlement.

No new physical-device, signed-iOS, or production deployment acceptance is claimed by the local tests.