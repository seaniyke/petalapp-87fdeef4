# Dev54 Native Integration & Launch Guide
**Version 1.2 · 2 December 2026**  
**Partner API:** `https://api.custardai.dev/api/public/v1`

This supersedes v1.1 and consolidates the current source contracts. “Implemented” means present in Petal's source, not proof that the production API/runner has the latest release or that each new feature has passed physical-device/store acceptance.

## 1. What URL-to-app actually means

Petal compiles a native Android/iOS shell which loads the customer's existing HTTPS website in a platform WebView. The shell supplies device integrations through the existing `window.dev54` bridge. It does **not** automatically rewrite the website into native Swift/Kotlin screens, redesign desktop pages, create an authentication backend, or make a network-dependent website fully offline.

Customers can receive an Android preview without editing their website. A native-feeling interior still depends on a phone-friendly website and, for interactive native features, website calls into the bridge. Customers without source access can change shell branding/settings, but cannot reliably change the website's navigation, login or paywall.

### Recommended customer flow

| Step | Dev54 experience | Petal responsibility |
|---|---|---|
| Enter URL | Confirm app name, final HTTPS origin, app ID, icon and launch background | Load that website in the owned shell |
| Readiness | Check phone layout, sign-in, terms/privacy and requested native integrations | Provide exact supported configuration and bridge contract |
| First preview | Submit once, show queue/progress/cancel/error, then download APK | Schedule, compile and return caller-scoped status/artifact |
| Optional polish | Offer relevant website-builder prompts, not a mandatory master prompt | Keep one injected runtime, no duplicate SDKs |
| Store setup | Customer developer accounts, signing, app records, product settings and explicit approval | Use existing runner and reviewed subscription provisioning |
| Acceptance | Install, test features and verify delivery with the customer | Surface safe failures/evidence; never promise store approval |

An APK is downloadable **after compilation succeeds**, not instantly on URL entry. Queue capacity can delay compilation. Show `queuedAt` and do not describe a queued job as frozen.

## 2. Ownership: no duplication

- **Dev54:** users, app editor, customer website/source access, brand assets, billing/licence decision, secure customer credential vault, onboarding and customer-facing status.
- **Petal:** native shell, injected native runtime, native dependencies, runner handoff, compilation, scoped build status/artifacts and approved store setup execution.
- **Customer website/server:** website identity/session, secure OAuth completion, notification token association, protected entitlements and business authorization.
- **RevenueCat:** native purchases/customer purchase information; Apple/Google remain the store authorities.

Do not ask customers for Codemagic credentials. Do not install Despia or another wrapper into this flow. If Dev54 already has a website adapter, map it to the injected `window.dev54`; never replace that global or introduce a second native purchase system. The included `Dev54Web` helper is optional and delegates only to the existing bridge.

## 3. Launch styling, safe areas and authentication — precise boundaries

### Launch and branding

Source supports `appName`, `iconUrl`, `backgroundColor` and `statusBarTheme`. Runner installation configures Android launch artwork and iOS launch background/splash assets. There is no separate `splashImageUrl` field or animated custom splash contract. Icon fallback may retain a default when extraction fails: Dev54 should require/validate a suitable brand icon for production.

**Do not promise:** zero white flash, a specific boot duration, or splash dismissal after the first meaningful web paint. The existing configuration does not prove a paint-aware handoff; confirm logo/color, cold start, slow network and error transition on each device. Matching background colors helps but is not proof of a seamless transition.

### Safe areas and keyboard

Injected variable names are exactly:

```css
--dev54-safe-top
--dev54-safe-bottom
--dev54-safe-left
--dev54-safe-right
--dev54-keyboard-height
```

The runtime exposes these values; it does not automatically repair every website's layout. Website owners must apply them where content extends beneath system UI. Use each inset once. Do not add `env(...)` and a native variable together. Do not apply page padding plus identical child padding. Keep keyboard height separate from bottom inset and avoid subtracting it twice when the WebView resizes. The optional CSS supplies top/bottom classes only and overwrites their padding: merge with existing spacing rather than blindly applying classes.

