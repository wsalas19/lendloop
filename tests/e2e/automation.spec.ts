import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import crypto from "node:crypto";
import { canonicalJson } from "../../shared/signing";
import {
  CONVEX_SITE_URL,
  FIRST_PAGE,
  account,
  clearMailpit,
  convexClientFor,
  dayOffset,
  dockerCompose,
  fullName,
  mailText,
  mailpitMessages,
  n8nWorkflow,
  n8nWorkflows,
  openSignedInPage,
  recipients,
  resetDemoData,
  runN8nWorkflow,
  seedOverdueLoan,
  waitForMail,
  webhookSecret,
  type MailSummary,
} from "./helpers";

const SECRET = webhookSecret();
const MAIL_FROM = "lendloop@local.test";

function hmac(timestamp: string, canonicalBody: string): string {
  return crypto.createHmac("sha256", SECRET).update(`${timestamp}.${canonicalBody}`).digest("hex");
}

function nowSeconds(): string {
  return String(Math.floor(Date.now() / 1000));
}

async function signedGet(path: string, overrides: { timestamp?: string; signature?: string } = {}) {
  const timestamp = overrides.timestamp ?? nowSeconds();
  const signature = overrides.signature ?? hmac(timestamp, "");
  return fetch(`${CONVEX_SITE_URL}${path}`, {
    headers: { "x-lendloop-timestamp": timestamp, "x-lendloop-signature": signature },
  });
}

