# Local setup

Everything you need to run LendLoop on your own machine: Next.js on `localhost:3000`, Convex in the
cloud (dev deployment), Clerk for auth, n8n + Mailpit in Docker, and a small HTTPS tunnel so Convex
can reach your local n8n.

> **Already set up on the original machine** (deployment `avid-barracuda-659`, Clerk dev instance,
> `.env.local`, `.env`, n8n workflows, test users). Then you only need the daily resume steps:
> `docker compose up -d` → start a tunnel → update `LENDLOOP_N8N_WEBHOOK_URL` → `npm run dev`.

## Prerequisites

- **Node.js 24** (≥ 22 required by the tooling) and npm
- **Docker Desktop** (or Docker Engine with Compose v2)
- A **Convex** account (`npx convex dev` logs in through the browser)
- A **Clerk** application (free dev instance is enough)
- A tunneling tool: **cloudflared** (`winget install Cloudflare.cloudflared`) or SSH
- Optional: GitHub CLI, Python with `pillow/numpy/scipy` only if you regenerate illustrations

## 1. Install dependencies

```bash
npm install
```

## 2. Configure Clerk

1. Create a Clerk application (or run `npx clerk@latest init` in the repo for a claimable,
   accountless dev instance) with **email + password** sign-in enabled.
2. Create a **JWT template** named `convex` (Dashboard → JWT templates → New) with these claims.
   Shortcodes must **not** contain spaces inside the braces:

   ```json
   {
     "aud": "convex",
     "email": "{{user.primary_email_address}}",
     "name": "{{user.full_name}}",
     "email_verified": "{{user.email_verified}}"
   }
   ```

   `email_verified` is used by `users.ensureUser` so admin bootstrap only trusts verified emails.