### Authentication

- Existing website login remains the identity authority. No automatic account system is created from a URL.
- External links can open in system browser surfaces. Explicit `browser.authenticate` supplies the OS authentication handoff; generic external-link interception is **not** a complete OAuth login implementation.
- iOS uses `ASWebAuthenticationSession`; Android uses Custom Tabs with configured callback handling. The returned value contains a callback URL. The website's trusted authentication implementation must validate state, perform PKCE/code exchange where required, and establish its own session.
- External-browser cookies are **not automatically copied** to the WebView. Provider configuration and callback support are necessary.
- Biometrics confirms local device presence. It does not create website identity, store passwords or authorize server access. Offer it after normal login with safe session revalidation and a login fallback; no secure-token-vault API is supplied by this bridge.

## 4. Partner API

All mobile calls are server-to-server using the same Dev54 developer key:

```http
Authorization: Bearer <Dev54 developer API key>
Content-Type: application/json
```

Do not put this key in websites, public snippets or APKs. Never log signed source/artifact URLs or customer signing credentials. Keep app-specific private credentials in Dev54's owner-scoped vault and redact request bodies.

### Connection check

`GET /mobile/builds/connection-check` returns HTTP 200 with `{ "ok": true, "caller": "developer" }` for an accepted developer key; invalid credentials return unauthorized. `GET /health` is an unauthenticated service check, not credential verification.

### Submit a preview

`POST /mobile/builds`:

```json
{
  "appName": "Customer App",
  "url": "https://customer.example",
  "bundleId": "com.customer.app",
  "platform": "android",
  "delivery": "preview",
  "iconUrl": "https://customer.example/app-icon.png",
  "backgroundColor": "#FFFFFF",
  "statusBarTheme": "auto",
  "watermark": true,
  "features": ["biometrics", "haptics", "camera", "sharing"],
  "urlScheme": "customerapp",
  "associatedDomains": ["customer.example"]
}
```

Example domains are placeholders. Allowed feature flags: `biometrics`, `haptics`, `camera`, `microphone`, `push`, `sharing`, `purchases`. Flags are deduplicated. `allowedHosts` controls additional WebView navigation, not trust for native bridge access; the bridge remains exact-origin/main-frame only. Redirects to a different origin therefore need deliberate URL/configuration alignment.

HTTP 202 includes `buildId`, `status: "queued"`, `platform`, `delivery`, `watermark`, `features`, `statusBarTheme`, `nativeBridgeVersion: "1.3.0"`, optional `purchaseEnvironment`, and `configurationWarnings`. Persist the **opaque returned handle**, not a runner ID. Do not blindly re-POST when submission times out: duplicate build prevention is not an advertised idempotency-key contract here.

### Delivery modes and credentials

- Android preview: `platform: "android"`, `delivery: "preview"` → APK.
- Signed Android: `platform: "android"`, `delivery: "signed"`; requires `signing.android` containing `keystoreBase64`, `keystorePassword`, `keyAlias`, `keyPassword`; optional `playServiceAccountJson` for Play delivery setup. Upload/internal-track availability still depends on runner and store configuration; verify it rather than inferring upload from artifact creation.
- iOS: `platform: "ios"`, `delivery: "testflight"`. Use the existing configured signing/TestFlight delivery path; the build schema has no per-request iOS signing object or tester email field. New customer-account onboarding must confirm how its app/account is linked to that path.
- No `platform: "both"`; submit and track the two platforms separately.
- `watermark` defaults to true. Dev54 verifies the customer's licence before sending false; Petal does not decide Dev54 pricing/licensing.
- The source change adds no new subscription-setup price. Native compilation retains existing credit charging; do not infer that an API build is free because Dev54 offers a free preview.

