# Architecture

How the pieces fit together: Next.js (UI), Clerk (auth), Convex (data + backend + realtime), n8n
(automation), Mailpit (local email), and a tunnel so Convex can reach local n8n.

## Diagram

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
  Tunnel["HTTPS tunnel<br/>cloudflared quick tunnel / Pinggy / Serveo"]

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

**Why the tunnel?** Convex runs in the cloud and cannot call `http://localhost:5678`. The tunnel
gives local n8n a public HTTPS URL for the Convex → n8n webhook call. The other direction needs no
tunnel: n8n calls Convex through the already-public `https://<deployment>.convex.site` HTTP
actions.

## Request flow (browser → Convex → n8n → Mailpit)

1. Clerk issues a session; `ConvexProviderWithClerk` fetches a JWT from Clerk's **`convex`** JWT
   template. Convex validates it against `CLERK_JWT_ISSUER_DOMAIN`.
2. Every query/mutation resolves the caller from `ctx.auth.getUserIdentity()` and looks up
   `users.by_clerkId`. IDs, roles, emails and names from the client are never trusted.
3. A borrow request transition (create / approve / decline / return) patches the loan, appends
   `statusHistory`, and inserts an `automationEvents` row in the **same mutation**. The scheduler
   then runs `automation.dispatchEvent`.
4. `dispatchEvent` builds the minimal payload, signs it and POSTs it to the public tunnel URL.
5. n8n's **Request Notifications** workflow verifies the HMAC and timestamp in a Code node, rejects
   with `401` otherwise, routes recipients and sends plain-text emails through Mailpit. It responds
   `200` only after sending, so delivery failures make Convex retry.
6. `dispatchEvent` records the attempt: `sent` on success, or `pending` with `lastError` and a
   scheduled retry on failure. After 5 failed attempts the event becomes `failed` and is visible in
   **Admin → Automation**.

### Notification recipients

| Request status | Who gets an email |
| --- | --- |
| `pending` (new request) | lender (action needed) + borrower (receipt) |
| `approved` | borrower |
| `declined` | borrower |
| `returned` | lender (tool is back) + borrower (thanks) |

## Overdue reminder flow (n8n → Convex → Mailpit → Convex)

1. Schedule Trigger fires daily at 09:00 UTC (or a human clicks *Execute workflow* / uses the Manual
   Trigger / CLI).
2. A Code node signs an **empty-body GET**: `HMAC(secret, "${timestamp}.")`.
3. Convex verifies the signature, then returns approved loans with `endDate < today (UTC)` that have
   no reminder event for today — fields: `requestId`, `toolName`, `borrowerName`, `borrowerEmail`,
   `endDate` only.
4. n8n computes `reminderKey = ${requestId}:${endDate}:${YYYY-MM-DD}`, sends the reminder, then signs
   and POSTs the write-back `{ requestId, endDate, reminderKey }`.
5. Convex validates the key shape, that it matches the loan and the current UTC day (±1 day for
   midnight crossings), then inserts an `overdue_reminder` event. A duplicate hits the unique
   `by_idempotencyKey` index and returns `deduplicated: true`.

## Error flow

Both main workflows reference **LendLoop – Error Handler** via `settings.errorWorkflow`. On failure
its Error Trigger builds an incident, emails `LENDLOOP_ADMIN_EMAIL`, and POSTs the signed incident
to `/automation/incidents`. The Error Handler is not attached to itself, so a failure while
reporting cannot loop.

## Signing scheme (identical on both sides)

```
canonicalBody = body === "" ? "" : canonicalJson(JSON.parse(body))
canonicalJson = recursively sorted object keys, arrays in order, undefined keys dropped, no whitespace
signingString = `${timestamp}.${canonicalBody}`            // timestamp = Unix seconds, string
signature     = lowercase hex HMAC-SHA256(secret, signingString)
headers       = x-lendloop-timestamp, x-lendloop-signature
```

- Convex side: `shared/signing.ts` (Web Crypto + explicit constant-time byte comparison). Used by
  the outbox action and `convex/http.ts`.
- n8n side: the same functions embedded in Code nodes between `// <lendloop-signing>` markers (n8n
  cannot import local modules). `tests/unit/signing.test.ts` extracts those blocks from all three
  workflow JSONs, executes them, and asserts byte-for-byte parity for canonical JSON, signatures,
  verification, stale-timestamp handling and empty-body GETs.
- Missing headers, malformed signatures, timestamps more than 5 minutes (`300 s`) from now, or
  mismatches all return `401 {"error":"unauthorized","reason":...}` **before any state is read or
  written**. Invalid JSON bodies are rejected as unauthorized as well.
