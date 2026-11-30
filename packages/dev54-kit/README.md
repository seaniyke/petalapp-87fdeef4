# Dev54 mobile delivery kit

**Prepared 30 November 2026. Domain: https://dev54.dev.**

This is a source handoff for your separate Dev54 project. It contains configurable Android native-shell code, three Codemagic recipes, secure credential helpers, a scoped storage schema, runner helpers, tests and explicit installation instructions. It does not connect to, change, or deploy Dev54 by itself.

## Important correction to the previous handoff description

The prior reply described the package as assembled and production-tested before it existed. That was inaccurate. Monex provided Android build/artifact and browser evidence only; iOS parity, physical-device biometrics and live voice calls were not verified. This package now exists, but it is not proof of a finished production product.

## Included

| Part | Evidence / limitation |
|---|---|
| Configurable owned Android shell | Prepared from the Monex Android implementation; exact-origin script injection, optional lock, haptics, sharing, hardware back and external browser handling. New configurable variant has local tests, not a newly compiled APK. |
| Android microphone | Explicit OS permission prompt; audio only; exact approved origin and trusted top page; cancellation clears pending requests. Never grants the full requested resource list. |
| Free Android preview | Debug APK workflow and native Dev54 watermark, separate from the website DOM. A debug APK is signed with a debug key, not “signed unsigned.” Server entitlement and abuse enforcement still need integration. |
| Signed Android internal testing | AAB recipe, increasing version code, upload key inputs, Play internal draft publishing. Needs customer Play access and a new real runner test. |
| iOS TestFlight | Capacitor shell/signing/upload recipe; customer Apple key required. No unrestricted IPA installation. iOS advanced microphone and automatic lock injection fail closed. Apple privacy/signing and actual tester availability need live checks. |
| Credential vault | Web Crypto AES-GCM, per-app HKDF key derivation and authenticated app/type binding; random nonces. Master key lives only in Dev54 server secrets. |
| Runner client | Start and read jobs with selected encrypted group references; no secret values in requests from the browser. Does not implement store processing/tester polling. |
| Storage/data schema | Private assets/artifacts, read-only owner access, server-only encrypted credentials. Not applied to either project's database. |
| Optional SDKs | Push, camera and AppsFlyer are not delivered in this kit; requests fail explicitly until implemented. No fake working switches. |

## What to upload into the Dev54 project

Upload this ZIP, then instruct the Dev54 project to follow **docs/INTEGRATE-IN-DEV54.md** and the existing complete product brief. Install the kit in the runner's private template repository; do not replace the Dev54 website with this directory.

No access to the separate Dev54 workspace, credentials or runner account was established in this task. A registered domain is not a connected runner.

## Runner setup

1. Connect the private template repository to a dedicated Codemagic app. Enable billing and check the current rates in your runner account; no fixed build-cost estimate is asserted here.
2. Supply `DEV54_CONFIG_JSON` matching config.example.json and a validated `icon.png` (1024×1024). The example domain is illustrative; replace it with the customer's verified website. Do not distribute the example as a real app.
3. For Android store builds, use per-app encrypted groups containing `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` and `DEV54_VERSION_CODE`. Keep and encrypt a permanent upload-key backup. Future updates need the same key.
4. For Apple, use `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_KEY_IDENTIFIER`, `APP_STORE_CONNECT_PRIVATE_KEY`, `DEV54_BUNDLE_ID`, and `DEV54_VERSION_CODE`. Ensure bundle ID matches config and the Apple app record. Provisioning may need suitable Developer Portal access and accepted agreements.
5. Use server-only `CODEMAGIC_API_TOKEN` and a generated 32-byte base64url `DEV54_SIGNING_MASTER_KEY`. Never copy Petal secrets. The vault helper accepts the key as an argument from a verified handler; it must not enter the browser bundle.
6. Supply signing secrets through encrypted runner groups, not ordinary API variables. Runner compilation/signing tools necessarily write plaintext signing files temporarily: use restrictive permissions, ephemeral machines, masked logs and cleanup. The earlier “never written to disk” claim was not accurate.

## Local checks

Run `npm test` (or `node --test tests/*.test.mjs`). `DEV54_DRY_RUN=true DEV54_CONFIG_JSON='…' node scripts/prepare.mjs android` validates/generates without compiling. Full compilation requires Java/Gradle/Android SDK or macOS/Xcode and the runner accounts. Dependency versions currently follow tested major lines; generate/review a lockfile and pin runner images before production.

## Production acceptance checklist — all required, not yet completed

- Signed-in owner creates app, verifies domain, uploads icon, queues one durable job and reads it back after reload.
- First watermarked APK downloads through an expiring owner-authorized link; QR opens the same bytes; install and navigate on a real Android phone.
- Permission-denied/revoked/cancelled requests, trusted/untrusted frame capture, video+audio mixed requests, navigation during permission prompt and OS background transitions behave correctly.
- Native biometric lock is convenience/privacy, NOT a substitute for the website's authentication or transaction authorization. Test bypass resistance, cancellation, no-biometric fallback and accessibility. Haptics/biometrics/sharing work on actual devices.
- External OAuth/payment flows and back navigation work without blanket origin trust. The Monex-specific history workaround is deliberately excluded.
- Screenshot protection is explicit customer configuration, not default for every app. Verify recent-app previews and intended share/export behaviour.
- Native watermark remains non-obstructive across navigation, the keyboard and safe areas, and cannot be removed by website scripts. Verify its placement on physical devices before a public free-tier launch.
- Apple recipe actually produces a signed IPA, uploads, processes and becomes available to authorized internal TestFlight testers. Connect iOS advanced features before offering parity.
- Google signed AAB actually reaches the customer's internal track; first-upload/account requirements are surfaced accurately.
- Credentials from another app/owner cannot be read or decrypted; rotation/revocation/deletion purge runner groups and backups safely; restore procedure is tested.
- Durable queue/outbox, retries, cancellation, idempotency, entitlement release, cost reconciliation, signed download expiry, audits, billing and partner-scoped API access are tested.

## References and licences

Codemagic publishing recipes follow:
- https://docs.codemagic.io/yaml-publishing/app-store-connect/
- https://docs.codemagic.io/yaml-publishing/google-play/
- https://docs.codemagic.io/yaml-quick-start/first-signed-build/

Capacitor and plugins are external open-source dependencies installed by the runner, not bundled in the ZIP. Preserve their licence/notice files and review their current platform requirements before release. No Despia runtime or licence is used. Generic startup history interception is not included.