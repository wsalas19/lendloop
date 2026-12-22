#!/usr/bin/env node
/**
 * Creates the three synthetic Clerk test users used by the Playwright suite and
 * writes their credentials to .local/test-accounts.json (gitignored, never printed).
 *
 *   node scripts/create-test-users.mjs
 *
 * Uses +clerk_test@example.com addresses so Clerk accepts the fixed test code
 * 424242 during sign-in. Override the addresses with TEST_ADMIN_EMAIL,
 * TEST_OWNER_EMAIL and TEST_BORROWER_EMAIL if you like. The admin address must
 * also be present in the Convex deployment's LENDLOOP_ADMIN_EMAILS variable.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function readEnv(fileName) {
  const values = {};
  const filePath = path.join(root, fileName);
  if (!fs.existsSync(filePath)) return values;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const index = trimmed.indexOf("=");
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  }
  return values;
}

const env = { ...readEnv(".env"), ...readEnv(".env.local") };
const clerkSecret = env.CLERK_SECRET_KEY;
if (!clerkSecret) {
  console.error("Missing CLERK_SECRET_KEY in .env.local");
  process.exit(1);
}

const specs = [
  {
    role: "admin",
    email: process.env.TEST_ADMIN_EMAIL || "lendloop.admin+clerk_test@example.com",
    first_name: "Avery",
    last_name: "Admin",
  },
  {
    role: "owner",
    email: process.env.TEST_OWNER_EMAIL || "lendloop.owner+clerk_test@example.com",
    first_name: "Olivia",
    last_name: "Owner",
  },
  {
    role: "borrower",
    email: process.env.TEST_BORROWER_EMAIL || "lendloop.borrower+clerk_test@example.com",
    first_name: "Ben",
    last_name: "Borrower",
  },
];

async function clerk(method, endpoint, body) {
  const response = await fetch(`https://api.clerk.com/v1${endpoint}`, {
    method,
    headers: { Authorization: `Bearer ${clerkSecret}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

const outDir = path.join(root, ".local");
fs.mkdirSync(outDir, { recursive: true });
const accountsPath = path.join(outDir, "test-accounts.json");
const existing = fs.existsSync(accountsPath) ? JSON.parse(fs.readFileSync(accountsPath, "utf8")) : [];
const accounts = [];

for (const spec of specs) {
  const previous = existing.find((account) => account.email === spec.email);
  let user = null;
  let password = previous?.password;

  if (previous?.clerkId) {
    const fetched = await clerk("GET", `/users/${previous.clerkId}`);
    if (fetched.status === 200) user = fetched.data;
  }
  if (!user) {
    const lookup = await clerk("GET", `/users?email_address=${encodeURIComponent(spec.email)}&limit=1`);
    if (lookup.status === 200 && Array.isArray(lookup.data) && lookup.data.length > 0) {
      user = lookup.data[0];
    }
  }
  if (!user) {
    if (!password) {
      password = `Ll${crypto.randomBytes(12).toString("base64url")}!9a`;
    }
    const created = await clerk("POST", "/users", {
      email_address: [spec.email],
      password,
      first_name: spec.first_name,
      last_name: spec.last_name,
      skip_password_checks: true,
    });
    if (created.status !== 200 && created.status !== 201) {
      console.error(`Could not create ${spec.email}: ${created.data?.errors?.[0]?.message ?? created.status}`);
      process.exitCode = 1;
      continue;
    }
    user = created.data;
    console.log(`created ${spec.role.padEnd(8)} ${spec.email} (${user.id})`);
  } else {
    console.log(`exists  ${spec.role.padEnd(8)} ${spec.email} (${user.id})`);
  }

  accounts.push({
    role: spec.role,
    email: spec.email,
    password,
    clerkId: user.id,
    firstName: spec.first_name,
    lastName: spec.last_name,
  });
}

fs.writeFileSync(accountsPath, `${JSON.stringify(accounts, null, 2)}\n`);
console.log(`\nSaved ${accounts.length} account(s) to .local/test-accounts.json (passwords are not printed).`);
