# Reliability and error handling

- **Transactional outbox**: the loan mutation and the `automationEvents` row are written atomically;
  if the action fails or the process crashes, the pending row remains and the scheduled retry
  continues. Notifications are never silently lost.
- **Retries with backoff**: `dispatchEvent` attempts up to **5** times (immediate, then 5 s, 10 s,
  20 s, 40 s; capped at 120 s). Each attempt has a 10 s timeout via `AbortController`. Success →
  `sent` + `sentAt`; failure → `pending` with sanitized `lastError`; exhausted → `failed`. Missing
  configuration fails fast without pointless retries.
- **At-least-once delivery**: if the n8n workflow sends an email and then fails before responding,
  Convex retries the event. Observed in a real failure: the tunnel returned 502, attempts
  incremented 1 → 5 and the event became `failed` with `lastError: "Notification workflow responded
  with HTTP 502"`. Admin visibility makes this explicit.
- **n8n retries**: email nodes retry 3× with 2 s spacing; HTTP Request nodes retry 3× with 5 s
  spacing; the notification webhook responds only after emails are accepted, so n8n failures
  propagate to the Convex outbox.
- **Idempotent reminder write-back**: Convex excludes loans already reminded today and rejects
  duplicate `reminderKey` inserts; re-running the workflow sends nothing new, and a duplicate POST
  returns `deduplicated: true`. Tested by running the workflow twice and by direct duplicate POST.
- **Error workflow**: `LendLoop – Error Handler` is wired as `errorWorkflow` on both main workflows;
  it emails the admin and records a `workflow_incident` event in Convex (visible under
  Admin → Automation → Failed). It is not attached to itself, so a failure while reporting cannot
  loop.
- **UI resilience**: loading skeletons, empty states, error boundaries with retry, inline field
  errors, toasts for success/failure, connection banner while the Convex socket reconnects, disabled
  buttons while requests are in flight.
- **Admin observability**: sent / pending / failed counters, attempt counts, timestamps, idempotency
  key and `lastError` for every event.

## How failures are exercised in tests

`tests/e2e/automation.spec.ts` test 5 stops the Mailpit container so the n8n email node exhausts its
retries and the notification workflow returns `500`; the Error Handler then records a
`workflow_incident` in Convex (asserted through the admin query) and the admin failure email is
captured once Mailpit is back. See [`testing.md`](testing.md).
