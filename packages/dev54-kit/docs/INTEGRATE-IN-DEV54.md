# Installation instruction for the Dev54 project

Read README.md and this file before making changes. This archive is a delivery kit, not a deployed product. Do not claim that store delivery or all native features are already tested.

1. Keep Dev54 independent of Petal. Install the kit as a private runner template repository and use the root codemagic.yaml. Do not call Petal's paused mobile endpoints or reuse Petal's master keys, customer signing keys, payment tables or administrator API credentials.
2. Enable Dev54's own backend/auth. Use authenticated server functions for customer operations. Public partner endpoints must verify hashed API keys and app scope inside their handlers. Never trust owner IDs supplied by the browser.
3. Apply db/001_dev54.sql in Dev54 only. It grants owner-scoped read access; writes deliberately require verified server handlers. Credentials are never browser-readable. Add audit events, billing ledger, partner keys, durable job dispatch, entitlements and transactional claiming to the product's existing data model before launch.
4. Configure a dedicated Codemagic token, runner repository/app, encryption master key and versioned key rotation procedure in Dev54's secrets. No secret values are in this archive. Do not paste credentials into chat.
5. Implement domain ownership verification, DNS/public-IP checks on every resolution and redirect, upload validation, compatibility checks and quota/rate limits BEFORE allowing arbitrary URL builds. The configuration parser is not a complete SSRF defence. Match the exact verified web origin and separately approve every voice-frame origin. No wildcard trust.
6. Store the full immutable configuration for each job. Put configuration and signing materials in per-app, per-job encrypted runner groups. Select groups server-side after verifying ownership. Use lib/runner.mjs from server handlers only. Never accept arbitrary group names, branch names or workflow IDs from an untrusted caller. Never send a platform-wide master key to a runner. Pin the runner repository commit and dependencies before production.
7. Claim a free preview entitlement atomically; queue a durable job and use an outbox so a lost request cannot lose the job. Reconcile uncertain submissions instead of retrying blindly and double charging/building. Infrastructure failures release the entitlement. Approval of exact free quota, paid pricing, retention and abuse policy is still required.
8. Poll provider job state server-side and store monotonic progress. Verify compiled artifacts, hashes and MIME types; copy into private dev54-artifacts storage. Return expiring download links and QR codes to the app owner. Never treat a source URL or provider artifact URL as public permanent storage.
9. Validate Apple/Google access before compiling. Register or select app records; validate bundle ID against configuration and credentials. Google may require a first manual upload; show that prerequisite. Upload acceptance, Apple processing, internal tester availability, external beta review and production approval are separate statuses. No guaranteed store approval.
10. Implement Apple processing/tester polling and Google track checks. These are NOT implemented by lib/runner.mjs. Customer controls must show real evidence, not mark everything complete on provider success.
11. Android microphone permission handling is implemented in the native patch. iOS microphone/automatic biometric injection deliberately fail closed until an origin-aware WKUIDelegate implementation and real-device validation are added. Push, camera and AppsFlyer currently fail configuration validation rather than silently doing nothing. Implement each optional integration with provider credentials, consent, privacy declarations and physical-device tests before offering it.
12. Finish the customer workspace, store setup wizards, payments, usage/cost reporting, recovery, audit log, support controls, partner API and account deletion. Run the acceptance matrix in README.md against Dev54's actual signed-in customer flow and real Android/iPhone hardware. Do not label this a finished production service merely because the archive tests pass.

## Suggested service endpoints (contract to implement, not live endpoints)

- POST /api/public/v1/apps — verified scoped caller creates an app.
- POST /api/public/v1/apps/:id/verify-origin — website ownership challenge.
- POST /api/public/v1/apps/:id/builds — idempotency key, chosen platform and delivery target; never credential values.
- GET /api/public/v1/builds/:id — compile/delivery states, cost basis and owner-authorized artifact links.
- POST /api/public/v1/apps/:id/store-connections — authenticated secure credential upload, never in query parameters.
- DELETE /api/public/v1/apps/:id/store-connections/:kind — revoke and purge credentials/runner copies.

These endpoints must be implemented in Dev54 with its own authorization, quotas and billing; no endpoint at dev54.dev was created by this package.