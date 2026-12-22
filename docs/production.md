# Production readiness, traceability and limitations

## Requirements traceability

| Evaluation focus | Where it lives | Evidence to point at |
| --- | --- | --- |
| **1. Server-side RBAC** — admin vs user, ownership in every function, no trust in client ids/roles, deterministic admin bootstrap | `convex/lib/auth.ts` (`requireUser`, `requireAdmin`, `requireOwner`), `convex/lib/policy.ts` (pure rules), `convex/users.ts` (`ensureUser` derives role from verified email + `LENDLOOP_ADMIN_EMAILS`; no role setter accepts input), `convex/tools.ts`, `convex/borrowRequests.ts`, `convex/automation.ts` | Unit: `tests/unit/policy.test.ts` (full owner/other/admin matrix). E2E: steps 1, 4, 5, 7, 9 — real Clerk tokens call Convex directly and are rejected (`FORBIDDEN`, `UNAUTHENTICATED`, argument-validation errors for forged `ownerId`/`role`). |
| **2. Two-way HMAC** — canonical JSON both sides, timestamp window, timing-safe compare, reject before acting | `shared/signing.ts` (Convex), `<lendloop-signing>` blocks in all four Code nodes of `n8n/*.json`, `convex/http.ts` (`authenticate` runs before parsing/acting), `convex/automation.ts` (`dispatchEvent`) | Unit: canonicalisation vectors, HMAC equals Node `crypto`, ±300 s boundary, tamper/wrong-secret/malformed cases, **n8n parity test** executing the embedded JS. E2E automation tests 2–3: 401 for missing/bad/stale/tampered signatures on GET and POST; valid GET returns the 5-field projection. |
| **3. Idempotency** — deterministic reminder key, reruns/retries never duplicate, duplicate POST returns 200 without insert | `convex/lib/dates.ts` (`buildReminderKey`, `parseReminderKey`), `convex/automation.ts` (`getOverdueLoans` excludes already-reminded-today, `recordReminder` dedupes on `by_idempotencyKey`, `recordIncident` dedupes on `workflow:execution`), `convex/lib/outbox.ts` (`request:{id}:{status}`) | Unit: key build/parse/run-date window. E2E automation test 4: workflow run → 1 email + 1 event; duplicate signed POST → `{ ok: true, deduplicated: true }`; second workflow run → still 1 email + 1 event and the loan disappears from today's overdue list. |
| **4. Reliability** — n8n retries, Convex outbox with attempts/errors, error workflow surfaces failures | `convex/automation.ts` (`dispatchEvent`: 10 s timeout, 5 attempts, 5→40 s backoff, `attempts`/`lastError`/`failed`), `n8n/*.json` (email 3 tries / HTTP 3 tries), `error-handler.json` wired as `errorWorkflow`, Admin → Automation UI | E2E automation test 5: Mailpit stopped → notification fails after retries → `workflow_incident` recorded in Convex + admin failure email → admin “needs attention” query/UI shows it. Earlier live incident (tunnel 502) demonstrated attempts 1→5 and `failed` + `lastError` in the admin log. |
| **5. Data minimisation** — public page name/category only; minimal n8n payloads | `convex/tools.ts` `listPublic` returns exactly `{ name, category }`; `convex/automation.ts` `getEventContext` payload = eventId, eventType, requestId, toolName, category, status, borrower/owner email+name; `getOverdueLoans` = requestId, toolName, borrowerName, borrowerEmail, endDate; write-back = requestId, endDate, reminderKey; admin-only member/automation views | E2E step 3: DOM + raw `tools:listPublic` projection have exactly `name` + `category` and no PII/description/condition/id. E2E automation test 3: overdue projection has exactly the five keys and no owner data. Unit: no literal secrets/tunnel URLs in workflow JSON. |
| **6. Integration trap** — Convex cloud cannot reach `localhost:5678`; tunnel n8n, n8n calls `*.convex.site` directly | `docker-compose.yml`, [`setup.md`](setup.md) steps 6–7, `LENDLOOP_N8N_WEBHOOK_URL` (tunnel URL), `LENDLOOP_CONVEX_SITE_URL` (direct public Convex HTTP actions) | Live verification in both directions: Convex → tunnel → n8n webhook (emails in Mailpit) and n8n → `https://avid-barracuda-659.convex.site/automation/*` (signed GET/POST). Tunnel restart procedure documented. |
| **7. Secrets hygiene** — env vars/credentials only, nothing in exported workflow JSON or git | `.env.local` / `.env` / `.local` (all gitignored), Convex deployment env, n8n container env + encrypted credential store, `$env.*` references in Code nodes, `.env.example` placeholders only | Unit test asserts no secret values/tunnel URLs/API keys in `n8n/*.json`; repository secret scan (121 candidate files, 0 findings); remote tree contains only `.env.example`; screenshots/README/docs show no keys. |
| **8. Production reasoning** | [What I would change for production](#what-i-would-change-for-production) | Covers managed n8n with Postgres/queue mode, stable named tunnel/webhook URL, transactional email provider, secret manager + rotation, rate limiting/abuse controls, observability/Sentry/alerting, backups, admin management, data retention, scaling Next.js/Convex. |

## What I would change for production

- **n8n**: run a managed/HA n8n with Postgres, queue mode and dedicated workers instead of
  single-container SQLite; export workflows from a versioned source and promote via CI rather than
  importing into a local instance; store credentials in an external secrets manager; use n8n's user
  management/SSO.
- **Webhook exposure**: replace the ephemeral quick tunnel with a stable custom-domain Cloudflare
  Tunnel (named tunnel with access policies) or a private network link/VPC peering, plus a WAF/rate
  limit on the webhook path.
- **Email**: use a real transactional provider (Resend/Postmark/SES) with SPF/DKIM/DMARC, bounce
  handling, per-recipient idempotency keys, and HTML+text templates; move template rendering out of
  workflow Code nodes.
- **Secrets & rotation**: store `LENDLOOP_WEBHOOK_SECRET`, Clerk and Convex keys in a managed secret
  store (AWS Secrets Manager, Doppler, 1Password Connect) with rotation; support two active signing
  secrets for zero-downtime rotation; never rely on developer machines' `.env` files.
- **Abuse controls**: per-user/per-IP rate limits on mutations and HTTP endpoints (e.g. Convex rate
  limiter component or Cloudflare), request throttles, CAPTCHA/bot protection on Clerk sign-up, and
  audit logging for admin actions.
- **Observability**: structured logs with correlation ids (eventId, requestId), Sentry for
  Next.js/Convex/n8n, alerting on failed outbox events and Error Handler incidents (email is not an
  alerting system), uptime checks on the tunnel and n8n.
- **Backups & retention**: Convex backups/point-in-time recovery, data-retention policy for
  automation events and status history, GDPR-style export/delete for user data, archival of old
  loans.
- **Admin management**: replace the env allow-list with a proper role-management flow (invite +
  audit trail) and consider Clerk Organizations/roles as the source of truth; add step-up
  reverification for destructive admin actions.
- **Product hardening**: borrower-initiated cancellation of pending requests, editing requested dates
  while pending, richer trust signals (completed-loan counts, reviews), image uploads via Convex
  file storage, timezone-aware “today” for overdue calculations, full-text search for large boards,
  accessibility audit with screen readers.
- **Scaling**: server-side numbered pagination is already in place for every list
  (`paginateArray()` + `<Pagination />`); pages currently slice in memory after indexed reads, so
  for very large tables move to cursor pagination, precomputed page indexes, or precomputed public
  board availability; beyond that, move heavy read models to denormalized aggregates/triggers, add
  search indexes, cache public listings, deploy Next.js on Vercel/Cloudflare with a Convex
  production deployment and separate Clerk production instance, and load-test the notification
  path.

## Known limitations

- **Clerk instance is a development instance** (provisioned accountless and claimable via
  `npx clerk@latest init`). It enforces dev usage limits and test emails use the `+clerk_test`
  convention with code `424242`; production would use a paid Clerk instance with a real domain.
- **Tunnel is ephemeral.** Quick-tunnel URLs (cloudflared, Pinggy, Serveo, localhost.run) rotate on
  restart or expire after a short free window. In December 2026 Cloudflare quick-tunnel DNS
  publication was broken (hostnames registered but returned NXDOMAIN across 8 fresh attempts),
  localhost.run throttled heavily after a few minutes, and Serveo returned intermittent 502s — so
  the recorded verification runs used a Pinggy SSH tunnel (`*.run.pinggy-free.link`, 60-minute
  lifetime). The app only depends on `LENDLOOP_N8N_WEBHOOK_URL`, so switching tunnels is a single
  env update. For a durable setup use a named Cloudflare Tunnel on your own domain.
- **At-least-once request notifications.** A failure after sending one of two emails but before the
  `200` response can duplicate that email on retry (the workflow has no per-recipient dedupe store).
  Overdue reminders are protected by both the pre-filter and the unique key.
- **Overdue “today” is UTC** and the workflow runs at 09:00 UTC; the 09:00 schedule itself was not
  waited for in tests — the Manual Trigger/CLI path exercises the identical nodes.
- **Mailpit is in-memory**; restarting the container clears captured mail (expected for a local SMTP
  sink).
- **n8n runs as a single local container** with SQLite and a locally created owner account; the repo
  does not include n8n's database or credentials.
- **Pending requests may overlap** by design; the conflict is prevented at approval time (and
  re-checked when requesting against already-approved loans).
- **No borrower-side cancel** of pending requests and no editing of a pending request's dates
  (decline and re-request instead).
- **Admins cannot approve/decline/return other people's loans**; those actions belong strictly to
  the tool owner, matching the assignment. Admins can remove listings, view all loans, and manage
  Trusted Lender badges.
- **Role changes are driven by `LENDLOOP_ADMIN_EMAILS`** and applied when `ensureUser` runs
  (dashboard load). There is no UI for role management by design.
- **No rate limiting, custom CSP/security headers, or Sentry-style observability** yet — listed in
  the production-readiness section above.
