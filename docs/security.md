# Security, RBAC and data minimization

## Roles and permissions

Two roles, derived **only** from the verified Clerk email at profile-sync time against the
`LENDLOOP_ADMIN_EMAILS` Convex deployment variable. There is no client-callable role setter
anywhere.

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

Enforcement lives in Convex: `requireUser`, `requireAdmin`, `requireOwner` (`convex/lib/auth.ts`)
plus pure policy helpers (`convex/lib/policy.ts`) that the unit tests exercise directly. Hiding UI
controls is secondary and tested as well.

## Authentication & authorization

- Every Convex query/mutation resolves the caller through `ctx.auth.getUserIdentity()` (verified
  Clerk JWT). `requireUser` looks up `users.by_clerkId`; `requireAdmin` checks `role === "admin"`;
  `requireOwner` guards owner-only mutations (edit listing, approve/decline request, mark returned).
- No function accepts `role`, `ownerId`, `borrowerId` or `userId` from the client; Convex argument
  validators reject unexpected fields (tested in `tests/e2e/lendloop.spec.ts`).
- `users.ensureUser` takes no arguments. It derives email, name and role from the verified token and
  `LENDLOOP_ADMIN_EMAILS`; there is no role-setter mutation or admin UI for roles.
- **Admin bootstrap** checks both the allow-list and the verified email claim: `ensureUser` grants
  `admin` only when the verified Clerk email is in `LENDLOOP_ADMIN_EMAILS` and the JWT's
  `email_verified` claim is not `false` (the Clerk `convex` template includes
  `"email_verified": "{{user.email_verified}}"`).
- Route protection is layered: `proxy.ts` (`clerkMiddleware`) redirects unauthenticated
  `/dashboard/*` requests early, the dashboard Server Component layout calls `await auth()` and
  redirects, the client renders behind `<Authenticated>`, and Convex independently rejects
  unauthenticated calls (`UNAUTHENTICATED`).
- Public visibility is an explicit projection: `tools.listPublic` returns **only
  `{ name, category }`** for tools without an approved loan — no document ids, owner ids/names/
  emails, descriptions, conditions or counts.
- `convex/testSupport.ts` helpers (`seedOverdueLoan`, `resetLocalDemoData`) are `internalMutation`s:
  not callable from browsers or mobile clients, only via the Convex CLI / admin key.

## Request signing (both directions)

Scheme: `HMAC-SHA256(secret, "${timestamp}.${canonicalBody}")`, hex encoded, sent in
`x-lendloop-timestamp` and `x-lendloop-signature`.

- Canonical JSON recursively sorts object keys, keeps array order, drops `undefined` keys and emits
  no whitespace. GET requests sign an empty body (`${timestamp}.`).
- HMAC-SHA256 hex digest, timestamp is Unix **seconds**, window **±300 s**; comparison is
  constant-time (XOR loop on the Convex side, `crypto.timingSafeEqual` in n8n).
- Verification happens before any state is read or written; failures return
  `401 {"error":"unauthorized","reason":"missing_headers" | "stale_timestamp" | "invalid_signature"}`
  with no detail leakage. Wrong HTTP methods return `405`.
- The n8n Code node embedded in each workflow is kept in lock-step with `shared/signing.ts` by a
  parity unit test; a unit test also asserts the workflow JSONs contain no literal secret values or
  tunnel URLs.
- Replay protection: the 5-minute window limits replays; within the window, idempotency keys make
  duplicate valid requests harmless (reminders/incidents dedupe, request notifications are keyed per
  transition, and only `pending` events are ever dispatched).

## Secrets handling

- Secrets exist only in `.env.local` / `.env` (gitignored), the Convex deployment env, the n8n
  container env and n8n's encrypted credential store. Workflow JSON reads `$env.*` at runtime.
- `LENDLOOP_WEBHOOK_SECRET` is a 256-bit random hex string shared only between Convex and n8n. It is
  never logged; `lastError` messages are generic (“Notification workflow responded with HTTP 502”).
- Screenshots, README, docs and committed tests contain no secret values, API keys, tunnel URLs or
  passwords. Test passwords are generated locally into `.local/test-accounts.json`.
- `.gitignore` excludes `.env*` (except `.env.example`), `.clerk/`, `.convex/`, `.local/`, `.next/`,
  `node_modules/`, test artifacts and local-only files (`*.local.md`).

## Data minimization

- Public tools: `name` + `category` only.
- Outbound notification payload: `eventId`, `eventType`, `requestId`, `toolName`, `category`,
  `status`, `borrower {email, name}`, `owner {email, name}` — the minimum n8n needs to address the
  email without calling back into Convex.
- Overdue GET response: `requestId`, `toolName`, `borrowerName`, `borrowerEmail`, `endDate` — no
  owner data, no descriptions.
- Reminder write-back body: `requestId`, `endDate`, `reminderKey` only.
- Logs: Convex/system logs carry only ids and generic error strings; the app never logs emails,
  tokens or payloads. `lastError` is single-line and truncated to 240 chars.
- Admin-only views expose member emails and automation errors; regular users see only activity on
  their own requests (status, attempts, timestamps — not `lastError`).

## Other OWASP basics

- Input validation on both client and server (lengths, enums, calendar dates, range length, state
  transitions), structured `ConvexError` payloads, React escaping everywhere (no
  `dangerouslySetInnerHTML`), soft deletes keep referential integrity, actions read the webhook URL
  only from server env (no user-controlled URLs → no SSRF), email content is plain text.
- Not implemented and called out under limitations: rate limiting/abuse throttling, custom security
  headers (CSP/HSTS), and multi-factor step-up for admin actions.
