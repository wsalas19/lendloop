# LendLoop

**Borrow what you need. Lend what you don't.**

LendLoop is a neighbourhood tool-lending board with automated, signed workflows. Neighbours list the tools they rarely use, borrow what they need for a date range, and let an outbox + n8n pipeline handle request notifications, overdue reminders, and failure alerts.

Built for the Fluence International take-home assignment with **Next.js (App Router) · TypeScript (strict) · Clerk · Convex · n8n · Tailwind CSS**.

---

## Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [Features](#features)
- [Roles and permissions](#roles-and-permissions)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Security and data minimization](#security-and-data-minimization)
- [Reliability and error handling](#reliability-and-error-handling)
- [Testing and verification](#testing-and-verification)
- [What I would change for production](#what-i-would-change-for-production)
- [Project structure](#project-structure)
- [Known limitations](#known-limitations)

---

## Overview

- **Public landing page** — company name, tagline, a live read-only list of **available** tools that exposes only `name` + `category`, and a Clerk-wired **“Sign in to lend or borrow”** button. Works fully unauthenticated.
- **Authenticated dashboard** — browse every tool with live availability and category filters, list/edit/remove your own tools, request a date range, approve/decline incoming requests, mark loans returned, and watch statuses and automation activity update in realtime (Convex subscriptions).
- **Admin console** — every loan, moderation of any listing, a member directory with **Trusted Lender** management, and an automation log that surfaces pending retries and failed events with their last error.
- **Automation with n8n** — a transactional outbox in Convex calls a signed n8n webhook on every request transition; a daily n8n Schedule Trigger pulls overdue loans through a signed Convex HTTP endpoint, sends reminders, and writes back idempotently; an n8n Error Trigger workflow reports failures to Convex and to the admin inbox. Mailpit captures all email locally.

The codebase is small enough to read in one sitting: Convex functions under `convex/`, shared pure signing code under `shared/`, the App Router UI under `src/`, n8n exports under `n8n/`, and unit + Playwright suites under `tests/`.

---

## Screenshots

All screenshots are captured by the Playwright suite from the running app (`docs/screenshots/`).

| Public landing page (unauthenticated, with the illustration set) |
| --- |
| ![Public landing page](docs/screenshots/01-public-landing.png) |

| Sign in (single Clerk card + spot illustration) | Browse tools |
| --- | --- |
| ![Sign in](docs/screenshots/13-sign-in.png) | ![Browse tools](docs/screenshots/03-browse-tools.png) |

| Request a date range | Owner listings |
| --- | --- |
| ![Request modal](docs/screenshots/04-request-modal.png) | ![My listings](docs/screenshots/05-owner-listings.png) |

| Incoming requests + activity | Borrower request timeline |
| --- | --- |
| ![Incoming requests](docs/screenshots/06-owner-incoming.png) | ![My requests](docs/screenshots/07-my-requests.png) |

| Admin · all loans | Admin · automation & failures |
| --- | --- |
| ![Admin loans](docs/screenshots/08-admin-loans.png) | ![Admin automation](docs/screenshots/09-admin-automation.png) |

| Mailpit inbox (captured emails) | Mobile views |
| --- | --- |
| ![Mailpit inbox](docs/screenshots/11-mailpit-inbox.png) | ![Mobile browse](docs/screenshots/12-mobile-dashboard.png) ![Mobile public](docs/screenshots/02-public-mobile.png) |

---

## Features

### Public page
- Brand, tagline and a polished responsive landing page that renders fully unauthenticated.
- Live list of **available** tools from `api.tools.listPublic`, projected to `name` and `category` **only** — no document ids, owner names/ids/emails, descriptions, conditions or counts leave the query.
- “Sign in to lend or borrow” buttons wired to Clerk (`SignInButton` with forced redirect to `/dashboard`).

### Authenticated experience
- **Browse tools** — every active listing with category filter chips and counts, condition, description, lender name + Trusted Lender badge, availability badge (`Available` / `Unavailable`), and “on loan until” date. Request button becomes “Request pending” or “Currently on loan” when appropriate; your own listings link to “My listings”.
- **List a tool / Edit / Remove** — modal form with client-side validation and server-side validation (name 2–80 chars, fixed category list, fixed condition list, description 10–600 chars). Editing is owner-only. Removing is owner-or-admin, blocked while an approved loan is active, auto-declines pending requests (and notifies those borrowers), and soft-deletes the listing so loan history stays intact.
- **Request to borrow** — inclusive date range, server-side validation (valid calendar dates, end ≥ start, start not in the past, ≤ 90 days), no self-borrowing, no overlapping approved loans, no duplicate overlapping pending request from the same borrower. Pending requests from different borrowers may overlap; approval re-checks conflicts.
- **Incoming requests** — pending requests sorted first, with filters (All / Needs a decision / On loan / History). Approve, decline, and mark returned (lender-only) with inline errors, toasts, and optimistic-free realtime updates.
- **My requests** — requests the caller made, with status badge (`Pending` / `Approved` / `Declined` / `Returned`), lender, dates, returned timestamp, and an **automation activity timeline** (“Request notification sent”, “Approval notification sent”, “Return confirmation sent”, retrying/failed variants).
- **Admin console** (tabbed, keyboard accessible):
  - *All loans* — every loan with tool, lender, borrower, dates, status, returned time, and status filters.
  - *Listings* — remove any active listing (confirmation explains the impact).
  - *Members* — directory with roles and a button to grant/revoke **Trusted Lender** (not on yourself).
  - *Automation* — sent/pending/failed counters, event list with attempt counts, idempotency key, and `lastError`; “Needs attention” filter shows only failed or retrying events (including failures reported by the n8n Error Handler).
- **UX details** — responsive sidebar on desktop / scrollable top tabs on mobile, loading skeletons, empty states, error boundaries with retry, connection banner when the Convex socket reconnects, accessible labels, native `<dialog>` modals (focus trap + Escape), `aria-live` toasts, text-only status pills (bold coloured labels, no decorative dots), reduced-motion support.
- **Visible sign out** — the sidebar footer and the mobile header both have a dedicated **Sign out** button (Clerk `signOut({ redirectUrl: "/" })`) that ends the session and returns to the public landing page.
- **Hand-drawn spot illustrations** — the public hero, the three “How it works” steps, the auth pages, empty states across Browse / My requests / Incoming / Admin, and the admin header all have slots for editorial ink illustrations (app green + burnt-orange accents). See [Illustrations](#illustrations).

### Automation
1. **Request notifications** (`n8n/request-notification.json`)
   - Convex mutates the loan and inserts a pending `automationEvents` outbox row in one transaction, then schedules `internal.automation.dispatchEvent`.
   - The action builds a minimal payload, signs it with HMAC-SHA256, and POSTs it to the n8n webhook with a 10 s timeout.
   - n8n verifies timestamp freshness and signature **before trusting any field**, returns `401` JSON for invalid/missing/stale signatures, routes emails by status, sends via SMTP to Mailpit, and only then responds `200`.
   - Recipients: `pending` → lender (action) + borrower (receipt); `approved` → borrower; `declined` → borrower; `returned` → lender + borrower.
2. **Overdue reminders** (`n8n/overdue-reminders.json`)
   - Schedule Trigger every day at **09:00 UTC** (plus a Manual Trigger for demos/tests).
   - Signs a GET to Convex (`empty body` → signs `${timestamp}.`), loads overdue approved loans that have not been reminded today, emails each borrower once, then signs and POSTs a write-back `{ requestId, endDate, reminderKey }`.
   - `reminderKey = ${requestId}:${endDate}:${YYYY-MM-DD}` is validated server-side and unique via the `by_idempotencyKey` index; duplicate write-backs return `{ ok: true, deduplicated: true }`.
3. **Error handler** (`n8n/error-handler.json`)
   - Attached as the `errorWorkflow` of both workflows above.
   - On failure it emails `LENDLOOP_ADMIN_EMAIL` and POSTs a signed incident to `/automation/incidents`, which appears in the admin **Automation → Failed** list.

---

## Roles and permissions

Two roles, derived **only** from the verified Clerk email at profile-sync time against the `LENDLOOP_ADMIN_EMAILS` deployment variable. There is no client-callable role setter anywhere.

| Capability | Visitor | User (own records) | User (others' records) | Admin |
| --- | :---: | :---: | :---: | :---: |
| See public landing + available tools (name/category only) | ✅ | ✅ | — | ✅ |
| Call any authenticated Convex function without a session | ❌ | — | — | — |
| Browse all tools, see condition/description/lender | ❌ | ✅ | ✅ | ✅ |
| Create a listing | ❌ | ✅ | — | ✅ |
| Request to borrow (not own tool) | ❌ | ✅ | ✅ | ✅ |
| Edit a listing | ❌ | ✅ own only | ❌ | ❌ (admins remove, never edit) |
| Remove a listing (blocked while an approved loan is active) | ❌ | ✅ own only | ❌ | ✅ any listing |
| Approve / decline a pending request | ❌ | ✅ only on own tools | ❌ | ❌ unless they own the tool |
| Mark an approved loan returned | ❌ | ✅ only on own tools | ❌ | ❌ unless they own the tool |
| View “My requests” / “Incoming requests” | ❌ | ✅ own involvement | ❌ | ✅ own involvement |
| View automation activity on a request | ❌ | ✅ own requests only | ❌ | ✅ (all events) |
| View all loans / member directory | ❌ | ❌ | ❌ | ✅ |
| Grant / revoke Trusted Lender (not self) | ❌ | ❌ | ❌ | ✅ |
| View all automation events and `lastError` | ❌ | ❌ | ❌ | ✅ |
| Change roles | ❌ | ❌ | ❌ | ❌ (env allow-list only) |

Enforcement lives in Convex: `requireUser`, `requireAdmin`, `requireOwner` (`convex/lib/auth.ts`) plus pure policy helpers (`convex/lib/policy.ts`) that the unit tests exercise directly. Hiding UI controls is secondary and tested as well.

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Neighbour's browser"]
    UI["Next.js App Router UI<br/>Tailwind, client components<br/>Convex React (live queries)"]
  end

  Next["Next.js server<br/>proxy.ts (clerkMiddleware)<br/>dashboard layout: await auth() → redirect"]
  Clerk["Clerk<br/>sessions, users<br/>JWT template &quot;convex&quot;"]
  Convex["Convex deployment<br/>RBAC queries &amp; mutations<br/>users · tools · borrowRequests · automationEvents"]
  Outbox["Convex action<br/>automation.dispatchEvent<br/>sign + 10s timeout + 5 tries w/ backoff"]
  HTTP["Convex HTTP actions<br/>GET  /automation/overdue-loans<br/>POST /automation/reminders<br/>POST /automation/incidents"]
  Tunnel["HTTPS tunnel<br/>cloudflared quick tunnel (or serveo / ngrok)"]

  subgraph Compose["Docker Compose (local)"]
    direction TB
    N8N["n8n 2.50<br/>1 · Request Notifications (Webhook)<br/>2 · Overdue Reminders (Schedule 09:00 UTC + Manual)<br/>3 · Error Handler (Error Trigger)"]
    Mailpit["Mailpit<br/>SMTP :1025 · Web UI :8025"]
  end

  UI -- "Clerk session cookie" --> Next
  Next -- "auth()" --> Clerk
  UI -- "queries / mutations + JWT (template convex)" --> Convex
  Clerk -- "issuer / JWKS" --> Convex
  Convex -- "same transaction: loan + outbox row, schedule(0)" --> Outbox
  Outbox -- "POST signed JSON<br/>x-lendloop-timestamp · x-lendloop-signature" --> Tunnel
  Tunnel --> N8N
  N8N -- "SMTP host mailpit:1025 (no auth/TLS)" --> Mailpit
  N8N -- "signed GET / signed POST<br/>to https://&lt;deployment&gt;.convex.site" --> HTTP
  HTTP --> Convex
  N8N -. "Error Trigger workflow<br/>(emails admin + signed incident)" .-> HTTP
```

### Request flow (browser → Convex → n8n → Mailpit)

1. Clerk issues a session; `ConvexProviderWithClerk` fetches a JWT from Clerk's **`convex`** JWT template. Convex validates it against `CLERK_JWT_ISSUER_DOMAIN`.
2. Every query/mutation resolves the caller from `ctx.auth.getUserIdentity()` and looks up `users.by_clerkId`. IDs, roles, emails and names from the client are never trusted.
3. A borrow request transition (create / approve / decline / return) patches the loan, appends `statusHistory`, and inserts an `automationEvents` row in the **same mutation**. The scheduler then runs `automation.dispatchEvent`.
4. `dispatchEvent` builds the minimal payload, signs it and POSTs it to the public tunnel URL. Because Convex cloud functions cannot reach `localhost:5678`, the tunnel forwards to the local n8n container.
5. n8n's **Request Notifications** workflow verifies the HMAC and timestamp in a Code node, rejects with `401` otherwise, routes recipients and sends plain-text emails through Mailpit. It responds `200` only after sending, so delivery failures make Convex retry.
6. `dispatchEvent` records the attempt: `sent` on success, or `pending` with `lastError` and a scheduled retry on failure. After 5 failed attempts the event becomes `failed` and is visible in **Admin → Automation**.

### Overdue reminder flow (n8n → Convex → Mailpit → Convex)

1. Schedule Trigger fires daily at 09:00 UTC (or a human clicks *Execute workflow* / uses the Manual Trigger).
2. A Code node signs an **empty-body GET**: `HMAC(secret, "${timestamp}.")`.
3. Convex verifies the signature, then returns approved loans with `endDate < today (UTC)` that have no reminder event for today — fields: `requestId`, `toolName`, `borrowerName`, `borrowerEmail`, `endDate` only.
4. n8n computes `reminderKey = ${requestId}:${endDate}:${YYYY-MM-DD}`, sends the reminder, then signs and POSTs the write-back.
5. Convex validates the key shape, that it matches the loan and the current UTC day (±1 day for midnight crossings), then inserts an `overdue_reminder` event. A duplicate hits the unique `by_idempotencyKey` index and returns `deduplicated: true`.

### Error flow

Both main workflows reference **LendLoop – Error Handler** via `settings.errorWorkflow`. On failure its Error Trigger builds an incident, emails `LENDLOOP_ADMIN_EMAIL`, and POSTs the signed incident to Convex. The Error Handler is not attached to itself, so a failure while reporting cannot loop.

### Signing scheme (identical on both sides)

```
canonicalBody = body === "" ? "" : canonicalJson(JSON.parse(body))
canonicalJson = recursively sorted object keys, arrays in order, undefined keys dropped, no whitespace
signingString = `${timestamp}.${canonicalBody}`            // timestamp = Unix seconds, string
signature     = lowercase hex HMAC-SHA256(secret, signingString)
headers       = x-lendloop-timestamp, x-lendloop-signature
```

- Convex side: `shared/signing.ts` (Web Crypto + explicit constant-time byte comparison). Used by the outbox action and `convex/http.ts`.
- n8n side: the same functions embedded in Code nodes between `// <lendloop-signing>` markers (n8n cannot import local modules). `tests/unit/signing.test.ts` extracts those blocks from all three workflow JSONs, executes them, and asserts byte-for-byte parity for canonical JSON, signatures, verification, stale-timestamp handling and empty-body GETs.
- Missing headers, malformed signatures, timestamps more than 5 minutes (`300 s`) from now, or mismatches all return `401 {"error":"unauthorized","reason":...}` **before any state is read or written**. Invalid JSON bodies are rejected as unauthorized as well.

### Outbox event types and idempotency keys

| `eventType` | `idempotencyKey` | Created by | Initial status |
| --- | --- | --- | --- |
| `request_notification` | `request:{requestId}:{pending\|approved\|declined\|returned}` | Loan mutations via `enqueueRequestNotification` | `pending` |
| `overdue_reminder` | `{requestId}:{endDate}:{YYYY-MM-DD}` | Signed `POST /automation/reminders` | `sent` |
| `workflow_incident` | `incident:{workflowName}:{executionId}` | Signed `POST /automation/incidents` (n8n Error Handler) | `failed` |

The `automationEvents.by_idempotencyKey` index is the single uniqueness mechanism for all three.

### Illustrations

The UI uses a set of eight hand-drawn ink spot illustrations generated with Google's Nano Banana (Gemini image model): ink linework with hatching, deep forest green `#0f6b4f` fills, small burnt-orange `#c2410c` accents, and a **transparent background** (the paper cutout is removed, interior whites stay opaque). They are committed in `public/illustrations/` as PNGs (1400×1400, ≈7 MB total), registered in `src/lib/illustration-manifest.ts`, and rendered borderless directly on the page — large in the public hero, the “How it works” cards, the admin header and the auth/empty states.

- **Prompt pack:** [`docs/illustrations-prompts.md`](docs/illustrations-prompts.md) — one style prefix plus eight subject prompts, palette table, output settings and placement map (kept for regenerating or adding artwork).
- **Add or replace artwork:** save files to [`public/illustrations/`](public/illustrations/README.md) using the names below (transparent PNG/WebP preferred; the app places them without any frame or tile background), then run `npm run illustrations:sync` to regenerate the manifest. `<Illustration />` renders each file and falls back to the previous icon / loop-card UI for any asset that is missing.

| Asset | Public page | Authenticated / admin |
| --- | --- | --- |
| `hero-neighbours` | Hero tile with floating reminder + Trusted Lender chips | — |
| `step-list` | “How it works” card 1; empty category filter | Category filter with no matches |
| `step-request` | “How it works” card 2 | — |
| `step-return` | “How it works” card 3 | Admin → Automation “Nothing needs attention” |
| `empty-toolbox` | Empty public board | Empty Browse tools and My listings |
| `request-inbox` | — | Empty My requests, Incoming requests, automation log |
| `admin-workbench` | — | Admin console header, “Admins only”, empty admin panels |
| `signin-spot` | Sign-in and sign-up pages | — |

---

## Data model

`convex/schema.ts`:

| Table | Fields | Indexes |
| --- | --- | --- |
| `users` | `clerkId`, `email`, `name`, `role` (`user` \| `admin`), `trustedLender`, `createdAt`, `updatedAt` | `by_clerkId`, `by_email` |
| `tools` | `ownerId`, `name`, `category` (8 fixed categories), `condition` (5 fixed conditions), `description`, `createdAt`, `updatedAt`, `deletedAt?`, `deletedBy?` | `by_owner`, `by_category` |
| `borrowRequests` | `toolId`, `ownerId`, `borrowerId`, `startDate`, `endDate` (`YYYY-MM-DD`), `status` (`pending` \| `approved` \| `declined` \| `returned`), `statusHistory[]`, `createdAt`, `updatedAt`, `decidedAt?`, `returnedAt?` | `by_tool`, `by_tool_status`, `by_owner`, `by_owner_status`, `by_borrower`, `by_status`, `by_status_endDate` |
| `automationEvents` | `eventType`, `requestId?`, `idempotencyKey`, `status` (`pending` \| `sent` \| `failed`), `attempts`, `lastError?`, `requestStatus?`, `channel`, `createdAt`, `updatedAt`, `sentAt?` | `by_idempotencyKey`, `by_request`, `by_status`, `by_eventType`, `by_createdAt` |

Notable choices:

- **Dates are date-only strings** (`YYYY-MM-DD`) so range comparisons and idempotency keys are timezone-unambiguous; “today” is always UTC.
- **Availability is derived**, not stored: a tool is unavailable while an approved (not yet returned) loan exists for it. Returning the loan instantly restores availability everywhere.
- **Soft delete** keeps loan history and timelines readable after a listing is removed; removed listings disappear from every listing query and reject new requests.
- **Status history** (`statusHistory`) records each transition with timestamp, actor and optional note (e.g. “Listing removed by admin”).

---

## Local setup

### Prerequisites

- **Node.js 24** (≥ 22 required by the tooling) and npm
- **Docker Desktop** (or Docker Engine with Compose v2)
- A **Convex** account (`npx convex dev` logs in through the browser)
- A **Clerk** application (free dev instance is enough)
- A tunneling tool: **cloudflared** recommended (`winget install Cloudflare.cloudflared`), with SSH (`serveo.net`) as a fallback
- GitHub CLI optional (for pushing)

### 1. Install dependencies

```bash
npm install
```

### 2. Configure Clerk

1. Create a Clerk application (or run `npx clerk@latest init` in the repo for a claimable accountless dev instance) with **email + password** sign-in enabled.
2. Create a **JWT template** named `convex` (Dashboard → JWT templates → New) with these claims — shortcodes must **not** contain spaces inside the braces:

   ```json
   {
     "aud": "convex",
     "email": "{{user.primary_email_address}}",
     "name": "{{user.full_name}}",
     "email_verified": "{{user.email_verified}}"
   }
   ```

   `email_verified` is used by `users.ensureUser` so admin bootstrap only trusts verified emails.

3. Put the keys and redirect settings in `.env.local` (see [Environment variables](#environment-variables)). `NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL=/dashboard` is included so the landing-page CTA always lands on the dashboard after sign-in.

### 3. Create the Convex dev deployment

```bash
npx convex dev --once
```

On first run this logs in via browser/device code, creates a project, pushes the schema/functions, and writes `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CONVEX_SITE_URL` to `.env.local`. During development use `npx convex dev` in its own terminal for watch-mode pushes and logs.

Set the deployment environment variables (values live only on Convex and in your local `.env`):

```bash
# Clerk Frontend API URL — the issuer of the "convex" JWT template
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://your-instance.clerk.accounts.dev

# Comma-separated verified emails that become admins in users.ensureUser
npx convex env set LENDLOOP_ADMIN_EMAILS "you@example.com,lendloop.admin+clerk_test@example.com"

# Shared HMAC secret (same value in .env for Docker Compose)
npx convex env set LENDLOOP_WEBHOOK_SECRET "<output of: openssl rand -hex 32>"

# Public tunnel URL + webhook path (update whenever the tunnel URL changes)
npx convex env set LENDLOOP_N8N_WEBHOOK_URL "https://<tunnel-host>/webhook/lendloop/request-notification"
```

> The current demo deployment is `avid-barracuda-659` (`https://avid-barracuda-659.convex.cloud`, HTTP actions at `https://avid-barracuda-659.convex.site`) with Clerk issuer `https://helping-rodent-9127.clerk.accounts.dev`. These URLs are not secrets; keys are not in this repo.

### 4. Start n8n and Mailpit

Create `.env` in the repo root (gitignored) from section 3 of `.env.example`:

```dotenv
LENDLOOP_WEBHOOK_SECRET=<same value as the Convex variable>
LENDLOOP_CONVEX_SITE_URL=https://<deployment>.convex.site
LENDLOOP_ADMIN_EMAIL=you@example.com
N8N_WEBHOOK_URL=http://localhost:5678/
N8N_ENCRYPTION_KEY=<output of: openssl rand -hex 32>
N8N_VERSION=2.50.18
```

```bash
docker compose up -d
```

- Mailpit UI: <http://localhost:8025> (SMTP on `localhost:1025`; the n8n container reaches it as `mailpit:1025`).
- n8n UI: <http://localhost:5678>. On first launch create the local owner account in the browser (it stays in the `n8n_data` volume).
- In n8n: **Settings → n8n API → Create API key**, and add `N8N_API_KEY=...` to `.env`. This is used only by the import script and the verification tests.

### 5. Import and activate the workflows

```bash
node scripts/setup-n8n.mjs
```

The script creates (or reuses) the **LendLoop Mailpit SMTP** credential (`host=mailpit`, `port=1025`, `secure=false`, `disableStartTls=true`, no user/password), imports `n8n/error-handler.json`, `n8n/request-notification.json` and `n8n/overdue-reminders.json`, attaches the SMTP credential and the Error Handler workflow, and activates all three.

<details>
<summary>Manual import via the n8n UI (alternative)</summary>

1. **Workflows → Add workflow → Import from File…** for each of the three JSON files.
2. Open the Error Handler once so it exists, then for both main workflows open **⋯ → Settings → Error Workflow → LendLoop – Error Handler**.
3. In the email nodes, create/select an SMTP credential: host `mailpit`, port `1025`, SSL/TLS off, disable STARTTLS on, user/password empty.
4. Activate/publish **Request Notifications** and **Overdue Reminders** (and the Error Handler).
5. Ensure the n8n container has `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and the `LENDLOOP_*` variables (already set in `docker-compose.yml`; they are read as `$env.*` at runtime and never stored in workflow JSON).

</details>

### 6. Expose n8n to Convex with a tunnel

Convex cloud functions cannot call `http://localhost:5678`, so expose the local n8n over HTTPS:

```bash
cloudflared tunnel --url http://localhost:5678 --no-autoupdate
# copy the printed https://<random>.trycloudflare.com URL
```

If a cloudflared quick tunnel is not resolving (Cloudflare had a DNS publication incident in December 2026 where fresh quick-tunnel hostnames returned NXDOMAIN even though they registered), any HTTPS tunnel to port 5678 works. Two no-account fallbacks:

```bash
# Pinggy (free 60-minute tunnels; used for the recorded verification run)
ssh -o ServerAliveInterval=20 -p 443 -R0:localhost:5678 a.pinggy.io
# prints e.g. https://<id>.run.pinggy-free.link

# Serveo
ssh -o ServerAliveInterval=20 -R 80:localhost:5678 serveo.net
# prints e.g. https://<id>.serveousercontent.com
```

Then point Convex at the tunnel:

```bash
npx convex env set LENDLOOP_N8N_WEBHOOK_URL "https://<tunnel-host>/webhook/lendloop/request-notification"
```

Verify from the public internet before testing:

```bash
curl -i https://<tunnel-host>/healthz      # 200 from n8n
```

> **Tunnel URLs change on every restart** (cloudflared quick tunnels, Pinggy and Serveo alike). Re-run the `npx convex env set LENDLOOP_N8N_WEBHOOK_URL ...` command after restarting the tunnel — nothing else needs changing. n8n calls Convex through the public `https://<deployment>.convex.site` URL, so no second tunnel is needed.

### 7. Create test users and bootstrap admins

```bash
node scripts/create-test-users.mjs
```

This creates (or reuses) three Clerk users with `+clerk_test@example.com` addresses — `admin`, `owner`, `borrower` — and writes their generated passwords to the gitignored `.local/test-accounts.json`. Clerk accepts the fixed verification code **424242** for these addresses. The admin email must be in `LENDLOOP_ADMIN_EMAILS` (the defaults already match).

**Admin bootstrap**: there is no admin mutation. Any signed-in user whose verified Clerk email matches `LENDLOOP_ADMIN_EMAILS` becomes `admin` the next time the dashboard calls `users.ensureUser` (on every dashboard load). Remove the email from the variable and reload to demote. Normal accounts always resolve to `user`.

### 8. Run the app

```bash
npm run dev
```

Open <http://localhost:3000>. Sign in with one of the test accounts (Clerk may ask for an email verification code on a new device — enter `424242` for `+clerk_test` addresses).

### 9. Optional: seed an overdue loan and run the reminder workflow

```bash
npx convex run testSupport:seedOverdueLoan '{
  "ownerClerkId": "seed-overdue-owner",
  "ownerEmail": "seed.owner@example.com",
  "ownerName": "Sage Seed",
  "borrowerClerkId": "seed-overdue-borrower",
  "borrowerEmail": "seed.borrower@example.com",
  "borrowerName": "Sam Seed",
  "toolName": "Two-Person Camping Tent",
  "category": "camping",
  "condition": "good",
  "description": "Lightweight three-season tent for two, includes footprint and all stakes.",
  "startDate": "2026-12-17",
  "endDate": "2026-12-19"
}'
```

`testSupport:seedOverdueLoan` and `testSupport:resetLocalDemoData` are **internal mutations**: unreachable from browsers/mobile clients, runnable only with the Convex CLI/admin key. Use past dates for `endDate`.

Run the workflow immediately (the workflow also runs by itself every day at 09:00 UTC):

```bash
# either click "Execute workflow" in the n8n UI (Manual Trigger),
# or from a terminal while n8n is running:
docker compose exec -T -e N8N_RUNNERS_BROKER_PORT=5699 n8n n8n execute --id <overdue-workflow-id>
```

Emails appear in Mailpit at <http://localhost:8025>; the reminder event appears in the borrower’s request timeline and in **Admin → Automation**.

### 10. Optional: replace or add spot illustrations

The eight illustrations are already included in `public/illustrations/` (transparent-background PNGs) and synced into the manifest. To regenerate or extend the set, use the prompt pack in [`docs/illustrations-prompts.md`](docs/illustrations-prompts.md), save the files into `public/illustrations/` with the listed base names, and run:

```bash
npm run illustrations:sync
```

The app switches to the new artwork automatically; re-run `npm run test:e2e` to refresh the screenshots in `docs/screenshots/`.

---

## Environment variables

| Variable | Where it lives | Secret? | Purpose / example |
| --- | --- | :---: | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | no | Clerk publishable key (`pk_test_…`) |
| `CLERK_SECRET_KEY` | `.env.local` | **yes** | Clerk secret key (`sk_test_…`), used by Next server + `scripts/create-test-users.mjs` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `.env.local` | no | `/sign-in`, `/sign-up` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | `.env.local` | no | `/dashboard` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FORCE_REDIRECT_URL` | `.env.local` | no | `/dashboard` (ensures the landing CTA lands on the dashboard) |
| `CONVEX_DEPLOYMENT` | `.env.local` | no | Dev deployment selector written by `npx convex dev` |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` | no | `https://<deployment>.convex.cloud` (client WebSocket/HTTP API) |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local` | no | `https://<deployment>.convex.site` (HTTP actions) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex deployment env | no | Clerk Frontend API URL, e.g. `https://helping-rodent-9127.clerk.accounts.dev`; used by `convex/auth.config.ts` |
| `LENDLOOP_ADMIN_EMAILS` | Convex deployment env | no | Comma-separated allow-list for admin bootstrap |
| `LENDLOOP_WEBHOOK_SECRET` | Convex deployment env **and** `.env` | **yes** | Shared HMAC-SHA256 secret, 64 hex chars (`openssl rand -hex 32`) |
| `LENDLOOP_N8N_WEBHOOK_URL` | Convex deployment env | no | `https://<tunnel-host>/webhook/lendloop/request-notification`; update when the tunnel restarts |
| `LENDLOOP_WEBHOOK_SECRET` | `.env` (Docker Compose → n8n container env) | **yes** | Same secret, read by n8n Code nodes via `$env.LENDLOOP_WEBHOOK_SECRET` |
| `LENDLOOP_CONVEX_SITE_URL` | `.env` (n8n) | no | n8n calls `…/automation/overdue-loans`, `/automation/reminders`, `/automation/incidents` |
| `LENDLOOP_ADMIN_EMAIL` | `.env` (n8n) | no | Recipient of Error Handler emails |
| `N8N_WEBHOOK_URL` | `.env` (n8n) | no | Base URL n8n registers webhooks under (`http://localhost:5678/`; the tunnel forwards to it) |
| `N8N_ENCRYPTION_KEY` | `.env` (n8n) | **yes** | Encrypts n8n credentials in the `n8n_data` volume |
| `N8N_VERSION` | `.env` (compose interpolation) | no | Pinned n8n image tag (default `2.50.18`) |
| `N8N_API_KEY` | `.env` (scripts/tests only, not passed to containers) | **yes** | n8n public API key for `scripts/setup-n8n.mjs` and tests |
| `N8N_SMTP_HOST`, `N8N_SMTP_PORT`, `N8N_BASE_URL` | optional environment overrides for the script | no | Defaults: `mailpit`, `1025`, `http://localhost:5678` |
| `E2E_BASE_URL`, `E2E_MAILPIT_URL`, `E2E_N8N_URL` | optional environment overrides for Playwright | no | Default to localhost URLs |
| `TEST_ADMIN_EMAIL`, `TEST_OWNER_EMAIL`, `TEST_BORROWER_EMAIL` | optional env for `scripts/create-test-users.mjs` | no | Override the synthetic test addresses |

Test-account passwords live only in `.local/test-accounts.json` (gitignored). `.env.example` documents every variable with placeholders and **no real values**; `.gitignore` excludes `.env*` (except `.env.example`), `.clerk/`, `.convex/`, `.local/`, `.next/`, `node_modules/` and test artifacts.

---

## Security and data minimization

**Authentication & authorization**

- Every Convex query/mutation resolves the caller through `ctx.auth.getUserIdentity()` (verified Clerk JWT). `requireUser` looks up `users.by_clerkId`; `requireAdmin` checks `role === "admin"`; `requireOwner` guards owner-only mutations. No function accepts `role`, `ownerId`, `borrowerId` or `userId` from the client; Convex argument validators reject unexpected fields (tested).
- `users.ensureUser` takes no arguments. It derives email, name and role from the verified token and `LENDLOOP_ADMIN_EMAILS`; there is no role-setter mutation or admin UI for roles.
- Route protection is layered: `proxy.ts` (`clerkMiddleware`) redirects unauthenticated `/dashboard/*` requests early, the dashboard Server Component layout calls `await auth()` and redirects, the client renders behind `<Authenticated>`, and Convex independently rejects unauthenticated calls (`UNAUTHENTICATED`).
- Public visibility is an explicit projection: `tools.listPublic` returns **only `{ name, category }`** for tools without an approved loan — no document ids, owner ids/names/emails, descriptions, conditions or counts.
- Admin bootstrap checks both the allow-list and the verified email claim: `ensureUser` grants `admin` only when the verified Clerk email is in `LENDLOOP_ADMIN_EMAILS` and the JWT's `email_verified` claim is not `false` (the `convex` template includes `"email_verified": "{{user.email_verified}}"`).

**Request signing (both directions)**

- Canonical JSON recursively sorts object keys, keeps array order, drops `undefined` keys and emits no whitespace. GET requests sign an empty body (`${timestamp}.`).
- HMAC-SHA256 hex digest, timestamp is Unix **seconds**, window **±300 s**; comparison is constant-time (XOR loop on the Convex side, `crypto.timingSafeEqual` in n8n).
- Verification happens before any state is read or written; failures return `401 {"error":"unauthorized","reason":"missing_headers" | "stale_timestamp" | "invalid_signature"}` with no detail leakage. Wrong HTTP methods return `405`.
- The n8n Code node embedded in each workflow is kept in lock-step with `shared/signing.ts` by a parity unit test; a unit test also asserts workflow JSONs contain no literal secret values or tunnel URLs.
- Replay protection: the 5-minute window limits replays; within the window, idempotency keys make duplicate valid requests harmless (reminders/incidents dedupe, request notifications are keyed per transition, and only pending events are ever dispatched).

**Secrets handling**

- Secrets exist only in `.env.local`/`.env` (gitignored), the Convex deployment env, the n8n container env and n8n's encrypted credential store. Workflow JSON reads `$env.*` at runtime.
- `LENDLOOP_WEBHOOK_SECRET` is a 256-bit random hex string shared only between Convex and n8n. It is never logged; `lastError` messages are generic (“Notification workflow responded with HTTP 502”).
- Screenshots, README and committed tests contain no secret values, API keys, tunnel URLs or passwords. Test passwords are generated locally into `.local/test-accounts.json`.

**Data minimization**

- Public tools: name + category only.
- Outbound notification payload: `eventId`, `eventType`, `requestId`, `toolName`, `category`, `status`, `borrower {email, name}`, `owner {email, name}` — the minimum n8n needs to address the email without calling back into Convex.
- Overdue GET response: `requestId`, `toolName`, `borrowerName`, `borrowerEmail`, `endDate` — no owner data, no descriptions.
- Reminder write-back body: `requestId`, `endDate`, `reminderKey` only.
- Logs: Convex/system logs carry only ids and generic error strings; the app never logs emails, tokens or payloads. `lastError` is single-line and truncated to 240 chars.
- Admin-only views expose member emails and automation errors; regular users see only activity on their own requests (status, attempts, timestamps — not `lastError`).

**Other OWASP basics**

- Input validation on both client and server (lengths, enums, calendar dates, range length, state transitions), structured `ConvexError` payloads, React escaping everywhere (no `dangerouslySetInnerHTML`), soft deletes keep referential integrity, actions read the webhook URL only from server env (no user-controlled URLs → no SSRF), email content is plain text.
- Not implemented and called out under limitations: rate limiting/abuse throttling, custom security headers (CSP/HSTS), and multi-factor step-up for admin actions.

---

## Reliability and error handling

- **Transactional outbox**: the loan mutation and the `automationEvents` row are written atomically; if the action fails or the process crashes, the pending row remains and the scheduled retry continues. Notifications are never silently lost.
- **Retries with backoff**: `dispatchEvent` attempts up to **5** times (immediate, then 5 s, 10 s, 20 s, 40 s; capped at 120 s). Each attempt has a 10 s timeout via `AbortController`. Success → `sent` + `sentAt`; failure → `pending` with sanitized `lastError`; exhausted → `failed`. Missing configuration fails fast without pointless retries.
- **At-least-once delivery**: if the n8n workflow sends an email and then fails before responding, Convex retries the event (e.g. an observed real failure: the tunnel returned 502, attempts incremented to 3, then 5, and the event became `failed` with `lastError: "Notification workflow responded with HTTP 502"`). Admin visibility makes this explicit.
- **n8n retries**: email nodes retry 3× with 2 s spacing; HTTP Request nodes retry 3× with 5 s spacing; the notification webhook responds only after emails are accepted, so n8n failures propagate to the Convex outbox.
- **Idempotent reminder write-back**: Convex excludes loans already reminded today and rejects duplicate `reminderKey` inserts; re-running the workflow sends nothing new, and a duplicate POST returns `deduplicated: true`. Tested by running the workflow twice and by direct duplicate POST.
- **Error workflow**: `LendLoop – Error Handler` is wired as `errorWorkflow` on both main workflows; it emails the admin and records a `workflow_incident` event in Convex (visible under Admin → Automation → Failed). It is not attached to itself.
- **UI resilience**: loading skeletons, empty states, error boundaries with retry, inline field errors, toasts for success/failure, connection banner while the Convex socket reconnects, disabled buttons while requests are in flight.
- **Admin observability**: sent / pending / failed counters, attempt counts, timestamps, idempotency key and `lastError` for every event.

---

## Testing and verification

### Commands

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint (0 errors, 0 warnings)
npm run test:unit   # vitest run — tests/unit
npm run build       # next build
npm run test:e2e    # playwright test — tests/e2e (needs the local stack running)
```

### Latest results (recorded on 22 Dec 2026)

| Check | Result |
| --- | --- |
| `npm run typecheck` | ✅ passed |
| `npm run lint` | ✅ passed (0 errors, 0 warnings) |
| `npm run test:unit` | ✅ **41 / 41** passed (2 files) |
| `npm run build` | ✅ passed — Next.js 16.5.3, static public page + dynamic dashboard routes |
| Playwright `tests/e2e/automation.spec.ts` | ✅ **5 / 5** passed (≈ 1 min) |
| Playwright `tests/e2e/lendloop.spec.ts` | ✅ **11 / 11** passed (≈ 1 min) — 16 e2e tests total |

The final e2e run used the real Convex dev deployment, the Clerk dev instance with three real signed-in users, Dockerized n8n 2.50.18 + Mailpit, and a public HTTPS tunnel (Pinggy, chosen after cloudflared quick tunnels, localhost.run and Serveo proved unstable — see [Known limitations](#known-limitations)) for Convex → n8n.

### Unit tests

`tests/unit/signing.test.ts`
- `canonicalJson`: recursive key sorting, arrays, nested objects, scalars/escapes, dropping `undefined`, independence from insertion order.
- HMAC-SHA256 matches an independent Node `crypto` implementation; 64-char lowercase hex.
- `verifyRequestSignature`: valid POST and empty-body GET accepted; tampered body, wrong secret, changed timestamp, stale timestamp (boundary 300 s accepted, 301 s rejected), missing headers and malformed signatures rejected with the right reason.
- **n8n parity**: extracts the `<lendloop-signing>` block from all four signing Code nodes in the three workflow JSONs and asserts identical canonical JSON, signature verification, stale handling, key-order independence and empty-body GET behaviour. Also asserts no literal secrets, tunnel URLs or API keys are embedded in the workflow files.

`tests/unit/policy.test.ts`
- Tool permissions (owner / other / admin): edit strictly owner, delete owner-or-admin, self-borrow forbidden, admin cannot edit.
- Request permissions: decide only by lender on pending; mark returned only by lender on approved; view only by parties or admin; platform-wide views and trust management admin-only.
- Admin allow-list parsing and `roleForEmail` (including near-matches like `admin@example.com.evil`).
- Date ranges and overlaps (inclusive boundaries, adjacency, containment), `validateLoanRange` (reversed, invalid calendar dates, past start, 90-day limit, max accepted, 91 rejected), reminder-key build/parse/run-date window, tool input validation, error sanitization.

### Playwright e2e

`tests/e2e/automation.spec.ts` (5 tests)
1. All three workflows imported, active, and both main workflows wired to the Error Handler (which does not point to itself).
2. Missing / invalid / stale / tampered HMAC on `GET /automation/overdue-loans` and `POST /automation/reminders` → `401`, including tampering after signing.
3. Valid signed GET returns the seeded overdue loan with **exactly** the five allowed keys and no owner data, descriptions or error fields.
4. Overdue workflow sends exactly one reminder email to the borrower (Mailpit), records exactly one `overdue_reminder` event with the deterministic key, a duplicate signed POST returns `deduplicated: true`, a second workflow run sends no additional email and leaves one event, and the loan disappears from today’s overdue list.
5. With Mailpit stopped, a signed notification webhook fails after n8n retries (`500`), the Error Handler records a `workflow_incident` in Convex within 30 s, the admin failure email arrives in Mailpit once it is back, and the admin “needs attention” query exposes the failure.

`tests/e2e/lendloop.spec.ts` (11 serial steps)
1. Signed-in identities and navigation reflect server-derived roles (only the admin sees the Admin link).
2. Owner: empty state → validation errors on empty submit → create tool → edit condition/description → create second tool → screenshots.
3. Public landing page unauthenticated: tagline, Clerk CTA → `/sign-in`, live list shows only the two available tools, hidden unavailable tent, no names/emails/descriptions/conditions anywhere on the page or in the raw `tools:listPublic` projection (exactly `name` + `category`); the single Clerk card is measured to be horizontally centred on both sign-in and sign-up (±1.5 px); desktop + mobile screenshots.
4. Unauthenticated `/dashboard` → redirect to sign-in with no dashboard markup; raw HTTP request returns a redirect; `tools:listAll`, `borrowRequests:listMineAsBorrower`, `listIncoming`, `tools:create`, `users:ensureUser` all reject `UNAUTHENTICATED`; `users:current` returns `null`.
5. RBAC: borrower cannot edit/remove the owner’s listing; admin can’t edit it either; forged `ownerId`/`role` arguments are rejected by argument validation and role stays `user`; borrower cannot read all loans, members or automation events, or call `setTrustedLender`; admin cannot self-grant Trusted Lender.
6. Borrower browses tools (3 cards with availability), sees the invalid-date state disabled, opens request modal for days +1…+3, sends request → toast, button becomes “Request pending”, two emails captured in Mailpit (owner + borrower), timeline shows “Request notification sent”.
7. Admin (as a neighbour) requests overlapping days +2…+4; duplicate overlapping pending rejected (`CONFLICT`); owner sees both pending requests; approves the borrower’s → borrower’s open page updates live to `Approved` (no reload) and approval email reaches only the borrower; approving the overlapping request shows the conflict error, keeps it `Pending`, and the direct overlapping create is rejected (`DATE_CONFLICT`); owner declines it → admin sees `Declined` live + decline email; lender-only RBAC rejections for borrower/admin/anonymous; date validation rejections (past, reversed, > 90 days, own tool); approved loan makes the tool unavailable in browse and hides it from the public list.
8. Owner marks the loan returned → borrower’s open page updates live to `Returned` with timestamp, “Return confirmation sent”, return emails to owner + borrower, tool becomes available again and reappears on the public board; double-return rejected (`CONFLICT`).
9. Admin console: all-loans table shows returned + declined loans and the seeded tent; admin removes the second listing (disappears from owner listings and browse); admin grants Trusted Lender → badge appears in the owner’s row, sidebar and on the borrower’s tool card; borrower visiting `/dashboard/admin` sees only “Admins only” with no tabs, tables or action buttons.
10. Request timeline shows all three sent events; a signed incident POST appears under Admin → Automation as `Failed` with its error and the “Needs attention” filter shows only it; Mailpit UI screenshot and the full subject/recipient list assertions; mobile dashboard screenshot.
11. Sign out: a signed-in session clicks the visible **Sign out** button in the sidebar, lands back on the public landing page with the Clerk CTA visible, and can no longer open `/dashboard` (redirected to `/sign-in`).

**Reproducing e2e locally**: complete [Local setup](#local-setup) (including test users and the tunnel), keep `npm run dev` running on port 3000, then `npm run test:e2e`. The suite resets the Convex tables via the CLI-only `testSupport:resetLocalDemoData`, seeds its own overdue loan, clears Mailpit, signs in through the real Clerk UI (reusing cached sessions in `.local/storage/` on later runs), and writes screenshots to `docs/screenshots/`.

**Manual checks already covered by the suite**: invalid/tampered/stale HMAC → 401 (both directions), overdue idempotency across two runs, failure triggers the Error Handler, real captured emails in Mailpit, realtime badge updates without reload, and server-side RBAC rejections using real Clerk session tokens via `ConvexHttpClient`.

---

## Requirements traceability (interview crib sheet)

| Evaluation focus | Where it lives | Evidence to point at |
| --- | --- | --- |
| **1. Server-side RBAC** — admin vs user, ownership in every function, no trust in client ids/roles, deterministic admin bootstrap | `convex/lib/auth.ts` (`requireUser`, `requireAdmin`, `requireOwner`), `convex/lib/policy.ts` (pure rules), `convex/users.ts` (`ensureUser` derives role from verified email + `LENDLOOP_ADMIN_EMAILS`; no role setter accepts input), `convex/tools.ts`, `convex/borrowRequests.ts`, `convex/automation.ts` | Unit: `tests/unit/policy.test.ts` (full owner/other/admin matrix). E2E: steps 1, 4, 5, 7, 9 — real Clerk tokens call Convex directly and are rejected (`FORBIDDEN`, `UNAUTHENTICATED`, argument-validation errors for forged `ownerId`/`role`). |
| **2. Two-way HMAC** — canonical JSON both sides, timestamp window, timing-safe compare, reject before acting | `shared/signing.ts` (Convex), `<lendloop-signing>` blocks in all four Code nodes of `n8n/*.json`, `convex/http.ts` (`authenticate` runs before parsing/acting), `convex/automation.ts` (`dispatchEvent`) | Unit: canonicalisation vectors, HMAC equals Node `crypto`, ±300 s boundary, tamper/wrong-secret/malformed cases, **n8n parity test** executing the embedded JS. E2E automation tests 2–3: 401 for missing/bad/stale/tampered signatures on GET and POST; valid GET returns the 5-field projection. |
| **3. Idempotency** — deterministic reminder key, reruns/retries never duplicate, duplicate POST returns 200 without insert | `convex/lib/dates.ts` (`buildReminderKey`, `parseReminderKey`), `convex/automation.ts` (`getOverdueLoans` excludes already-reminded-today, `recordReminder` dedupes on `by_idempotencyKey`, `recordIncident` dedupes on `workflow:execution`), `convex/lib/outbox.ts` (`request:{id}:{status}`) | Unit: key build/parse/run-date window. E2E automation test 4: workflow run → 1 email + 1 event; duplicate signed POST → `{ ok: true, deduplicated: true }`; second workflow run → still 1 email + 1 event and the loan disappears from today's overdue list. |
| **4. Reliability** — n8n retries, Convex outbox with attempts/errors, error workflow surfaces failures | `convex/automation.ts` (`dispatchEvent`: 10 s timeout, 5 attempts, 5→40 s backoff, `attempts`/`lastError`/`failed`), `n8n/*.json` (email 3 tries / HTTP 3 tries), `error-handler.json` wired as `errorWorkflow`, Admin → Automation UI | E2E automation test 5: Mailpit stopped → notification fails after retries → `workflow_incident` recorded in Convex + admin failure email → admin “needs attention” query/UI shows it. Earlier live incident (tunnel 502) demonstrated attempts 1→5 and `failed` + `lastError` in the admin log. |
| **5. Data minimisation** — public page name/category only; minimal n8n payloads | `convex/tools.ts` `listPublic` returns exactly `{ name, category }`; `convex/automation.ts` `getEventContext` payload = eventId, eventType, requestId, toolName, category, status, borrower/owner email+name; `getOverdueLoans` = requestId, toolName, borrowerName, borrowerEmail, endDate; write-back = requestId, endDate, reminderKey; admin-only member/automation views | E2E step 3: DOM + raw `tools:listPublic` projection have exactly `name` + `category` and no PII/description/condition/id. E2E automation test 3: overdue projection has exactly the five keys and no owner data. Unit: no literal secrets/tunnel URLs in workflow JSON. |
| **6. Integration trap** — Convex cloud cannot reach `localhost:5678`; tunnel n8n, n8n calls `*.convex.site` directly | `docker-compose.yml`, `README` setup steps 6–7, `LENDLOOP_N8N_WEBHOOK_URL` (tunnel URL), `LENDLOOP_CONVEX_SITE_URL` (direct public Convex HTTP actions) | Live verification in both directions: Convex → tunnel → n8n webhook (emails in Mailpit) and n8n → `https://avid-barracuda-659.convex.site/automation/*` (signed GET/POST). Tunnel restart procedure documented. |
| **7. Secrets hygiene** — env vars/credentials only, nothing in exported workflow JSON or git | `.env.local` / `.env` / `.local` (all gitignored), Convex deployment env, n8n container env + encrypted credential store, `$env.*` references in Code nodes, `.env.example` placeholders only | Unit test asserts no secret values/tunnel URLs/API keys in `n8n/*.json`; repository secret scan (112 candidate files, 0 findings); remote tree contains only `.env.example`; screenshots/README show no keys. |
| **8. Production reasoning** | [What I would change for production](#what-i-would-change-for-production) | Covers managed n8n with Postgres/queue mode, stable named tunnel/webhook URL, transactional email provider, secret manager + rotation, rate limiting/abuse controls, observability/Sentry/alerting, backups, admin management, data retention, scaling Next.js/Convex. |

---

## What I would change for production

- **n8n**: run a managed/HA n8n with Postgres, queue mode and dedicated workers instead of single-container SQLite; export workflows from a versioned source and promote via CI rather than importing into a local instance; store credentials in an external secrets manager; use n8n’s user management/SSO.
- **Webhook exposure**: replace the ephemeral quick tunnel with a stable custom-domain Cloudflare Tunnel (named tunnel with access policies) or a private network link/VPC peering, plus a WAF/rate limit on the webhook path.
- **Email**: use a real transactional provider (Resend/Postmark/SES) with SPF/DKIM/DMARC, bounce handling, per-recipient idempotency keys, and HTML+text templates; move template rendering out of workflow Code nodes.
- **Secrets & rotation**: store `LENDLOOP_WEBHOOK_SECRET`, Clerk and Convex keys in a managed secret store (AWS Secrets Manager, Doppler, 1Password Connect) with rotation; support two active signing secrets for zero-downtime rotation; never rely on developer machines’ `.env` files.
- **Abuse controls**: per-user/per-IP rate limits on mutations and HTTP endpoints (e.g. Convex rate limiter component or Cloudflare), request throttles, CAPTCHA/bot protection on Clerk sign-up, and audit logging for admin actions.
- **Observability**: structured logs with correlation ids (eventId, requestId), Sentry for Next.js/Convex/n8n, alerting on failed outbox events and Error Handler incidents (email is not an alerting system), uptime checks on the tunnel and n8n.
- **Backups & retention**: Convex backups/point-in-time recovery, data-retention policy for automation events and status history, GDPR-style export/delete for user data, archival of old loans.
- **Admin management**: replace the env allow-list with a proper role-management flow (invite + audit trail) and consider Clerk Organizations/roles as the source of truth; add step-up reverification for destructive admin actions.
- **Product hardening**: borrower-initiated cancellation of pending requests, editing requested dates while pending, richer trust signals (completed-loan counts, reviews), image uploads via Convex file storage, timezone-aware “today” for overdue calculations, pagination for large boards, accessibility audit with screen readers.
- **Scaling**: move heavy read models to denormalized aggregates/triggers, add pagination and search indexes, cache public listings, deploy Next.js on Vercel/Cloudflare with Convex production deployment and separate Clerk production instance, and load-test the notification path.

---

## Project structure

```
lendloop/
├─ convex/                     Convex backend (schema, functions, HTTP actions)
│  ├─ schema.ts                users · tools · borrowRequests · automationEvents
│  ├─ auth.config.ts           Clerk JWT issuer (CLERK_JWT_ISSUER_DOMAIN)
│  ├─ users.ts                 ensureUser (role bootstrap), current, listForAdmin, setTrustedLender
│  ├─ tools.ts                 listPublic (safe projection), listAll, listMine, create, update, remove
│  ├─ borrowRequests.ts        create, listMineAsBorrower, listIncoming, listAllLoans, approve, decline, markReturned
│  ├─ automation.ts            outbox dispatch, retries, overdue query, idempotent reminder + incident writes, admin list
│  ├─ http.ts                  /health, /automation/overdue-loans (GET), /automation/reminders (POST), /automation/incidents (POST)
│  ├─ testSupport.ts           internal mutations: seedOverdueLoan, resetLocalDemoData (CLI-only)
│  └─ lib/                     auth, errors, policy, dates, validation, outbox, requestLifecycle, projections
├─ shared/
│  ├─ signing.ts               canonicalJson, HMAC-SHA256 sign/verify, timestamp window
│  └─ categories.ts            categories, conditions and labels shared by UI + backend
├─ src/
│  ├─ proxy.ts                 Clerk middleware (early /dashboard redirect)
│  ├─ app/                     landing page, sign-in/up, dashboard (+ listings, requests, incoming, admin)
│  ├─ components/              dashboard shell, tools modals, request cards, activity timeline, UI primitives
│  └─ lib/                     client error mapping and date formatting
├─ n8n/                        exported workflows (no secrets, $env references only)
│  ├─ request-notification.json
│  ├─ overdue-reminders.json
│  └─ error-handler.json
├─ scripts/
│  ├─ setup-n8n.mjs            import workflows, SMTP credential, error wiring, activation
│  └─ create-test-users.mjs    create +clerk_test users, write .local/test-accounts.json
├─ tests/
│  ├─ unit/                    signing + policy tests (Vitest)
│  └─ e2e/                     automation + full journey (Playwright)
├─ public/illustrations/       Nano Banana illustration drop folder (prompts in docs/illustrations-prompts.md)
├─ docs/
│  ├─ illustrations-prompts.md prompt pack for the hand-drawn spot illustrations
│  └─ screenshots/             screenshots captured by the e2e suite
├─ docker-compose.yml          n8n 2.50.18 + Mailpit v1.35 with persistent volume
├─ .env.example                placeholders and locations for every variable
├─ playwright.config.ts / vitest.config.ts
└─ README.md
```

### npm scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js dev / production build / production server |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (flat config, Next core-web-vitals + TypeScript rules) |
| `npm run test:unit` / `test` | Vitest unit tests |
| `npm run test:e2e` | Playwright e2e (Chrome channel, serial) |
| `npm run setup:n8n` | Import/update workflows into local n8n via its API |
| `npm run illustrations:sync` | Rescan `public/illustrations/` into the illustration manifest |

---

## Known limitations

- **Clerk instance is a development instance** (provisioned accountless and claimable via `npx clerk@latest init`). It enforces dev usage limits and test emails use the `+clerk_test` convention with code `424242`; production would use a paid Clerk instance with a real domain.
- **Tunnel is ephemeral.** Quick-tunnel URLs (cloudflared, Pinggy, Serveo, localhost.run) rotate on restart or expire after a short free window. In December 2026 Cloudflare quick-tunnel DNS publication was broken (hostnames registered but returned NXDOMAIN across 8 fresh attempts), localhost.run throttled heavily after a few minutes, and Serveo returned intermittent 502s — so the final verification run used a Pinggy SSH tunnel (`*.run.pinggy-free.link`, 60-minute lifetime), with the earlier full journey run passing over Serveo. The app only depends on `LENDLOOP_N8N_WEBHOOK_URL`, so switching tunnels is a single env update. For a durable setup use a named Cloudflare Tunnel on your own domain.
- **At-least-once request notifications.** A failure after sending one of two emails but before the `200` response can duplicate that email on retry (the workflow has no per-recipient dedupe store). Overdue reminders are protected by both the pre-filter and the unique key.
- **Overdue “today” is UTC** and the workflow runs at 09:00 UTC; the 09:00 schedule itself was not waited for in tests — the Manual Trigger/CLI path exercises the identical nodes.
- **Mailpit is in-memory**; restarting the container clears captured mail (expected for a local SMTP sink).
- **n8n runs as a single local container** with SQLite and a locally created owner account; the repo does not include n8n’s database or credentials.
- **Pending requests may overlap** by design; the conflict is prevented at approval time (and re-checked when requesting against already-approved loans).
- **No borrower-side cancel** of pending requests and no editing of a pending request’s dates (decline and re-request instead).
- **Admins cannot approve/decline/return other people’s loans**; those actions belong strictly to the tool owner, matching the assignment. Admins can remove listings, view all loans, and manage Trusted Lender badges.
- **Role changes are driven by `LENDLOOP_ADMIN_EMAILS`** and applied when `ensureUser` runs (dashboard load). There is no UI for role management by design.
- **No rate limiting, custom CSP/security headers, or Sentry-style observability** yet — listed in the production-readiness section.

---

Built as a take-home project for **Fluence International**. The application code is original work; the stack is Next.js 16, React 19, Convex 1.52, Clerk 7, n8n 2.50, Mailpit 1.35 and Tailwind CSS 4.