### Poll, cancel and diagnostics

`GET /mobile/builds/<buildId>` returns `status`, `error`, `signing`, `queuedAt`, `startedAt`, `finishedAt`, `downloadUrl`, `downloadExpiresAt`.

- States are `queued`, `running`, `succeeded`, `failed`. Provider states such as `building` normalize to `running`. A temporary failed read returns HTTP 503, `status: "unknown"`, and `Retry-After: 30`. Keep the job pending; do not label it failed or start a replacement.
- Poll with backoff and respect `Retry-After`. Show queue time separately from compilation.
- A successful Android build can still have `downloadUrl: null` if artifact-link preparation failed. Do not show “Download ready” until the URL exists; retry status without rebuilding.
- `error` is null or a safe object containing `code`, `message`, `stage`, `failedStep`, `retryable`, `responsibility`. Known diagnostics include `repository_unavailable`, `build_timeout`, `build_canceled`, `signing_failed`, `build_failed`, `builder_unavailable`.
- Log your customer/app ID, returned build handle, timestamps, HTTP status and safe error fields, not credentials or raw provider payloads. Show a human-readable message and next action.
- `DELETE /mobile/builds/<buildId>` requests cancellation. Do not assume already completed artifacts disappear. The current response may use `status: "failed", canceled: true` for accepted cancellation.
- Android download links are expiring; honor `downloadExpiresAt`. iOS successful delivery is not an IPA download or a tester invitation.

### Links, signing evidence and push

`associatedDomains` and `urlScheme` configure native links. Customer sites must publish the matching Android `assetlinks.json` and Apple association file. Use `signing.certificateSha256Fingerprint` only when present and inspect `certificateKind` (`installed-apk` vs `upload`). For Play-installed apps, obtain the **Play app-signing certificate**, not merely the upload key. Optional certificate-evidence absence must not be treated as a compile failure.

Android push needs `push.android.googleServicesJson` (the public app configuration JSON as a string, matching bundle ID). Private service-account JSON is rejected there. iOS additionally needs customer app entitlements/APNs/provider setup. Petal registers device tokens; the website server maps tokens to authenticated accounts and sends notifications. Permission is user-triggered, never automatic on launch.

## 5. Website runtime contract

Available in the configured HTTPS origin's main frame only. Detect after hydration; runtime presence does not imply every feature is enabled.

| API | Purpose |
|---|---|
| `platform`, `version` | Installed runtime identity; current source version 1.3.0 |
| `haptics.impact({style})`, `.notification({type})`, `.selection()` | Opt-in tactile feedback |
| `biometrics.isAvailable()`, `.authenticate({reason})` | Device capability/local presence |
| `share(data)` | Native share sheet; enabled by `sharing` |
| `clipboard.writeText(text)`, `.readText()` | Clipboard operations |
| `browser.open({url})` | External HTTPS browser |
| `browser.authenticate({url,callbackScheme})` | Explicit authentication handoff returning callback URL |
| `network.getStatus()`, `app.getState()` | Connectivity/lifecycle reads |
| `download({url,filename})` | HTTPS/app-owned blob export, up to 20 MB, normal cookie/CORS rules |
| `push.requestPermission()`, `.getToken()` | User permission and APNs/FCM token registration |
| `review.request()` | Store review request; OS may decline to show a dialog |
| `statusBar.setStyle({style,backgroundColor})` | Explicit status bar brightness/background |
| `purchases.*` | Existing RevenueCat SDK; see below |

Camera/microphone flags configure permissions. There is no `dev54.camera.takePhoto()` or `dev54.microphone.record()` contract: website media/file inputs use their existing web APIs and permission flow.

