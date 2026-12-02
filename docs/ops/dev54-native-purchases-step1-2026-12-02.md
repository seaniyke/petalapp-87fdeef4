# Dev54 native purchases — Step 1

## Contract

Existing `POST https://api.custardai.dev/api/public/v1/mobile/builds` and existing bearer developer key. Add `purchases` to `features` and provide RevenueCat's **public per-store SDK key**:

```json
{
  "appName": "Your App",
  "url": "https://your-website.example",
  "bundleId": "com.yourcompany.app",
  "platform": "android",
  "features": ["purchases", "haptics"],
  "purchases": { "androidApiKey": "goog_<your-public-sdk-key>" }
}
```

For iOS use `platform: "ios"`, `delivery: "testflight"` and `purchases.iosApiKey` beginning `appl_`. Both public keys may be provided, but the runtime installs only the selected store key. Never send RevenueCat secret REST keys, Apple private keys or Google service accounts in purchase configuration. Invalid or missing purchase configuration returns HTTP 400 before scheduling/charging a build. Test Store/mock keys are intentionally not accepted in this phase.

RevenueCat Capacitor **15.0.0** is installed only when purchases is enabled, before Capacitor sync, in all three existing delivery workflows. No second native payment engine, no website-side dependency and no separate runner account. Existing builds without purchases retain their behavior. New accepted builds advertise `nativeBridgeVersion: "1.2.0"`.

## Website bridge

Available only in the exact configured HTTPS origin's main frame:

```js
// Call after website sign-in; use a stable opaque customer ID, not an email/token.
await window.dev54.purchases.logIn(signedInCustomerId);
const offerings = await window.dev54.purchases.getOfferings();
const packages = offerings.current?.availablePackages ?? [];
// Display package.product.priceString; do not invent/calculate localized store prices.
const chosen = packages[0];
if (chosen) {
  const { customerInfo } = await window.dev54.purchases.purchasePackage(chosen.identifier);
  // customerInfo.entitlements.active contains RevenueCat's SDK entitlement snapshot.
}
const info = await window.dev54.purchases.getCustomerInfo();
const restored = await window.dev54.purchases.restorePurchases();
// Call before website sign-out completes so a subsequent account does not reuse the previous identity.
await window.dev54.purchases.logOut();
window.addEventListener('dev54:customerInfoUpdated', event => {
  const info = event.detail;
});
```

`purchasePackage(identifier, offeringIdentifier?)` defaults to the current offering. It re-fetches offerings and sends the actual package plus presented-offering context to the native SDK. `getOfferings` returns the RevenueCat offerings object (`current`, `all`); `purchasePackage` returns the SDK purchase result including `customerInfo`; `getCustomerInfo`, `restorePurchases`, `logOut` return unwrapped customer info; `logIn` returns `{customerInfo, created}`.

Initialization is lazy, shared by concurrent calls, and checks the native singleton before configuring so full-page website navigation does not reset customer identity. No purchase sheet or permission prompt opens on launch. Mutating operations are serialized within the document. Retained customer listeners are removed on page exit.

Bridge errors include `feature_disabled`, `purchases_not_configured`, `sdk_unavailable`, `package_unavailable`, `purchase_busy`, `purchase_canceled`, `purchase_failed`. Store errors include safe `providerCode` and `userCancelled`; raw provider error payloads are not returned. A failure never grants a synthetic entitlement. Handle cancellation without treating it as payment success. A pending store purchase is not an entitlement; only unlock from the actual active entitlement.

## Responsibilities and activation

Dev54/customer must create the RevenueCat app, connect their Apple/Google stores, define products, entitlements and offerings, and provide the public SDK key. This step **does not** create store products, RevenueCat projects, paywalls or tester invitations. No mock purchase mode is added. Store review/payment requirements vary by app, storefront and program; do not claim that every wrapped website must replace all web payments.

The website's server must verify entitlements through trusted RevenueCat server data/webhooks for protected paid access. The browser snapshot and a submitted customer ID are not authorization. Map website identity to RevenueCat customer identity on the server; never let a user claim another customer's entitlements. Store keys are public configuration, not account authorization. Petal does not copy or hold the customer's RevenueCat secret key for this bridge.

Android sideloaded preview APKs are not proof of Google Play Billing readiness. Test through a Play-enabled signed build, uploaded products and licensed test accounts; test iOS via StoreKit sandbox/TestFlight with configured products. Store purchase/restore/account-switch validation requires those accounts/devices.

Publish Petal's API and deploy the committed runner workflow before requesting a new build. Existing installed binaries do not acquire the new native SDK automatically; rebuild them. This source change does not activate the paused generated-mobile pipeline.

## Verification scope

Automated checks exercise real handlers and signed-source generation plus bridge behavior with mocked native transport: configuration isolation, lazy initialization, packages/context, cancellation, restore, identity switching, concurrency and listener cleanup. No live Apple/Google charge, purchase, restore or native-device test has been performed for this new feature. Actual store acceptance remains pending customer configuration and deployed binaries.

119 targeted mobile tests passed across seven suites, including actual Android/iOS installer execution and per-store SDK key isolation. Preview compilation is clean; the versioned agent bundle was rebuilt as `2026-12-02-dev54-native-purchases`. Neither API publication nor runner deployment is claimed by this implementation.