import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { ConvexHttpClient } from "convex/browser";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const ROOT = process.cwd();
export const BASE_URL = process.env.E2E_BASE_URL || "http://localhost:3000";
export const MAILPIT_URL = process.env.E2E_MAILPIT_URL || "http://localhost:8025";
export const N8N_URL = process.env.E2E_N8N_URL || "http://localhost:5678";
export const SCREENSHOT_DIR = path.join(ROOT, "docs", "screenshots");

export function readEnvFile(fileName: string): Record<string, string> {
  const values: Record<string, string> = {};
  const filePath = path.join(ROOT, fileName);
  if (!fs.existsSync(filePath)) {
    return values;
  }
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index === -1) continue;
    values[trimmed.slice(0, index).trim()] = trimmed.slice(index + 1).trim().replace(/^["']|["']$/g, "");
  }
  return values;
}

const nextEnv = readEnvFile(".env.local");
const composeEnv = readEnvFile(".env");

export const CONVEX_URL = nextEnv.NEXT_PUBLIC_CONVEX_URL;
export const CONVEX_SITE_URL = nextEnv.NEXT_PUBLIC_CONVEX_SITE_URL;

if (!CONVEX_URL || !CONVEX_SITE_URL) {
  throw new Error("Missing NEXT_PUBLIC_CONVEX_URL / NEXT_PUBLIC_CONVEX_SITE_URL in .env.local");
}

export function webhookSecret(): string {
  const secret = process.env.LENDLOOP_WEBHOOK_SECRET || composeEnv.LENDLOOP_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("Missing LENDLOOP_WEBHOOK_SECRET in .env");
  }
  return secret;
}

export interface TestAccount {
  role: "admin" | "owner" | "borrower";
  email: string;
  password: string;
  clerkId: string;
  firstName: string;
  lastName: string;
}

const accountsPath = path.join(ROOT, ".local", "test-accounts.json");
if (!fs.existsSync(accountsPath)) {
  throw new Error("Missing .local/test-accounts.json — run the test-account setup first (see README › Testing).");
}
export const ACCOUNTS: TestAccount[] = JSON.parse(fs.readFileSync(accountsPath, "utf8"));

export function account(role: TestAccount["role"]): TestAccount {
  const found = ACCOUNTS.find((candidate) => candidate.role === role);
  if (!found) {
    throw new Error(`No test account for role ${role}`);
  }
  return found;
}

export function fullName(who: TestAccount): string {
  return `${who.firstName} ${who.lastName}`;
}

export function dayOffset(days: number): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export async function clearMailpit(): Promise<void> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/messages`, { method: "DELETE" });
  if (!response.ok) {
    throw new Error(`Mailpit clear failed with HTTP ${response.status}`);
  }
}

export interface MailSummary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string; Name?: string }>;
  From: { Address: string; Name?: string };
  Created: string;
}

export async function mailpitMessages(): Promise<MailSummary[]> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/messages?limit=200`);
  if (!response.ok) {
    throw new Error(`Mailpit list failed with HTTP ${response.status}`);
  }
  const data = (await response.json()) as { messages?: MailSummary[] };
  return data.messages ?? [];
}

export function recipients(message: MailSummary): string[] {
  return (message.To ?? []).map((to) => to.Address.toLowerCase());
}