Events: `dev54:insets`, `dev54:appState`, `dev54:networkChange`, `dev54:pushToken`, `dev54:pushNotificationReceived`, `dev54:pushNotificationOpened`, `dev54:customerInfoUpdated`, `dev54:downloadError`, `dev54:browserError`. Native links are routed to the configured website; do not invent a `dev54:deepLink` event. Offline retry UI and native back/swipe behavior are shell features; they do not make business data available offline. Pull-to-refresh is not an added contract.

## 6. Purchases, testing and store setup

### Real native purchases (Step 1)

Add `purchases` to `features` and provide only the selected platform's **public RevenueCat SDK key** in `purchases.androidApiKey` (`goog_…`) or `.iosApiKey` (`appl_…`). Never put RevenueCat REST secrets in the build source. The runner installs RevenueCat Capacitor 15.0.0 only when enabled; existing installed apps need a rebuild.

```js
const p = window.dev54.purchases;
await p.logIn(serverMappedOpaqueCustomerId);
const offerings = await p.getOfferings();
const selected = offerings.current?.availablePackages?.[0];
if (selected) {
  // Display selected.product.priceString; identifier is a package ID, not product ID.
  const result = await p.purchasePackage(selected.identifier);
  // Server verification, not this response alone, authorizes protected access.
}
const restored = await p.restorePurchases();
```

Also supports `getCustomerInfo()`, `logOut()`, optional offering ID in `purchasePackage`, and `environment`. `getCustomerInfo`, `restorePurchases` and `logOut` return customer info directly; `logIn` returns `{customerInfo,created}`. Purchase/account operations reject concurrent mutations within the document. Cancellation/busy/failure is not payment success. Website identity must be mapped securely; client customer IDs are not authorization.

### Purchase testing (Step 2)

Only watermarked Android debug previews accept:

```json
"purchases": { "mode": "test_store", "testApiKey": "test_<public-test-store-sdk-key>" }
```

Requires `platform: "android"`, `delivery: "preview"`, `watermark: true`, feature `purchases`. Signed builds, TestFlight, iOS and watermark-off requests reject test mode before scheduling. Test Store requires a RevenueCat account/catalog/offering and network access; no Apple/Google merchant setup, but it is not an offline mock. `logIn('id')` becomes `dev54-test:id`. Partners must reject sandbox/test entitlements server-side for production. Response warning: `test_store_purchases`. Successful/failing/canceled test sheets still require device acceptance.

### Reviewed subscriptions-as-code (Step 3)

1. `POST /mobile/subscriptions` with `{manifest, credentials}` → HTTP 201, `jobId`, `status: "planned"`, `expiresAt`, `actions`, `warnings`.
2. Dev54 shows exact reviewed settings/prices for explicit customer approval.
3. `POST /mobile/subscriptions/<jobId>` with `{confirm:true, credentials}` applies the stored manifest.
4. `GET /mobile/subscriptions/<jobId>` reads safe progress/results. Only the originating key can access the job.

One platform/app per job; up to five products and five regions per product. Periods: `P1W`, `P1M`, `P2M`, `P3M`, `P6M`, `P1Y`. Prices are positive exact decimal strings. Apple regions use three letters (`USA`); Google uses two (`US`). The provider's currency must match. No nearest-price substitution.

Apple manifest: `{platform:'ios',appId,groupName,locale,products:[{productId,name,description,period,prices:[{region,currency,amount}]}]}`. Google: replace app/group with `{platform:'android',packageName,basePlanId,activateBasePlans:false,...}`. Google activation is opt-in and must be reviewed.

Credentials are customer-specific, loaded from Dev54's vault per request: Apple `{provider:'apple',issuerId,keyId,privateKey}`; Google `{provider:'google',client_email,private_key}`. Petal signs/exchanges short-lived tokens in memory; jobs do not store keys. Never send them in the build's purchase configuration. Apply must match the preview account identity.

Existing products are preserved; incompatible settings raise `existing_product_conflict`. Completed jobs do not replay writes. Partial jobs reconcile store state before filling missing resources; created drafts are not automatically rolled back. Approvals expire after 24 hours; work is bounded/fenced per app. Read status after a lost response before retrying.

