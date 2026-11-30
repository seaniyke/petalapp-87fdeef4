# Dev54 kit v0.2.0 validation — 30 November 2026

## Verified in this task

- 31 Node tests passed: microphone OS/audio/origin constraints, configuration credential filtering, vault app/type binding, runner request scoping, iOS permission/resource generation, camera denial/capture, push denial/registration, AppsFlyer consent/session readiness/revocation, signed Apple authorization, APNs token revocation, and exact-version Apple/Google delivery states.
- Selected Capacitor 8, camera, push, biometric and AppsFlyer packages installed together with their actual peer dependencies. The real SDK entrypoint bundled successfully as an IIFE for remote page injection.
- Chromium executed that actual bundle through simulated native callbacks. The trusted page exposed the API, camera denial performed no capture, permitted capture returned a native result, push registration forwarded a token, AppsFlyer started once and refused events after revocation. A lookalike HTTPS origin exposed no native API. No page errors occurred.
- Three Codemagic workflows parsed, script blocks passed shell syntax checks, Google publishing selected a completed internal release rather than draft, and Apple publishing selected TestFlight rather than production review submission.
- No changes were made to Petal's mobile engine, runner accounts, customer credentials, or deployed database. SQL files are a Dev54-only source delivery.

## Evidence that must not be overstated

Custard AI's existing iOS TestFlight app works and is awaiting App Store review according to its owner. That is evidence for the existing delivery route, not a compiled or device-tested version of these new integrations.

This task did NOT compile/sign a new Dev54 APK/AAB/IPA, push it to either customer's store account, or run new microphone, biometric, camera, push or attribution features on real devices. Native callbacks in the browser check were simulated. Provider status/sending tests used controlled responses and newly generated test keys, not customer credentials. No live notification delivery was claimed.

## Required release acceptance in Dev54

Connect the private template repository and dedicated runner to Dev54; connect authorized customer store accounts, APNs/Firebase/AppsFlyer settings, and the product's durable job/registration handlers. Run signed Android/iOS workflows, install on an Android phone/iPhone, exercise the matrix in NATIVE-INTEGRATIONS.md, and read back exact store versions/tester availability. Retain redacted logs, generated dependency lockfiles and artifact hashes. Release only after that evidence is recorded.