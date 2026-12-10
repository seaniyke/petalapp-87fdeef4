# Monex Android startup correction

The source payload in `source.json` reproduces the previously approved wrapper,
with `startup-navigation.js` prepended to its injected script. The live website
is not changed by this repository.

The initial native website redirect changes browser history before the router's
subscription attaches. The correction notifies the router once, deferred until
after mounting, only on an initial root launch at the exact Monex origin. It
does not choose a destination, alter credentials, or blanket-grant resources.
The preferred eventual website correction is to move its initial redirect out
of the child layout effect; this wrapper compatibility fix does not claim that
the website's source defect has been removed.

## Verification, 29 November 2026

- `node --test mobile/monex/startup-navigation.test.mjs`: 3/3 passed.
- Three new isolated Android-UA browser contexts opened the root URL, rendered
  the welcome screen, and reached the email/password sign-in form.
- Codemagic build `6b0c5718ae6be334d3d1c8b0` completed successfully.
- APK SHA-256: `7f2b7dc51dad8c28037230b6793f09b92edcf3d2fed4141bdc783f98e0649f37`.
- Inspected APK contains the correction, app ID, correct launch URL, inverted
  icon background, and existing audio-capture / trusted-host control strings.
- Public artifact download verified byte-for-byte against the inspected APK;
  expires 29 December 2026 at 16:57 UTC.
- No actual Android device install, biometric flow, authenticated wallet flow,
  or live Tari call has been exercised; those remain real-phone tests.

The source retains the existing Android microphone permission declarations
and selective audio-only WebView handler. This deliverable is Android only;
it is not an iOS build or a push-notification implementation.
## Connection failures, 4 December 2026

A phone showed Android's raw "Webpage not available / ERR_NAME_NOT_RESOLVED"
for https://getmonex.app/ while the domain resolved and served 200 globally,
so the phone's network/DNS failed the lookup. The wrapper had no error
handler. `native/patch.js` now: on a main-frame host-lookup failure retries
once on https://naira-and-token-wallet.lovable.app/ (same path); otherwise
shows a branded Monex reconnect screen with "Try again", and reloads
automatically when Android reports a network is available. Needs a new APK.

## Google Play release, 10 December 2026

`com.monex.app` was taken on Google Play, so the app ID is now `com.getmonex.app`.
Signed with a new upload key (alias `monex-upload`, SHA-256 6C:D8:ED:36:...:9F:0B); an
encrypted-at-rest backup is in the private `test-evidence` bucket under
`signing-backups/android/com.getmonex.app/`. Codemagic build `6b1a4d833b4bfe8c49369777`.