export async function waitForMail(
  predicate: (message: MailSummary) => boolean,
  options: { count?: number; timeoutMs?: number } = {},
): Promise<MailSummary[]> {
  const count = options.count ?? 1;
  const timeoutMs = options.timeoutMs ?? 20_000;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const matches = (await mailpitMessages()).filter(predicate);
    if (matches.length >= count) {
      return matches;
    }
    if (Date.now() > deadline) {
      const all = await mailpitMessages();
      throw new Error(
        `Timed out waiting for ${count} matching email(s). Present: ${JSON.stringify(
          all.map((message) => ({ subject: message.Subject, to: recipients(message) })),
        )}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

export async function mailText(id: string): Promise<string> {
  const response = await fetch(`${MAILPIT_URL}/api/v1/message/${id}`);
  if (!response.ok) {
    throw new Error(`Mailpit message ${id} failed with HTTP ${response.status}`);
  }
  const data = (await response.json()) as { Text?: string; HTML?: string };
  return data.Text ?? data.HTML ?? "";
}

/** Runs an internal Convex function from the CLI (testSupport helpers). */
export function runConvexCli(functionName: string, jsonArg?: unknown): string {
  let command = `npx convex run ${functionName}`;
  if (jsonArg !== undefined) {
    const argFile = path.join(ROOT, ".local", "cli-arg.json");
    fs.mkdirSync(path.dirname(argFile), { recursive: true });
    fs.writeFileSync(argFile, JSON.stringify(jsonArg));
    command += ` "$(cat '${argFile.replace(/\\/g, "/")}')"`;
  }
  const result = spawnSync("bash", ["-lc", `cd '${ROOT.replace(/\\/g, "/")}' && ${command}`], {
    encoding: "utf8",
    timeout: 120_000,
  });
  if (result.status !== 0) {
    throw new Error(`Convex CLI failed for ${functionName}:\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

export function resetDemoData(): void {
  runConvexCli("testSupport:resetLocalDemoData");
}

export interface SeedOverdueArgs {
  ownerClerkId: string;
  ownerEmail: string;
  ownerName: string;
  borrowerClerkId: string;
  borrowerEmail: string;
  borrowerName: string;
  toolName: string;
  category: string;
  condition: string;
  description: string;
  startDate: string;
  endDate: string;
}

export function seedOverdueLoan(args: SeedOverdueArgs): void {
  runConvexCli("testSupport:seedOverdueLoan", args);
}

export function dockerCompose(args: string[]): string {
  const result = spawnSync("docker", ["compose", ...args], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 120_000,
  });
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(" ")} failed:\n${result.stdout}\n${result.stderr}`);
  }
  return `${result.stdout}\n${result.stderr}`;
}

export interface N8nWorkflowSummary {
  id: string;
  name: string;
  active: boolean;
  settings?: { errorWorkflow?: string };
}

export async function n8nWorkflows(): Promise<N8nWorkflowSummary[]> {
  const apiKey = process.env.N8N_API_KEY || composeEnv.N8N_API_KEY;
  if (!apiKey) {
    throw new Error("Missing N8N_API_KEY in .env");
  }
  const response = await fetch(`${N8N_URL}/api/v1/workflows?limit=200`, {
    headers: { "X-N8N-API-KEY": apiKey },
  });
  if (!response.ok) {
    throw new Error(`n8n workflow list failed with HTTP ${response.status}`);
  }
  const data = (await response.json()) as { data?: N8nWorkflowSummary[] };
  return data.data ?? [];
}

export async function n8nWorkflow(id: string): Promise<N8nWorkflowSummary> {
  const apiKey = process.env.N8N_API_KEY || composeEnv.N8N_API_KEY;
  if (!apiKey) {
    throw new Error("Missing N8N_API_KEY in .env");
  }
  const response = await fetch(`${N8N_URL}/api/v1/workflows/${id}`, {
    headers: { "X-N8N-API-KEY": apiKey },
  });
  if (!response.ok) {
    throw new Error(`n8n workflow ${id} failed with HTTP ${response.status}`);
  }
  return (await response.json()) as N8nWorkflowSummary;
}

/** Runs a published workflow once through the n8n CLI (uses the Manual Trigger in overdue-reminders). */
export function runN8nWorkflow(workflowId: string): string {
  const output = dockerCompose([
    "exec",
    "-T",
    "-e",
    "N8N_RUNNERS_BROKER_PORT=5699",
    "n8n",
    "n8n",
    "execute",
    "--id",
    workflowId,
  ]);
  return output;
}

export type RawConvexClient = {
  query: (path: string, args?: Record<string, unknown>) => Promise<unknown>;
  mutation: (path: string, args?: Record<string, unknown>) => Promise<unknown>;
};

/** Reads every page of a numbered-pagination Convex query and returns all items. */
export async function queryPage<T>(
  client: RawConvexClient,
  path: string,
  args: Record<string, unknown> = {},
): Promise<T[]> {
  const first = (await client.query(path, { ...args, page: 1 })) as {
    items: T[];
    totalPages: number;
  };
  const items = [...first.items];
  for (let page = 2; page <= first.totalPages; page += 1) {
    const next = (await client.query(path, { ...args, page })) as { items: T[] };
    items.push(...next.items);
  }
  return items;
}

/** Builds a Convex client authenticated with the page's Clerk session token (template "convex"). */
export async function convexClientFor(page: Page): Promise<RawConvexClient> {
  const token = await page.evaluate(async () => {
    const clerkWindow = window as unknown as {
      Clerk?: { session?: { getToken: (options: { template: string }) => Promise<string | null> } };
    };
    return (await clerkWindow.Clerk?.session?.getToken({ template: "convex" })) ?? null;
  });
  if (!token) {
    throw new Error("Could not read a Clerk session token from the page");
  }
  const client = new ConvexHttpClient(CONVEX_URL);
  client.setAuth(token);
  const raw = client as unknown as RawConvexClient;
  return {
    query: (functionPath, args = {}) => raw.query(functionPath, args),
    mutation: (functionPath, args = {}) => raw.mutation(functionPath, args),
  };
}

export function unauthenticatedConvexClient(): RawConvexClient {
  const client = new ConvexHttpClient(CONVEX_URL);
  const raw = client as unknown as RawConvexClient;
  return {
    query: (functionPath, args = {}) => raw.query(functionPath, args),
    mutation: (functionPath, args = {}) => raw.mutation(functionPath, args),
  };
}

export interface ConvexErrorShape {
  code?: string;
  message?: string;
}

/** Asserts a Convex call rejects with our structured {code, message} error. */
export async function expectConvexError(
  promise: Promise<unknown>,
  expectedCode: string,
  messagePattern?: RegExp,
): Promise<void> {
  let caught: unknown = null;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught, `expected rejection with ${expectedCode}`).not.toBeNull();
  const data = (caught as { data?: ConvexErrorShape }).data;
  expect(data?.code, `error payload was ${JSON.stringify(data ?? String(caught))}`).toBe(expectedCode);
  if (messagePattern) {
    expect(data?.message ?? "").toMatch(messagePattern);
  }
}

async function storageStatePath(role: TestAccount["role"]): Promise<string> {
  const dir = path.join(ROOT, ".local", "storage");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${role}.json`);
}

