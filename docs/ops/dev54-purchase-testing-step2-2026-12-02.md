# Dev54 purchase testing — Step 2

## What is included

Explicit RevenueCat **Test Store** support in watermarked Android debug preview APKs. The same RevenueCat Capacitor 15.0.0 SDK and `window.dev54.purchases` API handle offerings, purchases, restoration and customer identity. No parallel mock ledger, local fake entitlement generator, additional runner account or website billing package is introduced.

RevenueCat supplies the test purchase modal with success, failure and cancellation choices. Tests require a RevenueCat account, Test Store public SDK key, products and an offering, but no Apple/Google merchant setup. This is network-backed testing, not an offline/in-memory simulator or web-browser preview. Native Test Store rendering still requires a fresh Android APK and device.

Official references: [Test Store](https://www.revenuecat.com/docs/test-and-launch/sandbox/test-store), [SDK configuration](https://www.revenuecat.com/docs/getting-started/configuring-sdk), [launch checklist](https://www.revenuecat.com/docs/test-and-launch/launch-checklist). Capacitor minimum for Test Store is 11.2.6; the runner already pins 15.0.0. Test Store keys intentionally crash release builds in RevenueCat; no dangerous override is enabled here.

## Build request

Use the existing partner key and `POST https://api.custardai.dev/api/public/v1/mobile/builds`:

```json
{
  "appName": "Your App",
  "url": "https://your-app.example",
  "bundleId": "dev.dev54.yourapp.testing",
  "platform": "android",
  "delivery": "preview",
  "watermark": true,
  "features": ["purchases"],
  "purchases": {
    "mode": "test_store",
    "testApiKey": "test_<public-test-store-key>"
  }
}
```

Replace example app details and the public key. No secret RevenueCat REST key, store credential or production SDK key belongs in this test configuration. Test and store keys cannot be mixed. The response includes `purchaseEnvironment: "test_store"`, `nativeBridgeVersion: "1.3.0"` and a `test_store_purchases` configuration warning. Normal build credit charging remains unchanged; simulated purchases themselves charge no money.

Existing requests with `androidApiKey`/`iosApiKey` remain compatible; `mode: "store"` is optional for those requests. Test configuration is rejected with HTTP 400 before scheduling or charging when delivery is signed/TestFlight, platform is iOS, the watermark is false, keys are mixed, or the mode is missing. Source generation and native installation check preview eligibility again. Only the debug preview workflow enables the installer test flag; signed and TestFlight workflows explicitly disable it.

## Dev54 setup and client use

1. Prefer a separate RevenueCat testing project and a separate preview bundle ID. Create its Test Store under Apps and providers.
2. Create test products and attach them to an offering, using the same package/entitlement identifiers your paywall expects.
3. Copy the **public Test Store SDK key**, submit the Android preview request above and install the returned APK.
4. Use the existing bridge methods; the SDK displays its test sheet rather than an Apple/Google payment sheet.

```js
const purchases = window.dev54.purchases;
if (purchases.environment !== 'test_store') throw new Error('Not a purchase-test build');
await purchases.logIn('customer-42');
const offerings = await purchases.getOfferings();
const selected = offerings.current?.availablePackages?.[0];
if (selected) {
  try {
    const { customerInfo } = await purchases.purchasePackage(selected.identifier);
    // Render preview access only; never send this as proof of a paid entitlement.
  } catch (error) {
    // purchase_canceled: user canceled; purchase_failed: simulated or store failure.
  }
}
const restored = await purchases.restorePurchases();
```

The bridge prefixes explicit Test Store logins with `dev54-test:` (e.g. `customer-42` becomes `dev54-test:customer-42`); production login IDs are unchanged. Configure RevenueCat Sandbox Testing Access for the resulting prefixed IDs if restricting test access. Anonymous customers use the SDK's anonymous identity. Initialization remains lazy and native-singleton-aware across page navigation. Busy locks, cancellation/error normalization and customer-update events are shared with real purchases.

## Production boundary

Test Store returns real SDK `CustomerInfo` with sandbox entitlements; Petal preserves that evidence rather than replacing it with synthetic success. `purchases.environment` is a convenience label, not a security claim. Dev54/customer servers must verify RevenueCat entitlements server-side and reject sandbox/test customers for production access; never trust a browser response or a client-provided environment. Filter sandbox webhooks too. Petal does not grant website access or change the partner's entitlement service.

Use `goog_…` for Play signed/internal-testing builds and `appl_…` for TestFlight, with actual products and store sandbox testers. Both are release builds; neither can use `test_…`. No iOS debug delivery or web purchase simulator is added in this step. Store provisioning automation remains Step 3.

## Acceptance and verification limits

Automated checks cover actual API handlers and signed-source delivery with mocked runner transport, real Android installer execution, release/iOS refusal, SDK initialization/offerings/purchase/restore/account calls through mocked native transport, sandbox evidence preservation and failure/cancellation. These checks do not prove RevenueCat's native sheet or a real purchase transaction.

120 targeted regressions passed across six mobile suites. Dev54's existing key returned HTTP 200 from the local connection check, and authenticated signed-Android, TestFlight and unwatermarked test-mode requests each returned HTTP 400 before runner scheduling. The preview compilation reported `build OK`; agent-core was rebuilt with version `2026-12-02-dev54-purchase-test-store`. No build or charge was started during these live input-validation checks.

On a deployed fresh preview APK, verify success updates preview access, cancel/failure do not unlock it, restore reads the SDK result, identity switching stays isolated, and no production server grants access. A real Test Store key/products and Android device are needed for this acceptance run. API publication and runner deployment are not implied by this code change.