- `GET /automation/overdue-loans` signs the empty string, i.e. the string `${timestamp}.`.

## Outbox event types and idempotency keys

| `eventType` | `idempotencyKey` | Created by | Initial status |
| --- | --- | --- | --- |
| `request_notification` | `request:{requestId}:{pending\|approved\|declined\|returned}` | Loan mutations via `enqueueRequestNotification` | `pending` |
| `overdue_reminder` | `{requestId}:{endDate}:{YYYY-MM-DD}` | Signed `POST /automation/reminders` | `sent` |
| `workflow_incident` | `incident:{workflowName}:{executionId}` | Signed `POST /automation/incidents` (n8n Error Handler) | `failed` |

The `automationEvents.by_idempotencyKey` index is the single uniqueness mechanism for all three.
Convex mutations are serializable, so two concurrent write-backs cannot both insert: the second sees
the first row and returns `deduplicated: true`.

## Pagination

Every list is server-paginated into fixed-size numbered pages (`Prev · 1 2 3 … N · Next`) instead
of shipping whole tables to the browser:

- **Backend**: list queries take `page: v.optional(v.number())` and run it through `paginateArray()`
  in `convex/lib/pagination.ts`, returning `{ items, page, pageSize, totalItems, totalPages }`.
  Out-of-range pages clamp to `[1, totalPages]` and an empty list reports page 1 of 1. Only the rows
  on that page are enriched (tool/owner/borrower joins, availability, activity). The shared helper
  is used instead of Convex's cursor `.paginate()` because numbered controls need random access to
  page N and a total. Each query collects the filtered rows and slices them in memory — cheap at
  neighbourhood scale; if a table grows into the tens of thousands, switch to cursor pagination
  (next only) or precomputed page indexes, as noted in [`production.md`](production.md).
- **Frontend**: lists use `useQuery(api.…, { ..., page })` with `usePage()` (`src/lib/usePage.ts`)
  for the 1-based page state and scroll-to-the-list anchor on page change, and `useKeptData()` so
  the previous page stays visible (dimmed) while the next one loads instead of flashing a skeleton.
  The shared `<Pagination />` footer (`src/components/ui/Pagination.tsx`) renders Prev, numbered
  pages with ellipses around the current page, and Next; it hides itself on a single page. Page
  sizes live in `PAGE_SIZES` in `convex/lib/pagination.ts`; results stay reactive and edits on
  other pages appear as totals change.
- **Server-side filters**: browse by category (`by_category` index), incoming by tab, admin loans by
  status (`by_status` index), automation by “needs attention” (`status != sent`), and soft-deleted
  tools are excluded with `.filter((q) => q.eq(q.field("deletedAt"), undefined))` so filtered rows
  never leave a page short. Changing a filter resets to page 1.
- **Counts are separate queries**: `tools.categoryCounts`, `borrowRequests.incomingCounts`,
  `borrowRequests.loanStatusCounts` and `automation.countsForAdmin` feed chips, tabs and summary
  cards without loading whole tables; the public board's availability total comes from
  `tools.listPublic`'s `totalItems`.
- **Page sizes**: public board 6 · browse tools 9 · My listings 6 · My requests 5 · Incoming 5 ·
  admin loans 10 · admin listings 9 · admin members 10 · automation events 10.

## Data model

`convex/schema.ts`:

| Table | Fields | Indexes |
| --- | --- | --- |
| `users` | `clerkId`, `email`, `name`, `role` (`user` \| `admin`), `trustedLender`, `createdAt`, `updatedAt` | `by_clerkId`, `by_email` |
| `tools` | `ownerId`, `name`, `category` (8 fixed categories), `condition` (5 fixed conditions), `description`, `createdAt`, `updatedAt`, `deletedAt?`, `deletedBy?` | `by_owner`, `by_category` |
| `borrowRequests` | `toolId`, `ownerId`, `borrowerId`, `startDate`, `endDate` (`YYYY-MM-DD`), `status` (`pending` \| `approved` \| `declined` \| `returned`), `statusHistory[]`, `createdAt`, `updatedAt`, `decidedAt?`, `returnedAt?` | `by_tool`, `by_tool_status`, `by_owner`, `by_owner_status`, `by_borrower`, `by_status`, `by_status_endDate` |
| `automationEvents` | `eventType`, `requestId?`, `idempotencyKey`, `status` (`pending` \| `sent` \| `failed`), `attempts`, `lastError?`, `requestStatus?`, `channel`, `createdAt`, `updatedAt`, `sentAt?` | `by_idempotencyKey`, `by_request`, `by_status`, `by_eventType`, `by_createdAt` |

