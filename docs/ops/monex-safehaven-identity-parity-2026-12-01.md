# Monex — Safe Haven identity integration update

**1 December 2026 · Implemented and regression-tested; publication and real-identity acceptance pending.**

Hi Monex Team,

We have added OTP validation and NIN-based bank sub-account creation through the same Safe Haven/Custard Rails gateway. BVN onboarding remains compatible; crypto stays opt-in.

Base: `https://api.custardai.dev/api/public/rails/v1`

Headers: `Authorization: Bearer <your existing Rails partner key>` and `Content-Type: application/json`. Use the banking partner key, not Dev54's Builder key. Responses are not cached.

## 1. Initiate verification — POST /identity/verify

```json
{ "type": "NIN", "number": "<11-digit NIN>" }
```

| Rails type | Number | Additional input | Flow |
| --- | --- | --- | --- |
| `BVN` | 11 digits | None | SMS OTP, then validate. |
| `NIN` | 11 digits | None | SMS OTP, then validate. |
| `VNIN` | 16 alphanumeric characters | `verifier_id` required | Maps to Safe Haven `vNIN`/`verifierId`; consent completes during initiation. |
| `BVN_USSD` | 11 digits | `otp` required | Obtain USSD consent code first; maps to Safe Haven `BVNUSSD`. |

SMS response:

```json
{ "identity_id": "<provider reference>", "status": "<provider status>", "identity_type": "NIN", "requires_validation": true }
```

For VNIN/USSD, `requires_validation` is false; the response additionally contains normalized `success`, `status`, and allow-listed `data` only when Safe Haven reports `SUCCESS`. They do not use the separate SMS validation endpoint. HTTP 200 on BVN/NIN initiation is not completed SMS consent.

Safe Haven documents `*565*3#` and an iGree code in its USSD instructions; confirm the current code for our provider account before displaying it. `verifier_id` is the provider/NIMC verifier identifier, not a Monex user ID. Verification can debit our configured provider account: do not automatically replay a billable initiation after an uncertain network/storage result. OTP expiry and attempt limits are controlled by Safe Haven.

## 2. Validate without opening an account — POST /identity/validate

```json
{ "identity_id": "<from Rails initiation>", "otp": "<customer code>" }
```

Rails resolves BVN/NIN from the partner-owned reference and sends `identityId`, `type`, and `otp` to Safe Haven's `/identity/v2/validate`.

Successful response (illustrative values, **not test fixtures**):

```json
{
  "success": true,
  "status": "verified",
  "identity_type": "NIN",
  "identity_id": "<provider reference>",
  "data": {
    "first_name": "Ada",
    "last_name": "Okafor",
    "middle_name": null,
    "phone_number": "+2348000000000",
    "date_of_birth": "1990-01-01",
    "gender": "female",
    "photo_url": null
  }
}
```

All personal fields can be null when unavailable. Birth dates are valid `YYYY-MM-DD` or null; gender is `male`, `female`, or null. `photo_url` is only populated for a provider-supplied HTTPS URL. Safe Haven's documented BVN response contains `imageBase64`, which is not a photo URL and is not exposed in this contract. Do not require a photo URL to complete verification.

No bank account, Rails customer, or Quidax user is created by validation. Rails persists only the reference, partner, type and identifier hash—not the raw identifier, OTP, or personal record. Do not put identity details or OTPs in general logs.

| Outcome | HTTP | Meaning |
| --- | --- | --- |
| Provider SUCCESS | 200 | `success: true`, `status: verified`. |
| Provider pending | 202 | `success: false`, `data: null`; not verified. |
| Invalid input/code or non-success record | 422 | Not verified. |
| Unknown/another partner's reference | 404 | `identity_not_found`; initiate through Rails. |
| VNIN/USSD submitted here | 422 | `validation_not_required`. |
| Identity store unavailable | 503 | `identity_store_unavailable`. |
| Provider rejection/unavailability | 422/502/503 | Safe error/message plus `provider_status`; raw provider records are never returned as errors. |

References created before deployment are not registered for personal-record validation: initiate again after deployment. Historical BVN references remain accepted for account creation only, where Safe Haven validates the identifier and OTP.

## 3. NIN or BVN sub-account — POST /customers

```json
{
  "external_ref": "monex-user-id",
  "first_name": "Ada",
  "last_name": "Okafor",
  "email": "ada@example.com",
  "phone": "+2348000000000",
  "identity_type": "NIN",
  "identity_number": "<11-digit NIN>",
  "identity_id": "<from Rails initiation>",
  "otp": "<customer code>",
  "enable_crypto": false
}
```

Account creation accepts `identity_type: BVN | NIN`. Alternatively send legacy `bvn` or new `nin` with `identity_id` and `otp`. Do not send both identifiers, conflicting types/numbers, or partial bank-onboarding details. Omit all identity fields to register without a bank account.

Rails sends `identityType`, `identityNumber`, `identityId` and `otp` to `/accounts/v2/subaccount`. NIN references must match the initiating partner/type/number. Crypto remains disabled unless explicitly requested. The response retains `{ "customer": ... }` and independent banking/crypto statuses.

**Check the banking status and account number, not just HTTP 201:** a Rails customer can be created while provider account provisioning fails. Repeating an existing `external_ref` still returns the existing record; this update does not add bank activation to previously registered customers. Include identity details on the first create if a bank account is required.

Wallet-only verification may stop after OTP validation. Provider acceptance of reusing a validated OTP for subsequent account creation remains to be tested; if the provider rejects a consumed/expired code, initiate fresh consent. Never bypass consent. VNIN/USSD verification is supported, but this update does not extend the `/customers` contract to those two account types.

## 4. Rollout and test fixtures

- Targeted regression tests cover NIN initiation/validation/account requests, partner isolation, identifier binding, old BVN input, crypto opt-in, fees, relay and authentication. New identity-flow provider responses and persistence were mocked.
- The additive identity-reference schema is applied; the API changes still require publication.
- No real identity lookup, OTP validation, bank sub-account or money movement was performed in this update.
- Our existing connection uses live credentials; we have no provider-confirmed sandbox fixtures to distribute. The examples are not valid test identities.
- After publication, use consenting team members through Monex's secure forms: NIN wallet verification; fresh NIN consent and first customer create; legacy BVN; VNIN with an approved verifier; BVN USSD; incorrect OTP; wrong partner/reference. Confirm provider records, account number and independent product statuses.

Official provider references:
- [Initiate Verification](https://safehavenmfb.readme.io/reference/verify-identity)
- [Validate Verification](https://safehavenmfb.readme.io/reference/validate-verification)
- [Identity consent flows](https://safehavenmfb.readme.io/reference/identity-and-credit-check)
- [Individual sub-account creation](https://safehavenmfb.readme.io/reference/create-sub-account-new)

Regards,  
Custard Rails / Petal Team