**Apple nuance:** a new draft is needed before its exact price points can be resolved. If the exact tier is unavailable, a group/product draft may exist and the job returns partial with `apple_price_point_unavailable`; no substitute price is added. “Completed” means settings read back, not approval or successful store payment.

Safe setup errors expose codes/retryability/provider status, never raw private provider data. Examples: `store_authentication_failed`, `store_permission_denied`, `store_account_mismatch`, `existing_product_conflict`, `territory_currency_mismatch`, `apple_price_point_unavailable`, `setup_busy`, `setup_expired`. Respect retry guidance and show per-product partial results.

Not included: automatic RevenueCat projects/store connections/catalog/entitlements/offerings; customer developer account creation; agreements/merchant setup; introductory offers; subscription screenshots/review submission; tester invitations. Connect provisioned product IDs to RevenueCat manually for now.

## 7. Before Dev54 advertises parity

- Verify production connection-check and release activation; API publishing, runner recipe deployment and generated-agent deployment are separate operations. No deployment is performed by this package.
- Compile fresh APK and TestFlight artifacts with current runtime/SDK configuration. Existing binaries do not gain new native SDKs from a website update.
- Cold-launch on Android/iPhone: correct name/icon/background, no misleading default brand, no indefinite splash, slow-network/offline retry behavior.
- Check notch/home-indicator/navigation, rotation and keyboard without duplicate spacing or obscured submit buttons.
- Complete website login, OAuth callback/session, sign-out/account switch; cancellation never signs in. Check biometric opt-in and fallback; device presence never bypasses server access checks.
- Exercise camera/microphone, sharing/downloads, external links and hardware/swipe back. Verify origin restrictions across redirects/iframes.
- Configure Android/iOS push, grant/deny permissions, map tokens to signed-in accounts, and test foreground/tap routing.
- Verify signed links and correct installed certificate association.
- Test purchases, cancel/failure, restore and account switch using actual configured sandbox products; ensure test entitlements never unlock production.
- On explicitly approved customer store accounts, preview/apply/read back catalog changes and repeat a partial job safely. Complete RevenueCat mapping and store review requirements.
- Verify APK download and intended Play internal track/TestFlight availability; tester delivery is a separate step.

Earlier source checks recorded 119 Step-1 regressions, 120 Step-2 regressions, and 140 mobile/store plus 31 kit checks for Step 3. These overlapping suite counts are not additive independent feature certifications. New store/provider behavior was tested with mocked transport; these checks do not establish live new-feature purchases or store provisioning. Custard AI's existing TestFlight app is user-confirmed working, which does not certify these new integrations.

## 8. Research: what to borrow from Despia

Despia's current documentation explicitly says **no master prompt is needed**: use a feature reference, optionally through its documentation MCP, when adding that capability. Its model also preserves the existing web code inside a native shell. Borrow the onboarding/docs pattern, not its SDK or marketing guarantees:

- [Despia: no master prompt needed](https://blog.despia.com/despia-lovable-setup-no-master-prompt-needed) — fetched 2 December 2026.
- [Despia: web app to mobile app](https://blog.despia.com/convert-lovable-to-a-mobile-app-for-ios-and-android).
- [Capacitor splash screen documentation](https://capacitorjs.com/docs/apis/splash-screen).
- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) — minimum functionality, login and payment rules depend on the app/storefront; native features do not guarantee approval.
- [RevenueCat Test Store](https://www.revenuecat.com/docs/test-and-launch/sandbox/test-store).

Recommended follow-ups, **not shipped by this package**: a public versioned Dev54 capability reference/TypeScript declaration and native documentation MCP; explicit first-content-ready splash coordination; agreed per-customer iOS onboarding; RevenueCat catalog automation; joint device/store certification. Keep the bridge/runtime and credential ownership unchanged.