Notable choices:

- **Dates are date-only strings** (`YYYY-MM-DD`) so range comparisons and idempotency keys are
  timezone-unambiguous; “today” is always UTC.
- **Availability is derived**, not stored: a tool is unavailable while an approved (not yet
  returned) loan exists for it. Returning the loan instantly restores availability everywhere.
- **Soft delete** keeps loan history and timelines readable after a listing is removed; removed
  listings disappear from every listing query and reject new requests.
- **Status history** (`statusHistory`) records each transition with timestamp, actor and optional
  note (e.g. “Listing removed by admin”).
- **Pending requests may overlap** between different borrowers; conflicts are prevented when a
  request is created against an already-approved loan and re-checked inside the serializable
  `approve` mutation.

## Illustrations

Eight hand-drawn ink spot illustrations, generated with Google's Nano Banana (Gemini image model)
and cut out to transparent-background PNGs (`public/illustrations/`, 1400×1400, ~7 MB total):

- Ink linework with hatching, deep forest green `#0f6b4f` fills, small burnt-orange `#c2410c`
  accents, transparent background (interior whites stay opaque).
- Rendered borderless directly on the page — large in the public hero, “How it works” cards, auth
  pages, empty states and the admin console header.
- `src/lib/illustration-manifest.ts` maps asset names → files (generated by
  `npm run illustrations:sync`). `<Illustration />` shows the previous icon/loop fallback for any
  missing asset.
- Prompt pack: [`illustrations-prompts.md`](illustrations-prompts.md). Cutout tool:
  `scripts/illustrations-cutout.py`. Placement table lives in
  [`public/illustrations/README.md`](../public/illustrations/README.md).

## Project structure

```
lendloop/
├─ convex/                     Convex backend (schema, functions, HTTP actions)
│  ├─ schema.ts                users · tools · borrowRequests · automationEvents
│  ├─ auth.config.ts           Clerk JWT issuer (CLERK_JWT_ISSUER_DOMAIN)
│  ├─ users.ts                 ensureUser (role bootstrap), current, listForAdmin, setTrustedLender
│  ├─ tools.ts                 listPublic (name + category only), listAll, listMine, categoryCounts, create, update, remove
│  ├─ borrowRequests.ts        create, listMineAsBorrower, listIncoming, incomingCounts, listAllLoans, loanStatusCounts, approve, decline, markReturned
│  ├─ automation.ts            outbox dispatch, retries, overdue query, idempotent reminder + incident writes, admin list + counts
│  ├─ http.ts                  /health, /automation/overdue-loans (GET), /automation/reminders (POST), /automation/incidents (POST)
│  ├─ testSupport.ts           internal mutations: seedOverdueLoan, resetLocalDemoData (CLI-only)
│  └─ lib/                     auth, errors, policy, dates, validation, outbox, requestLifecycle, projections, pagination (PAGE_SIZES, paginateArray)
├─ shared/
│  ├─ signing.ts               canonicalJson, HMAC-SHA256 sign/verify, timestamp window
│  └─ categories.ts            categories, conditions and labels shared by UI + backend
├─ src/
│  ├─ proxy.ts                 Clerk middleware (early /dashboard redirect)
│  ├─ app/                     landing page, sign-in/up, dashboard (+ listings, requests, incoming, admin)
│  ├─ components/              dashboard shell, illustration wrapper, Pagination footer, modals, request cards, UI primitives
│  └─ lib/                     client error mapping, date formatting, illustration manifest, usePage/useKeptData list state
├─ n8n/                        exported workflows (no secrets, $env references only)
│  ├─ request-notification.json
│  ├─ overdue-reminders.json
│  └─ error-handler.json
├─ scripts/
│  ├─ setup-n8n.mjs            import workflows, SMTP credential, error wiring, activation
│  ├─ create-test-users.mjs    create +clerk_test users, write .local/test-accounts.json
│  ├─ sync-illustrations.mjs   scan public/illustrations → illustration manifest
│  └─ illustrations-cutout.py  remove paper background from illustration scans → transparent PNG
├─ tests/
│  ├─ unit/                    signing + policy tests (Vitest)
│  └─ e2e/                     automation + full journey (Playwright)
├─ public/illustrations/       transparent PNG artwork + README
├─ docs/                       setup, architecture, security, reliability, testing, production, prompts, screenshots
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
