# LendLoop

**Borrow what you need. Lend what you don't.**

A neighbourhood tool-lending board with automated, signed workflows. Neighbours list the tools they
rarely use, borrow what they need for a date range, and get email updates, due-date reminders and
failure alerts through an n8n automation pipeline.

Built with **Next.js (App Router) · TypeScript · Clerk · Convex · n8n · Tailwind CSS**.

<img src="docs/screenshots/01-public-landing.png" alt="LendLoop public landing page" width="840" />

## What it does

- **Public board (no login):** brand, tagline, a live list of available tools showing **only name and
  category**, and a “Sign in to lend or borrow” button.
- **For members:** browse tools with real-time availability and category filters; list, edit and
  remove your own tools; request a date range (overlaps blocked); approve or decline requests on
  your tools; mark loans returned; track “My requests”, “Incoming requests” and an automation
  activity timeline.
- **For admins:** see every loan, remove any listing, manage members and the **Trusted Lender**
  badge, and watch automation events — including failed notifications with their last error.
- **Automation (n8n):** signed webhook notifications on every request change, a daily overdue
  reminder job that writes results back idempotently, and an error-handler workflow that reports
  failures to the admin inbox and the admin console. Emails are captured locally in Mailpit.
- **Pagination everywhere:** every list (public board, browse, listings, requests, incoming, admin
  loans / listings / members / automation) is paged server-side and ends in numbered controls
  (Prev · 1 2 3 … N · Next) that swap a full page of items in place; filters and tab/chip counts are
  computed by the backend, not by loading whole tables.

## Screenshots

| | |
| --- | --- |
| ![Browse tools](docs/screenshots/03-browse-tools.png) | ![Incoming requests](docs/screenshots/06-owner-incoming.png) |
| ![My requests](docs/screenshots/07-my-requests.png) | ![Sign in](docs/screenshots/13-sign-in.png) |
| ![Admin loans](docs/screenshots/08-admin-loans.png) | ![Admin automation](docs/screenshots/09-admin-automation.png) |

More (request modal, listings, members, Mailpit inbox, mobile views) in
[`docs/screenshots/`](docs/screenshots/).

## How it works

1. **Clerk** signs users in. Next.js calls the Convex backend directly from the browser with a Clerk
   JWT; Convex verifies it and decides who the caller is on every query and mutation.
2. **Convex** stores the data (`users`, `tools`, `borrowRequests`, `automationEvents`), enforces all
   permissions and pushes live updates to open pages.
3. When a request is created, approved, declined or returned, Convex writes a notification row in
   the same transaction and a background action sends a **signed** POST through a tunnel to **n8n**.
4. **n8n** verifies the signature, emails the right people (Mailpit locally) and reports failures.
   Once a day it asks Convex — also signed — for overdue loans, sends reminders and writes back.
   Signature checks run in both directions.

Diagrams, signing details and the data model: [`docs/architecture.md`](docs/architecture.md).

## Quick start

**Prerequisites:** Node 24, Docker Desktop, a Convex account, a Clerk application and a tunnel
(cloudflared or SSH). Full details, env var reference and troubleshooting live in
[`docs/setup.md`](docs/setup.md).

```bash
# 1. Install
npm install
```

**2. Clerk** — create an app with email + password sign-in, add a JWT template named `convex` with
these claims (shortcodes have no spaces), then put the keys and redirect URLs from `.env.example`
(section 1) into `.env.local`:

```json
{
  "aud": "convex",
  "email": "{{user.primary_email_address}}",
  "name": "{{user.full_name}}",
  "email_verified": "{{user.email_verified}}"
}
```

**3. Convex** — create the dev deployment (writes `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` and
`NEXT_PUBLIC_CONVEX_SITE_URL` to `.env.local`) and set its environment variables:

```bash
npx convex dev --once
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev
npx convex env set LENDLOOP_ADMIN_EMAILS "you@example.com,lendloop.admin+clerk_test@example.com"
npx convex env set LENDLOOP_WEBHOOK_SECRET "<openssl rand -hex 32>"
```

**4. n8n + Mailpit** — copy section 3 of `.env.example` into a root `.env` (same
`LENDLOOP_WEBHOOK_SECRET`, Convex site URL, admin email, random `N8N_ENCRYPTION_KEY`), then:

```bash
docker compose up -d                    # n8n :5678 · Mailpit :8025
# create the n8n owner + API key (Settings → n8n API), add N8N_API_KEY=... to .env
node scripts/setup-n8n.mjs              # imports + activates the three workflows, wires SMTP + error handler
```

**5. Tunnel** — Convex cannot reach `localhost:5678`, so expose n8n over HTTPS:

```bash
cloudflared tunnel --url http://localhost:5678 --no-autoupdate
# or (used for verification; on Windows use Git's ssh: C:\Program Files\Git\usr\bin\ssh.exe)
ssh -o ServerAliveInterval=20 -p 443 -R0:localhost:5678 a.pinggy.io
npx convex env set LENDLOOP_N8N_WEBHOOK_URL "https://<tunnel-host>/webhook/lendloop/request-notification"
```

**6. Run** — create test users, start the app, open <http://localhost:3000>. On a new device Clerk
asks for a code: use `424242` for the `+clerk_test` accounts.

```bash
node scripts/create-test-users.mjs
npm run dev -- --port 3000
```

Tunnel URLs change on every restart — re-run the `npx convex env set LENDLOOP_N8N_WEBHOOK_URL …`
line and nothing else.

## Roles at a glance

- **Visitor:** public page and available tools (name + category only).
- **Member:** browse, request, list/edit/remove own tools, approve/decline/return loans on own tools.
- **Admin:** everything a member can do, plus view all loans and members, remove any listing, manage
  Trusted Lender and inspect automation events.

Full permission matrix and security notes: [`docs/security.md`](docs/security.md).

## Testing

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm run test:unit   # 50 unit tests (Vitest)
npm run build       # next build
npm run test:e2e    # 17 Playwright tests against the real local stack
```

All green as of 22 Dec 2026. What each test covers and how to reproduce:
[`docs/testing.md`](docs/testing.md).

## What I'd change for production

- **n8n:** move from the single local container (SQLite) to managed/HA n8n with Postgres and
  queue-mode workers, and promote workflow exports through CI instead of importing locally.
- **Stable webhook URL:** replace the ephemeral tunnel with a named Cloudflare Tunnel on a custom
  domain (or hosted n8n), so `LENDLOOP_N8N_WEBHOOK_URL` never rotates.
- **Email:** swap Mailpit for a real transactional provider (Resend/Postmark/SES) with
  SPF/DKIM/DMARC, bounce handling and per-recipient idempotency keys.
- **Secrets:** store keys in a secret manager with rotation; support two active signing secrets so
  `LENDLOOP_WEBHOOK_SECRET` can rotate without downtime.
- **Hardening & observability:** rate limiting and security headers, structured logs plus
  Sentry-style alerting on failed outbox events and workflow incidents.
- **Operations:** Convex backups and a retention policy for `automationEvents`, a real admin
  role-management flow with an audit trail instead of the env allow-list, and read-model scaling
  (search indexes, aggregates) for a much larger board.

Full list, with reasoning: [`docs/production.md`](docs/production.md#what-i-would-change-for-production).

## Docs

| Document | What's inside |
| --- | --- |
| [`docs/setup.md`](docs/setup.md) | Full setup, environment variables, tunnel options, seeding, troubleshooting |
| [`docs/architecture.md`](docs/architecture.md) | Diagram, data flows, signing scheme, data model, project structure |
| [`docs/security.md`](docs/security.md) | Roles matrix, RBAC enforcement, HMAC, secrets, data minimisation |
| [`docs/reliability.md`](docs/reliability.md) | Outbox retries, idempotency, error workflow, admin observability |
| [`docs/testing.md`](docs/testing.md) | Test commands, results and every covered scenario |
| [`docs/production.md`](docs/production.md) | Requirements traceability, production changes, known limitations |
| [`docs/illustrations-prompts.md`](docs/illustrations-prompts.md) | Prompt pack for the hand-drawn spot illustrations |

---

Stack: Next.js 16, React 19, Convex 1.52, Clerk 7, n8n 2.50, Mailpit 1.35, Tailwind CSS 4.