async function signedPost(
  path: string,
  rawBody: string,
  overrides: { timestamp?: string; signature?: string } = {},
) {
  const timestamp = overrides.timestamp ?? nowSeconds();
  const canonical = canonicalJson(JSON.parse(rawBody));
  const signature = overrides.signature ?? hmac(timestamp, canonical);
  return fetch(`${CONVEX_SITE_URL}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-lendloop-timestamp": timestamp,
      "x-lendloop-signature": signature,
    },
    body: rawBody,
  });
}

interface OverdueLoanProjection {
  requestId: string;
  toolName: string;
  borrowerName: string;
  borrowerEmail: string;
  endDate: string;
}

interface AdminAutomationEvent {
  _id: string;
  eventType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  requestId: string | null;
  idempotencyKey: string;
  createdAt: number;
}

test.describe.serial("automation security & reliability", () => {
  let browser: Browser;
  let adminContext: BrowserContext;
  let adminPage: Page;

  const owner = account("owner");
  const borrower = account("borrower");
  const admin = account("admin");
  // Synthetic members for the seeded overdue loan keep the login accounts' lists clean.
  const seedOwner = { clerkId: "seed-overdue-owner", email: "seed.owner@example.com", name: "Sage Seed" };
  const seedBorrower = { clerkId: "seed-overdue-borrower", email: "seed.borrower@example.com", name: "Sam Seed" };
  const seededTool = "Overdue Hedge Trimmer";
  const seededEndDate = dayOffset(-2);

  let requestWorkflowId = "";
  let overdueWorkflowId = "";
  let errorWorkflowId = "";
  let seededRequestId = "";
  let seededLoanCountBeforeFailure = 0;

  async function adminEvents(): Promise<AdminAutomationEvent[]> {
    const client = await convexClientFor(adminPage);
    const data = (await client.query("automation:listForAdmin", { paginationOpts: FIRST_PAGE })) as {
      page: AdminAutomationEvent[];
    };
    return data.page;
  }

  test.beforeAll(async ({ browser: fixtureBrowser }) => {
    browser = fixtureBrowser;
    resetDemoData();
    await clearMailpit();

    seedOverdueLoan({
      ownerClerkId: seedOwner.clerkId,
      ownerEmail: seedOwner.email,
      ownerName: seedOwner.name,
      borrowerClerkId: seedBorrower.clerkId,
      borrowerEmail: seedBorrower.email,
      borrowerName: seedBorrower.name,
      toolName: seededTool,
      category: "garden",
      condition: "good",
      description: "Electric hedge trimmer with a 10 metre cable and safety guard. Please clean the blades before returning.",
      startDate: dayOffset(-5),
      endDate: seededEndDate,
    });

    const workflows = await n8nWorkflows();
    const findWorkflow = (name: string) => {
      const found = workflows.find((workflow) => workflow.name === name);
      if (!found) {
        throw new Error(`n8n workflow not imported: ${name}`);
      }
      return found;
    };
    requestWorkflowId = findWorkflow("LendLoop – Request Notifications").id;
    overdueWorkflowId = findWorkflow("LendLoop – Overdue Reminders").id;
    errorWorkflowId = findWorkflow("LendLoop – Error Handler").id;

    const opened = await openSignedInPage(browser, admin);
    adminContext = opened.context;
    adminPage = opened.page;
  });

  test.afterAll(async () => {
    await adminContext?.close();
  });

  test("all three workflows are imported, active, and wired to the Error Handler", async () => {
    const [requestWorkflow, overdueWorkflow, errorWorkflow] = await Promise.all([
      n8nWorkflow(requestWorkflowId),
      n8nWorkflow(overdueWorkflowId),
      n8nWorkflow(errorWorkflowId),
    ]);
    expect(requestWorkflow.active).toBe(true);
    expect(overdueWorkflow.active).toBe(true);
    expect(requestWorkflow.settings?.errorWorkflow).toBe(errorWorkflowId);
    expect(overdueWorkflow.settings?.errorWorkflow).toBe(errorWorkflowId);
    // The Error Handler must not point at itself, or a failure would loop.
    expect(errorWorkflow.settings?.errorWorkflow ?? "").not.toBe(errorWorkflowId);
  });

  test("Convex HTTP endpoints reject missing, invalid and stale HMAC signatures with 401", async () => {
    const unsigned = await fetch(`${CONVEX_SITE_URL}/automation/overdue-loans`);
    expect(unsigned.status).toBe(401);
    expect(await unsigned.json()).toMatchObject({ error: "unauthorized", reason: "missing_headers" });

    const badSignature = await signedGet("/automation/overdue-loans", { signature: "ab".repeat(32) });
    expect(badSignature.status).toBe(401);
    expect(await badSignature.json()).toMatchObject({ error: "unauthorized", reason: "invalid_signature" });

    const staleTimestamp = String(Math.floor(Date.now() / 1000) - 900);
    const stale = await signedGet("/automation/overdue-loans", { timestamp: staleTimestamp });
    expect(stale.status).toBe(401);
    expect(await stale.json()).toMatchObject({ error: "unauthorized", reason: "stale_timestamp" });

    const reminderBody = JSON.stringify({
      requestId: "j97fqryv7fx0k08wt0y27byseh8mjecn",
      endDate: seededEndDate,
      reminderKey: `j97fqryv7fx0k08wt0y27byseh8mjecn:${seededEndDate}:${dayOffset(0)}`,
    });
    const unsignedPost = await fetch(`${CONVEX_SITE_URL}/automation/reminders`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: reminderBody,
    });
    expect(unsignedPost.status).toBe(401);
    const badPost = await signedPost("/automation/reminders", reminderBody, { signature: "0".repeat(64) });
    expect(badPost.status).toBe(401);

    // Tampering with a single field after signing must also fail.
    const timestamp = nowSeconds();
    const validBody = JSON.stringify({ requestId: "r1", endDate: "2026-12-19", reminderKey: "r1:2026-12-19:2026-12-22" });
    const signature = hmac(timestamp, canonicalJson(JSON.parse(validBody)));
    const tampered = await fetch(`${CONVEX_SITE_URL}/automation/reminders`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-lendloop-timestamp": timestamp, "x-lendloop-signature": signature },
      body: JSON.stringify({ requestId: "r1", endDate: "2026-12-20", reminderKey: "r1:2026-12-19:2026-12-22" }),
    });
    expect(tampered.status).toBe(401);
  });

  test("signed GET returns a minimal overdue projection and nothing was written by rejected calls", async () => {
    const response = await signedGet("/automation/overdue-loans");
    expect(response.status).toBe(200);
    const data = (await response.json()) as { overdueLoans: OverdueLoanProjection[] };
    expect(Array.isArray(data.overdueLoans)).toBe(true);
    const loan = data.overdueLoans.find((candidate) => candidate.toolName === seededTool);
    expect(loan, "seeded overdue loan should be returned").toBeTruthy();
    if (!loan) return;
    seededRequestId = loan.requestId;
    expect(loan.endDate).toBe(seededEndDate);
    expect(loan.borrowerEmail).toBe(seedBorrower.email);
    expect(loan.borrowerName).toBe(seedBorrower.name);
    expect(Object.keys(loan).sort()).toEqual(["borrowerEmail", "borrowerName", "endDate", "requestId", "toolName"]);
    // No owner data, descriptions or other extra columns in the payload.
    const raw = JSON.stringify(data);
    expect(raw).not.toContain(seedOwner.email);
    expect(raw).not.toContain(seedOwner.name);
    expect(raw).not.toContain("hedge trimmer with a 10 metre");
    expect(raw).not.toContain("lastError");
  });

  test("overdue workflow emails once, writes back idempotently, and a second run sends nothing", async () => {
    const firstRun = runN8nWorkflow(overdueWorkflowId);
    expect(firstRun).toContain('"status": "success"');

    const reminderFilter = (message: MailSummary) =>
      /reminder/i.test(message.Subject) && message.Subject.includes(seededTool);
    const reminders = await waitForMail(reminderFilter, { count: 1 });
    expect(reminders).toHaveLength(1);
    expect(recipients(reminders[0])).toEqual([seedBorrower.email]);
    expect(reminders[0].From.Address).toBe(MAIL_FROM);
    const body = await mailText(reminders[0].ID);
    expect(body).toContain(`Hi ${seedBorrower.name},`);
    expect(body).toContain(seededTool);
    expect(body).toContain(seededEndDate);

    // Convex recorded exactly one reminder event with the deterministic key.
    const reminderKey = `${seededRequestId}:${seededEndDate}:${dayOffset(0)}`;
    const eventsAfterFirstRun = await adminEvents();
    const reminderEvents = eventsAfterFirstRun.filter(
      (event) => event.eventType === "overdue_reminder" && event.requestId === seededRequestId,
    );
    expect(reminderEvents).toHaveLength(1);
    expect(reminderEvents[0].status).toBe("sent");
    expect(reminderEvents[0].idempotencyKey).toBe(reminderKey);
    seededLoanCountBeforeFailure = eventsAfterFirstRun.length;

    // Direct duplicate write-back is acknowledged without creating a second event.
    const duplicateBody = JSON.stringify({
      requestId: seededRequestId,
      endDate: seededEndDate,
      reminderKey,
    });
    const duplicate = await signedPost("/automation/reminders", duplicateBody);
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject({ ok: true, deduplicated: true });
    const eventsAfterDuplicate = await adminEvents();
    expect(
      eventsAfterDuplicate.filter((event) => event.eventType === "overdue_reminder" && event.requestId === seededRequestId),
    ).toHaveLength(1);

    // A second scheduled run (manual trigger) sees no un-reminded overdue loans.
    const secondRun = runN8nWorkflow(overdueWorkflowId);
    expect(secondRun).toContain('"status": "success"');
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const remindersAfterSecondRun = (await mailpitMessages()).filter(reminderFilter);
    expect(remindersAfterSecondRun).toHaveLength(1);

    const afterSecondRun = await signedGet("/automation/overdue-loans");
    expect(afterSecondRun.status).toBe(200);
    const remaining = (await afterSecondRun.json()) as { overdueLoans: OverdueLoanProjection[] };
    expect(remaining.overdueLoans.find((candidate) => candidate.requestId === seededRequestId)).toBeUndefined();
  });

  test("a failing workflow run triggers the Error Handler and lands in the admin automation log", async () => {
    const failurePayload = JSON.stringify({
      eventId: `e2e-failure-${Date.now()}`,
      eventType: "borrow_request",
      requestId: "e2e-failure-request",
      toolName: "Failure Path Smoke Test",
      category: "power-tools",
      status: "approved",
      borrower: { email: borrower.email, name: fullName(borrower) },
      owner: { email: owner.email, name: fullName(owner) },
    });
    const timestamp = nowSeconds();
    const signature = hmac(timestamp, canonicalJson(JSON.parse(failurePayload)));
    const startedAt = Date.now();

    // Take Mailpit down so the Send Email node exhausts its retries and fails the workflow.
    dockerCompose(["stop", "mailpit"]);
    let webhookStatus = 0;
    try {
      const response = await fetch("http://localhost:5678/webhook/lendloop/request-notification", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": signature,
        },
        body: failurePayload,
      });
      webhookStatus = response.status;
    } finally {
      dockerCompose(["start", "mailpit"]);
    }
    expect(webhookStatus).toBe(500);

    // The Error Trigger workflow reports the failure to Convex (and emails the admin).
    let incident: AdminAutomationEvent | undefined;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const events = await adminEvents();
      incident = events.find(
        (event) =>
          event.eventType === "workflow_incident" &&
          event.createdAt >= startedAt &&
          (event.lastError ?? "").includes("Send notification email"),
      );
      if (incident) break;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    expect(incident, "Error Handler should record a workflow_incident event").toBeTruthy();
    expect(incident?.status).toBe("failed");
    expect(incident?.idempotencyKey).toContain("incident:LendLoop – Request Notifications:");

    // Admin notification email from the Error Handler arrives once Mailpit is back.
    const adminAlerts = await waitForMail(
      (message) =>
        message.Subject.includes("[LendLoop] Automation failure") &&
        recipients(message).includes(admin.email),
      { count: 1, timeoutMs: 25_000 },
    );
    expect(adminAlerts.length).toBeGreaterThanOrEqual(1);
    const alertText = await mailText(adminAlerts[0].ID);
    expect(alertText).toContain("LendLoop – Request Notifications");

    // Admin console query exposes the failure ("Needs attention").
    const attention = (await adminEvents()).filter((event) => event.status !== "sent");
    expect(attention.some((event) => event.eventType === "workflow_incident")).toBe(true);
    expect(seededLoanCountBeforeFailure).toBeGreaterThan(0);
  });
});
