# Testing and verification

## Commands

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint (0 errors, 0 warnings)
npm run test:unit   # vitest run — tests/unit
npm run build       # next build
npm run test:e2e    # playwright test — tests/e2e (needs the local stack running)
```

## Latest results (recorded on 22 Dec 2026)

| Check | Result |
| --- | --- |
| `npm run typecheck` | ✅ passed |
| `npm run lint` | ✅ passed (0 errors, 0 warnings) |
| `npm run test:unit` | ✅ **50 / 50** passed (3 files) |
| `npm run build` | ✅ passed — Next.js 16.5.3, static public page + dynamic dashboard routes |
| Playwright `tests/e2e/automation.spec.ts` | ✅ **5 / 5** passed (≈ 1 min) |
| Playwright `tests/e2e/lendloop.spec.ts` | ✅ **12 / 12** passed (≈ 1 min) — 17 e2e tests total |

The final e2e run used the real Convex dev deployment, the Clerk dev instance with three real
signed-in users, Dockerized n8n 2.50.18 + Mailpit, and a public HTTPS tunnel (Pinggy — chosen after
cloudflared quick tunnels, localhost.run and Serveo proved unstable; see
[`production.md`](production.md#known-limitations)) for the Convex → n8n hop.

## Unit tests (Vitest)

`tests/unit/signing.test.ts`

- `canonicalJson`: recursive key sorting, arrays, nested objects, scalars/escapes, dropping
  `undefined`, independence from insertion order.
- HMAC-SHA256 matches an independent Node `crypto` implementation; 64-char lowercase hex.
- `verifyRequestSignature`: valid POST and empty-body GET accepted; tampered body, wrong secret,
  changed timestamp, stale timestamp (boundary 300 s accepted, 301 s rejected), missing headers and
  malformed signatures rejected with the right reason.
- **n8n parity**: extracts the `<lendloop-signing>` block from all four signing Code nodes in the
  three workflow JSONs and asserts identical canonical JSON, signature verification, stale handling,
  key-order independence and empty-body GET behaviour. Also asserts no literal secrets, tunnel URLs
  or API keys are embedded in the workflow files.

`tests/unit/policy.test.ts`

- Tool permissions (owner / other / admin): edit strictly owner, delete owner-or-admin, self-borrow
  forbidden, admin cannot edit.
- Request permissions: decide only by lender on pending; mark returned only by lender on approved;
  view only by parties or admin; platform-wide views and trust management admin-only.
- Admin allow-list parsing and `roleForEmail` (including near-matches like
  `admin@example.com.evil`).
- Date ranges and overlaps (inclusive boundaries, adjacency, containment), `validateLoanRange`
  (reversed, invalid calendar dates, past start, 90-day limit, max accepted, 91 rejected),
  reminder-key build/parse/run-date window, tool input validation, error sanitization.

`tests/unit/pagination.test.ts`

- `paginateArray`: page slices and totals, exact multiples without an empty trailing page, clamping
  of out-of-range / non-integer / NaN / infinite / missing page numbers, empty list as page 1 of 1,
  rejection of invalid page sizes, and full coverage (every item once) for every configured page
  size.
- `buildPageItems` (the numbered footer window): all pages up to seven, ellipsis collapsing around
  the current page, and a sweep over 8–30 pages asserting no duplicates, no adjacent ellipses,
  first/last page always present and the current page always included.

## Playwright e2e

Prerequisites: the full local stack from [`setup.md`](setup.md) is running (`npm run dev` on port
3000, n8n + Mailpit in Docker, tunnel URL registered on Convex, test users created). Then:

```bash
npm run test:e2e
```

The suite resets the Convex tables via the CLI-only `testSupport:resetLocalDemoData`, seeds its own
overdue loan, clears Mailpit, signs in through the real Clerk UI (reusing cached sessions in
`.local/storage/` on later runs), and writes screenshots to `docs/screenshots/`.

### `tests/e2e/automation.spec.ts` (5 tests)

1. All three workflows imported, active, and both main workflows wired to the Error Handler (which
   does not point to itself).
2. Missing / invalid / stale / tampered HMAC on `GET /automation/overdue-loans` and
   `POST /automation/reminders` → `401`, including tampering a payload field after signing.
3. Valid signed GET returns the seeded overdue loan with **exactly** the five allowed keys and no
   owner data, descriptions or error fields.
4. Overdue workflow sends exactly one reminder email to the borrower (Mailpit), records exactly one
   `overdue_reminder` event with the deterministic key, a duplicate signed POST returns
   `deduplicated: true`, a second workflow run sends no additional email and leaves one event, and
   the loan disappears from today's overdue list.
5. With Mailpit stopped, a signed notification webhook fails after n8n retries (`500`), the Error
   Handler records a `workflow_incident` in Convex within 30 s, the admin failure email arrives in
   Mailpit once it is back, and the admin “needs attention” query exposes the failure.

### `tests/e2e/lendloop.spec.ts` (12 serial steps)

1. Signed-in identities and navigation reflect server-derived roles (only the admin sees the Admin
   link).
2. Owner: empty state → validation errors on empty submit → create tool → edit condition/description
   → create second tool → screenshots.
3. Public landing page unauthenticated: tagline, Clerk CTA → `/sign-in`, live list shows only the
   two available tools, hidden unavailable tent, no names/emails/descriptions/conditions anywhere on
   the page or in the raw `tools:listPublic` projection (exactly `name` + `category`); the single
   Clerk card is measured horizontally centred on both sign-in and sign-up (±1.5 px); desktop +
   mobile screenshots.
4. Unauthenticated `/dashboard` → redirect to sign-in with no dashboard markup; raw HTTP request
   returns a redirect; `tools:listAll`, `borrowRequests:listMineAsBorrower`, `listIncoming`,
   `tools:create`, `users:ensureUser` all reject `UNAUTHENTICATED`; `users:current` returns `null`.
5. RBAC: borrower cannot edit/remove the owner’s listing; admin can’t edit it either; forged
   `ownerId`/`role` arguments are rejected by argument validation and role stays `user`; borrower
   cannot read all loans, members or automation events, or call `setTrustedLender`; admin cannot
   self-grant Trusted Lender.
6. Borrower browses tools (3 cards with availability), sees the invalid-date state disabled, opens
   the request modal for days +1…+3, sends the request → toast, button becomes “Request pending”,
   two emails captured in Mailpit (owner + borrower), timeline shows “Request notification sent”.
7. Admin (as a neighbour) requests overlapping days +2…+4; duplicate overlapping pending rejected
   (`CONFLICT`); owner sees both pending requests; approves the borrower’s → borrower’s open page
   updates live to `Approved` (no reload) and the approval email reaches only the borrower;
   approving the overlapping request shows the conflict error, keeps it `Pending`, and the direct
   overlapping create is rejected (`DATE_CONFLICT`); owner declines it → admin sees `Declined` live
   + decline email; lender-only RBAC rejections for borrower/admin/anonymous; date validation
   rejections (past, reversed, > 90 days, own tool); approved loan makes the tool unavailable in
   browse and hides it from the public list.
8. Owner marks the loan returned → borrower’s open page updates live to `Returned` with timestamp,
   “Return confirmation sent”, return emails to owner + borrower, tool becomes available again and
   reappears on the public board; double-return rejected (`CONFLICT`).
9. Admin console: all-loans table shows returned + declined loans and the seeded tent; admin removes
   the second listing (disappears from owner listings and browse); admin grants Trusted Lender →
   badge appears in the owner’s row, sidebar and on the borrower’s tool card; borrower visiting
   `/dashboard/admin` sees only “Admins only” with no tabs, tables or action buttons.
10. Request timeline shows all three sent events; a signed incident POST appears under
    Admin → Automation as `Failed` with its error and the “Needs attention” filter shows only it;
    Mailpit UI screenshot and the full subject/recipient list assertions; mobile dashboard
    screenshot.
11. Sign out: a signed-in session clicks the visible **Sign out** button in the sidebar, lands back
    on the public landing page with the Clerk CTA visible, and can no longer open `/dashboard`
    (redirected to `/sign-in`).
12. Numbered pagination: after adding eight more tools as the owner, the public board shows 6 cards
    and a `Prev · 1 2 · Next` footer (Prev disabled, Page 1 current); clicking Page 2 swaps in 3
    completely different cards, disables Next and marks Page 2 current, and going back to Page 1
    restores the first 6. Authenticated browse shows 9 of 10 active tools, then Next loads the
    tenth with the list scrolled back into view; filtering to Garden resets to page 1 with its 8
    tools in one page and hides the footer, and chip counts (“All 10”, “Garden 8”) come from the
    dedicated counts query. No owner PII appears on either public page.

**Manual checks also covered by the suite**: invalid/tampered/stale HMAC → 401 (both directions),
overdue idempotency across two runs, failure triggers the Error Handler, real captured emails in
Mailpit, realtime badge updates without reload, and server-side RBAC rejections using real Clerk
session tokens via `ConvexHttpClient`.

For the mapping from evaluation criteria → code → tests, see
[`production.md`](production.md#requirements-traceability).
