# Dev54 build failure reporting

Continue using your existing developer key and the returned `buildId`:

`GET https://api.custardai.dev/api/public/v1/mobile/builds/{buildId}`

Header: `Authorization: Bearer <your Dev54 developer key>`

A successful status lookup returns HTTP 200 even when the build itself failed:

```json
{
  "buildId": "<the handle returned when submitting>",
  "status": "failed",
  "error": {
    "code": "repository_unavailable",
    "message": "Petal's build runner could not access its source repository. Petal must correct the runner connection before retrying.",
    "stage": "repository",
    "failedStep": null,
    "retryable": false,
    "responsibility": "petal"
  },
  "downloadUrl": null,
  "downloadExpiresAt": null
}
```

For nonfailed builds, `error` is null. Persist the build ID, status and error object in your logs; stop polling on `failed` or `succeeded`. HTTP 200 is not proof of build success.

If a submission fails before work starts, POST returns HTTP 502 with an `error` code string, the same structured explanation under `details`, `status: "failed"` and a key-scoped `buildId`. Petal does not charge that pre-start failure. If the runner cannot be contacted, POST/GET returns HTTP 502/503 with `error: "builder_unavailable"` and retryable `details`; a lookup outage does not mean the build failed. Do not automatically re-submit an already accepted build after a lookup outage.

Codes currently include `repository_unavailable`, `build_failed`, `build_timeout`, `build_canceled`, `signing_failed`, and `builder_unavailable`. Unknown failures receive a safe generic explanation rather than a blank response. Raw runner logs, signing materials and private repository addresses are deliberately not returned. Petal can investigate more deeply with the build ID.

The 1 December CreatorOS failure happened before checkout/compilation: the configured legacy runner could not access its GitHub repository. The partner wrapper now selects the verified wrapper runner. Existing failed builds remain failed; retrying creates a new build ID.

Production exposure requires publishing these API changes; saving code is not publication.

## Validation

- The original failed CreatorOS build was read through the updated status API using Dev54's own developer key: HTTP 200, `status: "failed"`, `error.code: "repository_unavailable"`.
- The corrected CreatorOS Android preview was submitted through the updated POST API using the same key: HTTP 202, then queued → running → succeeded. It ran on Petal's actual runner, not a mocked compiler. The returned Android download responded HTTP 200 with a 7,372,209-byte APK archive.
- 65 targeted tests passed, including both API handlers, pre-start no-charge failures, developer-key authentication, partner-handle isolation, unknown/missing provider statuses, and native bridge regressions.
- Preview compilation reported build OK. New physical-device installation is not verified by API or artifact-download checks.
- Production was separately checked with the same developer key: it still returns the failed state without the new explanation, confirming that publication is required to expose this update to Dev54.
## Queueing, outages and cancellation (Dec 2026)
- `status: "queued"` includes the runner's concurrency wait; compare `queuedAt` and `startedAt` to see wait time.
- A status-read outage returns `503` with `Retry-After: 30`, `status: "unknown"`. The build is not affected; keep polling.
- `DELETE /api/public/v1/mobile/builds/:buildId` cancels a queued/running build (same auth as GET). Finished builds return `canceled: false`.
- Android signing evidence is best-effort; if it can't be read, the build still succeeds and `signing` is `null`.
