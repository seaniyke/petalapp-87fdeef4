# Custard Rails settlement notifications

This change enriches existing Safe Haven/Quidax transaction notifications; it does not activate a new provider or move money.

## Payload contract

`type` is top-level (`transaction.successful`, `transaction.failed`, or a nonterminal status). `data` contains `id`, `customer_id`, `idempotency_key`, `kind`, `amount`, `currency`, `fee`, `status`, `provider_ref`, `created_at`, and `updated_at`. Nullable ledger fields remain null. Failed events additionally contain `data.reason`, a safe classification of provider rejection details, never the raw provider payload. Unknown failures use `Provider rejected the transaction.` Fee reflects the ledger; a failure notification does not establish that any previously collected fee was refunded.

Example:

```json
{"type":"transaction.failed","data":{"id":"example-tx","customer_id":"example-customer","idempotency_key":"custard-transfer-001","kind":"bank_transfer","amount":"100.00","currency":"ngn","fee":"15.00","status":"failed","provider_ref":"example-ref","created_at":"2026-12-13T19:53:00.000Z","updated_at":"2026-12-13T19:54:00.000Z","reason":"Destination bank unavailable."}}
```

The signature is unchanged: `X-Rails-Signature: t=<seconds>,s=<hex HMAC-SHA256(secret, t + '.' + raw body)>`.

## Acceptance limits and correction to earlier correspondence

- Earlier correspondence incorrectly said these correlation fields already existed. This change adds them; publication is required for production availability.
- Sudo is not accepted by the current provider-webhook handler. No asynchronous card-top-up settlement notification is promised by this change. A pending/owed card funding result must not be retried blindly or treated as credited.
- Provider allow-list status, successful Contabo relay migration, and secure card reveal have not been verified by this change. An IP being known does not prove provider clearance. SecureProxy usage requires current Sudo documentation and actual browser verification; it is not an unconditional exemption from PCI obligations.
- Existing transaction delivery is best-effort and has no durable retry queue. A separate, approved durable-delivery change is required before promising reliable retries. Collection receipts already have their own durable notification path.
- No live account opening, collection payment, NIP transfer, card issuance, or card top-up was performed during this update.

## Verification

All 130 Rails regressions passed; the final 16 settlement projection/handler tests passed again after the final handler edit. The preview reports build OK. An independent review identified two pre-existing onboarding issues outside this payload-only change: successful director verification ignores a failed local persistence write, and opt-in crypto provisioning precedes business director validation. These remain separate follow-up work before business-account acceptance. The projection test was added to the explicit test configuration and executed after the review snapshot.