3. Put the keys and redirect settings in `.env.local` (see [Environment variables](#environment-variables)).
   `NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL=/dashboard` makes the landing-page CTA land on the
   dashboard after sign-in.

## 3. Create the Convex dev deployment

```bash
npx convex dev --once
```

On first run this logs in via browser/device code, creates a project, pushes the schema/functions,
and writes `CONVEX_DEPLOYMENT`, `NEXT_PUBLIC_CONVEX_URL` and `NEXT_PUBLIC_CONVEX_SITE_URL` to
`.env.local`. During development run `npx convex dev` in its own terminal for watch-mode pushes and
logs.

Set the deployment environment variables (values live on Convex only; the secret also goes in your
local `.env`):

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

> The original demo deployment is `avid-barracuda-659`
> (`https://avid-barracuda-659.convex.cloud`, HTTP actions at
> `https://avid-barracuda-659.convex.site`) with Clerk issuer
> `https://helping-rodent-9127.clerk.accounts.dev`. These URLs are not secrets; keys are not in git.

## 4. Start n8n and Mailpit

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

- Mailpit UI: <http://localhost:8025> (SMTP on `localhost:1025`; the n8n container reaches it as
  `mailpit:1025`).
- n8n UI: <http://localhost:5678>. On first launch create the local owner account in the browser
  (it stays in the `n8n_data` volume).
- In n8n: **Settings → n8n API → Create API key**, then add `N8N_API_KEY=...` to `.env`. It is used
  only by the import script and the verification tests.

## 5. Import and activate the workflows

```bash
node scripts/setup-n8n.mjs
```

The script creates (or reuses) the **LendLoop Mailpit SMTP** credential (`host=mailpit`,
`port=1025`, `secure=false`, `disableStartTls=true`, no user/password), imports
`n8n/error-handler.json`, `n8n/request-notification.json` and `n8n/overdue-reminders.json`, attaches
the SMTP credential and the Error Handler workflow, and activates all three.

<details>
<summary>Manual import via the n8n UI (alternative)</summary>

1. **Workflows → Add workflow → Import from File…** for each of the three JSON files.
2. Open the Error Handler once so it exists, then for both main workflows open
   **⋯ → Settings → Error Workflow → LendLoop – Error Handler**.
3. In the email nodes, create/select an SMTP credential: host `mailpit`, port `1025`, SSL/TLS off,
   disable STARTTLS on, user/password empty.
4. Activate/publish **Request Notifications** and **Overdue Reminders** (and the Error Handler).
5. The n8n container needs `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`,
   `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and the `LENDLOOP_*` variables — already set in
   `docker-compose.yml`; they are read as `$env.*` at runtime and never stored in workflow JSON.

</details>

## 6. Expose n8n to Convex with a tunnel

Convex cloud functions cannot call `http://localhost:5678`, so expose local n8n over HTTPS.

```bash
cloudflared tunnel --url http://localhost:5678 --no-autoupdate
# copy the printed https://<random>.trycloudflare.com URL
```

If a cloudflared quick tunnel does not resolve (Cloudflare had a quick-tunnel DNS incident in
December 2026 where new hostnames returned NXDOMAIN), use an SSH tunnel to port 5678:

```bash
# Pinggy — free 60-minute tunnels (used for the recorded verification runs)
ssh -o ServerAliveInterval=20 -p 443 -R0:localhost:5678 a.pinggy.io
# prints e.g. https://<id>.run.pinggy-free.link  (use the .run.pinggy-free.link URL)

# Serveo — alternative
ssh -o ServerAliveInterval=20 -R 80:localhost:5678 serveo.net
```

> **On Windows PowerShell**, the built-in `ssh` (OpenSSH 9.5) fails Pinggy's anonymous auth and asks
> for a password. Use Git's ssh instead:
> `& "C:\Program Files\Git\usr\bin\ssh.exe" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=20 -p 443 -R0:localhost:5678 a.pinggy.io`
> — or run the plain command from Git Bash.

Point Convex at the tunnel and verify:

```bash
curl -i https://<tunnel-host>/healthz      # 200 from n8n
npx convex env set LENDLOOP_N8N_WEBHOOK_URL "https://<tunnel-host>/webhook/lendloop/request-notification"
```

> **Tunnel URLs change on every restart** (cloudflared quick tunnels, Pinggy, Serveo alike). Re-run
> the `npx convex env set LENDLOOP_N8N_WEBHOOK_URL ...` command after restarting the tunnel —
> nothing else changes. n8n calls Convex through the public `https://<deployment>.convex.site` URL,
> so no second tunnel is needed.

## 7. Create test users and bootstrap admins

```bash
node scripts/create-test-users.mjs
```

Creates (or reuses) three Clerk users with `+clerk_test@example.com` addresses — `admin`, `owner`,
`borrower` — and writes their generated passwords to the gitignored `.local/test-accounts.json`.
Clerk accepts the fixed verification code **424242** for these addresses. The admin address must be
in `LENDLOOP_ADMIN_EMAILS` (the defaults already match).

**Admin bootstrap**: there is no admin mutation. Any signed-in user whose verified Clerk email
matches `LENDLOOP_ADMIN_EMAILS` becomes `admin` the next time the dashboard calls
`users.ensureUser` (on every dashboard load). Remove the email from the variable and reload to
demote. Normal accounts always resolve to `user`.

## 8. Run the app

```bash
npm run dev -- --port 3000
```

Open <http://localhost:3000> and sign in. On a new device Clerk asks for an email verification code
— enter `424242` for `+clerk_test` addresses.

## 9. Optional: seed an overdue loan and run the reminder workflow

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

`testSupport:seedOverdueLoan` and `testSupport:resetLocalDemoData` are **internal mutations**:
unreachable from browsers/mobile clients, runnable only with the Convex CLI/admin key. Use past
dates for `endDate`. `resetLocalDemoData` wipes all four tables (local demo use only).

Run the overdue workflow immediately (it also runs daily at 09:00 UTC):

```bash
# either click "Execute workflow" in the n8n UI (Manual Trigger), or from a terminal:
docker compose exec -T -e N8N_RUNNERS_BROKER_PORT=5699 n8n n8n execute --id <overdue-workflow-id>
```

Emails appear in Mailpit at <http://localhost:8025>; the reminder event appears in the borrower's
request timeline and in **Admin → Automation**.

## 10. Optional: replace or add spot illustrations

The eight illustrations are already included in `public/illustrations/` as transparent PNGs and
synced into `src/lib/illustration-manifest.ts`. To regenerate or extend the set, use the prompt pack
in [`illustrations-prompts.md`](illustrations-prompts.md), save files into `public/illustrations/`
with the listed base names, and run:

```bash
npm run illustrations:sync
```

The app switches to the new artwork automatically; re-run `npm run test:e2e` to refresh
`docs/screenshots/`.

## Daily resume checklist

```powershell
cd C:\Users\wasal\Documents\lendloop
docker compose up -d                       # n8n + Mailpit (if not already running)
# terminal 2: start the tunnel (Git ssh on Windows)
& "C:\Program Files\Git\usr\bin\ssh.exe" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=20 -p 443 -R0:localhost:5678 a.pinggy.io
# terminal 3: after copying the https://<id>.run.pinggy-free.link URL
npx convex env set LENDLOOP_N8N_WEBHOOK_URL "https://<id>.run.pinggy-free.link/webhook/lendloop/request-notification"
npm run dev -- --port 3000
```

Stop: `Ctrl+C` the dev server, close the tunnel window, optionally `docker compose stop`.

---

## Environment variables

| Variable | Where it lives | Secret? | Purpose / example |
| --- | --- | :---: | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | no | Clerk publishable key (`pk_test_…`) |
| `CLERK_SECRET_KEY` | `.env.local` | **yes** | Clerk secret key (`sk_test_…`), used by Next server + `scripts/create-test-users.mjs` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `.env.local` | no | `/sign-in`, `/sign-up` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | `.env.local` | no | `/dashboard` |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FORCE_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FORCE_REDIRECT_URL` | `.env.local` | no | `/dashboard` (landing CTA always lands on the dashboard) |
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
| `N8N_SMTP_HOST`, `N8N_SMTP_PORT`, `N8N_BASE_URL` | optional env for the script | no | Defaults: `mailpit`, `1025`, `http://localhost:5678` |
| `E2E_BASE_URL`, `E2E_MAILPIT_URL`, `E2E_N8N_URL` | optional env for Playwright | no | Default to localhost URLs |
| `TEST_ADMIN_EMAIL`, `TEST_OWNER_EMAIL`, `TEST_BORROWER_EMAIL` | optional env for `scripts/create-test-users.mjs` | no | Override the synthetic test addresses |

Test-account passwords live only in `.local/test-accounts.json` (gitignored). `.env.example`
documents every variable with placeholders and **no real values**; `.gitignore` excludes `.env*`
(except `.env.example`), `.clerk/`, `.convex/`, `.local/`, `.next/`, `node_modules/` and test
artifacts.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Pinggy asks for a password / `Permission denied (publickey,password)` | You are using Windows' OpenSSH. Use Git's ssh (`C:\Program Files\Git\usr\bin\ssh.exe`) or run from Git Bash. |
| Notifications stop arriving | Tunnel expired (Pinggy free tunnels last 60 min) or URL changed. Restart the tunnel and update `LENDLOOP_N8N_WEBHOOK_URL` with `npx convex env set`. Check **Admin → Automation** for `failed` events with `lastError`. |
| `n8n execute` says port 5679 is in use | Another n8n is running. Pass `-e N8N_RUNNERS_BROKER_PORT=5699` (as shown above) to the `docker compose exec` command. |
| Clerk asks for a verification code | `+clerk_test` accounts use **424242**. |
| Want a clean demo database | `npx convex run testSupport:resetLocalDemoData` (wipes users/tools/requests/automation events; re-seed the overdue loan afterwards). |
| Mailpit is empty after a while | Mailpit is in-memory; restarting the container clears captured mail. |
| Cloudflared URL returns NXDOMAIN / 530 | Cloudflare quick-tunnel DNS issue; use the Pinggy or Serveo SSH tunnel instead. |
