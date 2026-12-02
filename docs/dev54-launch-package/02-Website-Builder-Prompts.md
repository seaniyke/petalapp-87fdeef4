# Dev54 website-readiness prompts
Version 1.2 · 2 December 2026

These are optional website editing instructions, not a requirement for compiling an APK. Dev54 should offer “Prepare my website” alongside the URL-to-app flow, not make users paste a prompt before their first preview. Customers must control the website source to apply these changes.

## A. Mobile readiness — copy into the website's existing AI builder

> Adapt this existing website for use inside the Dev54 native shell, preserving its brand, routes, working features and normal browser experience. Inspect the source before changing it. Do not rebuild the app from scratch or install Despia, another shell, or duplicate native SDKs.
>
> Detect the injected bridge using `typeof window !== 'undefined' && !!window.dev54`, after hydration where the framework uses server rendering. It is present only in the configured website origin's main frame. Do not overwrite `window.dev54`, create a fake bridge, or assume that a present method means its feature was enabled.
>
> Inspect existing safe-area and viewport sizing first. The actual injected variables are `--dev54-safe-top`, `--dev54-safe-bottom`, `--dev54-safe-left`, `--dev54-safe-right`, and `--dev54-keyboard-height`. Apply an inset once, only where the web layout extends under system UI; do not add native insets to browser insets or apply them to both the page and its child navigation. Prefer the native variable in the installed app with `env(safe-area-inset-bottom, 0px)` as the browser fallback. Keep keyboard height separate; do not subtract it again if the WebView already resizes. Verify with the keyboard open and closed.
>
> Make navigation and forms work on a small phone: touch targets at least 44 × 44 CSS pixels, readable inputs, visible focus, no horizontal scrolling, no hover-only actions. Keep the application's existing navigation unless a mobile alternative is genuinely needed. Preserve selectable text, scrolling, zoom accessibility and standard browser behavior.
>
> Use native haptics selectively after a meaningful action through `window.dev54.haptics.impact({style:'light'})`; catch errors so optional feedback does not block the action. Do not prompt for notifications, biometrics or purchases on first launch. Keep login working through the existing account system. Never store passwords or refresh tokens in localStorage to add biometric login.
>
> Use the supplied Dev54 v1.2 guide for exact API names. Test the ordinary browser and installed app separately; report any configuration or device test you could not complete.

## B. Optional biometric session unlock

> Add an opt-in “Unlock with biometrics” flow using `window.dev54.biometrics.isAvailable()` and `authenticate({reason:'Unlock your account'})`. Offer it only after a normal website sign-in. Treat it as device-presence confirmation, not proof of website identity. Preserve server-side session validation and the normal sign-in fallback. Do not save a password, invent a secure credential-storage API, or grant protected server access based on the JavaScript success alone. If this website cannot safely retain and revalidate a session, explain that limitation instead of pretending Face ID can sign it in.

## C. Optional native OAuth

> Preserve the website's existing authentication provider. Inspect whether it supports a secure authorization-code/PKCE callback handoff. When supported, call `window.dev54.browser.authenticate({url: authorizationUrl, callbackScheme: configuredScheme})` from a user click; the scheme must match the app's `urlScheme`. Validate callback state and complete the provider's code exchange through the existing trusted authentication implementation. Never assume the external browser's cookies become WebView cookies. Do not expose tokens in logs or add arbitrary navigation interception. If the provider does not support this flow, report the required provider configuration instead of claiming login works.

## D. Optional native subscriptions

> Integrate `window.dev54.purchases` with the existing website account and paywall. Load offerings using `getOfferings()`, display each returned package's `product.priceString`, and purchase the actual selected package identifier using `purchasePackage(identifier, offeringIdentifier?)`. Do not confuse a store product ID with a RevenueCat package ID or hardcode `pro_monthly` as the package name. Provide Restore purchases via `restorePurchases()`. After sign-in use the server-mapped stable opaque customer ID with `logIn(id)`; before sign-out completes call `logOut()` and clear prior account UI. Handle cancellation, failure and busy states without unlocking access. Listen to `dev54:customerInfoUpdated`. Verify protected entitlements on the website server using trusted RevenueCat data; reject sandbox entitlements for production. Keep normal web checkout where permitted; choose payment behavior based on the app's goods, storefront and current store rules, not a blanket replacement of every Stripe link.

## E. Open as an app, not a landing page

> When this website runs inside our mobile app (`window.dev54` exists, or `<html>` has the `dev54-native` class), never show the public marketing landing page. On the landing route, signed-in visitors go straight to the app home (for example `/dashboard`) and signed-out visitors go to the mobile sign-in or sign-up screen (for example `/login`), using a replace navigation so Back does not return to the landing page. Wait until the sign-in check has finished before redirecting. Inside the app, hide marketing headers, footers, pricing sections and "download our app" banners with `.dev54-native` CSS. Leave the normal website unchanged in browsers.

Dev54 setup tip: if the customer's app home already has its own address (for example `https://example.com/app`), send that full address as `url` in the build request; the app then opens there directly with no website change.
