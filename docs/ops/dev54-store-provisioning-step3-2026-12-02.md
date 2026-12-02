# Dev54 automated subscription setup — Step 3

## Delivered scope

Petal now provides authenticated **preview → explicit apply → status** store subscription setup through the existing partner API. Dev54 continues to own its customer accounts, credential vault, plan editor and confirmation screen. Petal performs Apple/Google setup; purchases still run through the existing RevenueCat SDK/bridge. No second vault, runner or payment ledger is introduced.

- **Apple:** discover/create the subscription group; create auto-renewing subscriptions with matching product IDs/durations; create group/product localizations; resolve an exact Apple price point for each requested territory; create missing territory prices; read metadata/prices back before reporting setup success.
- **Google:** obtain the regions version and regional currencies from Google's pricing API; create subscriptions, localized listings and auto-renewing base plans with exact requested regional prices; optionally activate base plans only when that action was included in the approved plan; read back configuration.
- **Both:** preserve existing products. Incompatible IDs, names, durations, localizations or requested existing prices stop setup rather than overwriting a live catalog. No deletion, price migration, intro offers or existing subscriber price increases occur.

Apple/Google apps must already exist in their customer developer accounts. This API does not create developer accounts, accept store agreements, replace merchant setup, upload screenshots or submit subscriptions for review. It also does not yet create RevenueCat projects/store connections/products/entitlements/offerings: customers still connect the provisioned IDs to their RevenueCat catalog. The next automation layer can add that mapping without replacing the purchase engine.

## Authentication and credentials

All requests use the same Dev54 developer key:

```http
Authorization: Bearer <Dev54 developer API key>
Content-Type: application/json
```

**Call from Dev54's server, never the customer website/browser.** Load credentials from Dev54's owner-scoped vault just for the request. Petal receives them over HTTPS, exchanges/signs short-lived provider tokens in memory and never saves keys/tokens in jobs, source links, APKs, response bodies or logs. Don't send these credentials to `/mobile/builds`; its `purchases` configuration still accepts only public SDK keys.

- Apple credentials: `{ provider: "apple", issuerId, keyId, privateKey }`; use the customer's App Store Connect issuer, key ID and `.p8` PKCS#8 key with app/subscription-management access.
- Google credentials: `{ provider: "google", client_email, private_key }`; extract only these fields from the customer's service-account JSON. Its account needs permission for this app in Play Console and Android Publisher access. Token exchange always uses Google's fixed official token endpoint; caller-supplied token URLs are not accepted.

These are customer-specific accounts, not Petal runner credentials or workspace-wide connectors. Dev54 retains its secure onboarding flow; no global Petal store key is required. The apply request must use the same issuer/service-account identity as the preview; rotated private keys under the same account are accepted.

## 1. Preview the desired setup

`POST https://api.custardai.dev/api/public/v1/mobile/subscriptions`

Apple example (replace example app/account values; credentials are supplied by the server's vault reader):

```js
const requestBody = {
  manifest: {
    platform: 'ios',
    appId: appleAppId,
    groupName: 'Pro',
    locale: 'en-US',
    products: [
      { productId: 'pro_weekly', name: 'Pro Weekly', description: 'Premium access', period: 'P1W', prices: [{ region: 'USA', currency: 'USD', amount: '4.99' }] },
      { productId: 'pro_monthly', name: 'Pro Monthly', description: 'Premium access', period: 'P1M', prices: [{ region: 'USA', currency: 'USD', amount: '9.99' }] },
      { productId: 'pro_annual', name: 'Pro Annual', description: 'Premium access', period: 'P1Y', prices: [{ region: 'USA', currency: 'USD', amount: '59.99' }] }
    ]
  },
  credentials: await vault.readAppleCredentials(customerAppId)
};
```

Google manifest uses the same product IDs, names, descriptions and periods:

```js
const googleManifest = {
  platform: 'android',
  packageName: 'dev.dev54.customerapp',
  locale: 'en-US',
  basePlanId: 'standard',
  activateBasePlans: false,
  products: [{
    productId: 'pro_monthly', name: 'Pro Monthly', description: 'Premium access', period: 'P1M',
    prices: [{ region: 'US', currency: 'USD', amount: '9.99' }]
  }]
};
```

Use three-letter **Apple territory IDs** (`USA`, `NGA`) and two-letter **Google region codes** (`US`, `NG`). Supply exact positive decimal **strings**, not floating-point numbers. Prices are not inferred, converted or rounded: the provider's territory currency must match the supplied currency. Google's conversion endpoint is used to discover supported currencies/regions version, not to replace requested prices. Apple must expose an exact matching price point; Petal never selects the nearest tier.

Supported periods: `P1W`, `P1M`, `P2M`, `P3M`, `P6M`, `P1Y`. Each job handles one platform, one locale, up to five uniquely identified products and up to five unique regions per product. Use separate preview/apply jobs for the two stores or larger catalogs. Google products can include `_` or `.`; base-plan IDs use lowercase letters/digits/hyphens. The provider remains authoritative for any more restrictive account-specific validation.

HTTP 201 returns:

```json
{
  "jobId": "<approved-job-uuid>",
  "status": "planned",
  "expiresAt": "<24-hour-approval-expiry>",
  "actions": [
    { "productId": "pro_monthly", "action": "create", "prices": [{ "region": "USA", "currency": "USD", "amount": "9.99" }] }
  ],
  "warnings": ["..."]
}
```

Actions are `create`, `complete_metadata`, `activate` or `unchanged`. Show this plan and exact prices for the customer's approval. Preview does not create/change store products (Google's price conversion is a read-like POST). It saves the approved candidate settings internally without credentials.