/**
 * Opens a browser context signed in as the given test account. Reuses cached
 * Clerk cookies in .local/storage when they are still valid; otherwise signs
 * in through the real Clerk UI (password + test email verification code 424242).
 */
export async function openSignedInPage(
  browser: Browser,
  who: TestAccount,
  options: { viewport?: { width: number; height: number } } = {},
): Promise<{ context: BrowserContext; page: Page }> {
  const statePath = await storageStatePath(who.role);
  let context: BrowserContext | null = null;
  if (fs.existsSync(statePath)) {
    const candidate = await browser.newContext({
      baseURL: BASE_URL,
      viewport: options.viewport ?? { width: 1366, height: 900 },
      storageState: statePath,
    });
    const page = await candidate.newPage();
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const ok = await page
      .locator('[data-testid="profile-name"]')
      .waitFor({ state: "visible", timeout: 20_000 })
      .then(() => true)
      .catch(() => false);
    if (ok && /\/dashboard/.test(page.url())) {
      await expect(page.locator('[data-testid="profile-name"]')).toHaveText(fullName(who), { timeout: 15_000 });
      return { context: candidate, page };
    }
    await candidate.close();
  }

  context = await browser.newContext({
    baseURL: BASE_URL,
    viewport: options.viewport ?? { width: 1366, height: 900 },
  });
  const page = await context.newPage();
  await signInThroughUi(page, who);
  await context.storageState({ path: statePath });
  return { context, page };
}

export async function signInThroughUi(page: Page, who: TestAccount): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: /sign in to lend or borrow/i }).first().click();
  await page.waitForURL(/\/sign-in/, { timeout: 30_000 });

  const identifier = page.locator('input[name="identifier"]');
  await identifier.waitFor({ timeout: 30_000 });
  await identifier.fill(who.email);
  const password = page.locator('input[name="password"]');
  if ((await password.count()) > 0) {
    await password.fill(who.password);
  }
  await page.getByRole("button", { name: /^continue$/i }).click();
  await page.waitForTimeout(3000);

  for (let step = 0; step < 3; step += 1) {
    if (!/\/sign-in/.test(page.url())) {
      break;
    }
    const bodyText = await page.locator("body").innerText();
    const needsCode =
      /check your email|verification code|verify your email/i.test(bodyText) ||
      /client-trust|verify/.test(page.url());
    if (needsCode) {
      const otp = page
        .locator('input[autocomplete="one-time-code"], input[inputmode="numeric"], input[name="code"]')
        .first();
      await otp.waitFor({ timeout: 20_000 });
      await otp.click({ force: true });
      await page.keyboard.type("424242", { delay: 70 });
      await page.waitForTimeout(2500);
      if (/\/sign-in/.test(page.url())) {
        const continueButton = page.locator('button:has-text("Continue")').first();
        if (await continueButton.isVisible().catch(() => false)) {
          await continueButton.click().catch(() => {});
        }
      }
      await page.waitForTimeout(2500);
    } else {
      await page.waitForTimeout(1500);
    }
  }

  await page.waitForURL(/\/dashboard/, { timeout: 45_000 });
  await expect(page.locator('[data-testid="profile-name"]')).toHaveText(fullName(who), { timeout: 30_000 });
}

export async function takeScreenshot(page: Page, fileName: string, options: { fullPage?: boolean } = {}): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, fileName), fullPage: options.fullPage ?? true });
}