**Apple limitation:** new products don't have a subscription ID yet, and Apple's price-point endpoint requires one. The preview discloses that exact tier resolution happens after draft creation. If that exact tier is unavailable, setup returns `partial` with `apple_price_point_unavailable`; the draft product/group can exist, but no substitute price is added. Existing-product price conflicts are checked before any store mutation.

## 2. Apply the reviewed job

`POST https://api.custardai.dev/api/public/v1/mobile/subscriptions/<jobId>`

```js
const applyBody = {
  confirm: true,
  credentials: await vault.readStoreCredentials(customerAppId)
};
```

The manifest cannot be changed in this request: Petal executes the saved reviewed settings. Changed plans require another preview. Uncompleted approvals expire after 24 hours.

HTTP 200 returns `status: "completed"` or `"partial"`, with per-product results. `completed` means configuration read-back succeeded, **not** Apple review approval or proof that real store purchases work. Google base plans stay `DRAFT` unless `activateBasePlans: true` was approved. To activate an already-created equivalent plan, preview a new manifest containing that flag.

## 3. Read progress and retry

`GET https://api.custardai.dev/api/public/v1/mobile/subscriptions/<jobId>`

Returns `jobId`, `status`, `expiresAt`, `actions` and the latest attempt's safe `results`, without credentials/account identities. Only the originating developer key can read/apply a job. Unknown/other-partner jobs return 404.

- Completed jobs return saved results and never replay store writes.
- Partial jobs can be applied again before expiry. Petal re-reads the store and fills only missing approved resources. A lost response after a successful create is reconciled by reading actual provider state, not blindly repeating the write.
- Execution uses one durable per-store-app lease, including across different jobs, and an execution token fences stale attempts from replacing newer progress. A 45-second provider-work budget can return partial results; active execution leases last five minutes. An interrupted worker is retryable after its lease expires. No in-memory-only locks or background work continue after the request.
- If a response is lost, read status first. If busy, wait; if partial, resubmit the same approved job. Never interpret a network timeout as proof the store rolled back.
- Existing unrelated resources are not deleted. Failed/partial setup does not roll back store resources already created; automatic rollback could remove valid products.

## Safe error contract

Errors expose only `{ code, retryable, providerStatus }`, never raw provider bodies/private credentials. Per-product errors appear in partial results; top-level failures use `error` and `details`.

| Code | Meaning / next action |
|---|---|
| `invalid_request` | Fix the supplied manifest/credential field shape; response includes safe field paths. |
| `store_authentication_failed` | Reconnect the customer's store credentials. |
| `store_permission_denied` | Give this customer credential access to the selected app/subscription management. |
| `store_account_mismatch` | Apply with the account used during preview. |
| `existing_product_conflict` | Review the existing catalog; Petal will not overwrite existing product/pricing settings. |
| `territory_currency_mismatch` | Use the store's currency for the supplied region. |
| `apple_price_point_unavailable` | Choose a supported exact Apple tier and preview a new job; no price is substituted. |
| `store_request_rejected` | Provider rejected the draft/settings; review store setup and submitted fields. |
| `store_conflict` | Read status/catalog before retrying; do not repeat writes blindly. |
| `store_rate_limited`, `store_unavailable`, `store_changes_processing` | Wait and retry/read status. |
| `setup_busy` | Another setup attempt for this store app holds the lease; wait. |
| `setup_time_budget` | Provider reads/work exceeded this request's budget; read progress and retry or split the manifest. |
| `setup_progress_unconfirmed` | Final progress couldn't be saved or an execution was superseded; read status before retrying. |
| `setup_expired` | Preview a new approved job. |

Retryable top-level errors include `Retry-After: 30`. Responses use `Cache-Control: no-store`. Plan/apply do not start a native build or change native-build charging. No new price for this setup service is introduced by this change.

## Official contracts checked

- [Apple subscription creation](https://developer.apple.com/documentation/appstoreconnectapi/post-v1-subscriptions), [subscription groups](https://developer.apple.com/documentation/appstoreconnectapi/post-v1-subscriptiongroups), [subscription prices](https://developer.apple.com/documentation/appstoreconnectapi/post-v1-subscriptionprices).
- Apple's official downloaded App Store Connect OpenAPI specification was checked for creation, localization, territory currency, price-point and read-back shapes.
- [Google subscription creation](https://developers.google.com/android-publisher/api-ref/rest/v3/monetization.subscriptions/create), [subscription/base-plan resource](https://developers.google.com/android-publisher/api-ref/rest/v3/monetization.subscriptions), and the live Android Publisher discovery schema were checked for `regionsVersion.version`, regional money, listings and activation.

## Verification and remaining acceptance

Stateful provider-transport tests exercise actual signing/HTTP/provisioning logic, exact prices, draft creation/read-back, repeat application, lost-write recovery, unsupported Apple tiers, incompatible live products, explicit Google activation, safe provider errors and cross-origin pagination refusal. Handler/job tests exercise authentication, partner/account isolation, confirmation, expiry, durable partial results and execution fencing.

Actual Apple/Google account provisioning and store purchase acceptance still require customer store credentials/app records and explicit customer approval. API publication and builder deployment are separate from the code change. No live customer subscription or price has been created in this implementation turn.

Verification recorded: 140 targeted mobile/store tests and 31 isolated delivery-kit tests passed. Dev54's existing key received 400 for an invalid local plan, 404 for an unknown local setup job and unauthenticated calls received 401. The real job table has RLS enabled; anonymous/browser users cannot read or claim jobs, while the service can. The preview reported `build OK`. These checks do not constitute live store provisioning; provider behavior and successful setup are exercised with stateful mocked transport.