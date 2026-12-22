import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { canonicalJson } from "../../shared/signing";
import {
  BASE_URL,
  CONVEX_SITE_URL,
  MAILPIT_URL,
  ROOT,
  account,
  clearMailpit,
  convexClientFor,
  dayOffset,
  expectConvexError,
  fullName,
  mailText,
  mailpitMessages,
  openSignedInPage,
  queryPage,
  recipients,
  resetDemoData,
  seedOverdueLoan,
  takeScreenshot,
  unauthenticatedConvexClient,
  waitForMail,
  webhookSecret,
  type MailSummary,
  type RawConvexClient,
} from "./helpers";

const OWNER = account("owner");
const BORROWER = account("borrower");
const ADMIN = account("admin");

const DRILL = "Cordless Hammer Drill";
const CHAIR = "Folding Camp Chair";
const TENT = "Two-Person Camping Tent";
const DRILL_DESCRIPTION =
  "18V cordless drill with two batteries, a charger and a 24-piece bit set. Perfect for shelves and curtain rails.";
const DRILL_DESCRIPTION_EDITED =
  "18V cordless drill with two batteries, a charger and a 24-piece bit set. Includes a masonry bit for brick walls.";
const CHAIR_DESCRIPTION = "Lightweight folding chair with a carry bag. Great for camping trips and picnics in the park.";
const TENT_DESCRIPTION = "Lightweight three-season tent for two, includes footprint and all stakes.";

function as<T>(value: unknown): T {
  return value as T;
}

interface PublicTool {
  name: string;
  category: string;
}

interface BrowseTool {
  _id: string;
  name: string;
  category: string;
  condition: string;
  description: string;
  ownerId: string;
  ownerName: string;
  ownerTrusted: boolean;
  availability: "available" | "unavailable";
  unavailableUntil: string | null;
  hasPendingRequestFromMe: boolean;
}

interface BorrowRequestSummary {
  _id: string;
  toolId: string;
  status: "pending" | "approved" | "declined" | "returned";
  startDate: string;
  endDate: string;
  ownerName?: string;
  borrowerName?: string;
}

interface AdminMember {
  _id: string;
  name: string;
  email: string;
  role: "user" | "admin";
  trustedLender: boolean;
}

function drillCard(page: Page) {
  return page.locator(`[data-testid="tool-card"][data-tool-name="${DRILL}"]`);
}

function incomingCard(page: Page, personName: string) {
  return page.locator('[data-testid="incoming-request-card"]').filter({ hasText: personName });
}

/** Toasts are role=status (success/info) or role=alert (errors); match either by their text. */
function toast(page: Page, text: string) {
  return page.locator('[role="status"], [role="alert"]').filter({ hasText: text }).first();
}

function memberRow(page: Page, email: string) {
  return page.locator('[data-testid="admin-members-table"] tbody tr').filter({ hasText: email });
}

test.describe.configure({ mode: "serial" });

test.describe("LendLoop neighbourhood lending journey", () => {
  let browser: Browser;
  let ownerContext: BrowserContext;
  let borrowerContext: BrowserContext;
  let adminContext: BrowserContext;
  let ownerPage: Page;
  let borrowerPage: Page;
  let adminPage: Page;
  let ownerClient: RawConvexClient;
  let borrowerClient: RawConvexClient;
  let adminClient: RawConvexClient;

  const d1 = dayOffset(1);
  const d2 = dayOffset(2);
  const d3 = dayOffset(3);
  const d4 = dayOffset(4);
  const d5 = dayOffset(5);
  const d8 = dayOffset(8);
  const d10 = dayOffset(10);

  let ownerUserId = "";
  let borrowerUserId = "";
  let adminUserId = "";
  let drillId = "";
  let chairId = "";
  let borrowerRequestId = "";
  let adminRequestId = "";

  test.beforeAll(async ({ browser: fixtureBrowser }) => {
    browser = fixtureBrowser;
    resetDemoData();
    await clearMailpit();

    // The overdue demo loan belongs to two synthetic "seed" members so the
    // three interactive test accounts start with clean listings and requests.
    seedOverdueLoan({
      ownerClerkId: "seed-overdue-owner",
      ownerEmail: "seed.owner@example.com",
      ownerName: "Sage Seed",
      borrowerClerkId: "seed-overdue-borrower",
      borrowerEmail: "seed.borrower@example.com",
      borrowerName: "Sam Seed",
      toolName: TENT,
      category: "camping",
      condition: "good",
      description: TENT_DESCRIPTION,
      startDate: dayOffset(-5),
      endDate: dayOffset(-3),
    });

    ({ context: ownerContext, page: ownerPage } = await openSignedInPage(browser, OWNER));
    ({ context: borrowerContext, page: borrowerPage } = await openSignedInPage(browser, BORROWER));
    ({ context: adminContext, page: adminPage } = await openSignedInPage(browser, ADMIN));

    ownerClient = await convexClientFor(ownerPage);
    borrowerClient = await convexClientFor(borrowerPage);
    adminClient = await convexClientFor(adminPage);

    const members = await queryPage<AdminMember>(adminClient, "users:listForAdmin");
    ownerUserId = members.find((member) => member.email === OWNER.email)?._id ?? "";
    borrowerUserId = members.find((member) => member.email === BORROWER.email)?._id ?? "";
    adminUserId = members.find((member) => member.email === ADMIN.email)?._id ?? "";
  });

  test.afterAll(async () => {
    await ownerContext?.close();
    await borrowerContext?.close();
    await adminContext?.close();
  });

  test("1 · signed-in identities and navigation reflect server-derived roles", async () => {
    await expect(ownerPage.getByTestId("profile-name")).toHaveText(fullName(OWNER));
    await expect(borrowerPage.getByTestId("profile-name")).toHaveText(fullName(BORROWER));
    await expect(adminPage.getByTestId("profile-name")).toHaveText(fullName(ADMIN));

    await expect(borrowerPage.locator("aside nav")).not.toContainText("Admin");
    await expect(ownerPage.locator("aside nav")).not.toContainText("Admin");
    await expect(adminPage.locator("aside nav")).toContainText("Admin");

    const members = await queryPage<AdminMember>(adminClient, "users:listForAdmin");
    expect(members.find((member) => member._id === adminUserId)).toMatchObject({ role: "admin", email: ADMIN.email });
    expect(members.find((member) => member._id === ownerUserId)).toMatchObject({ role: "user", email: OWNER.email });
    expect(members.find((member) => member._id === borrowerUserId)).toMatchObject({ role: "user", email: BORROWER.email });
  });

  test("2 · owner validates, creates, edits and lists tools", async () => {
    await ownerPage.goto("/dashboard/listings", { waitUntil: "domcontentloaded" });
    // A fresh owner starts with the proper empty state.
    await expect(ownerPage.getByText("You haven't listed anything yet")).toBeVisible();

    await ownerPage.getByRole("button", { name: "List your first tool" }).click();
    const dialog = ownerPage.getByRole("dialog");
    await expect(dialog).toBeVisible();

    // Client-side validation: empty submit shows field errors and creates nothing.
    await dialog.getByRole("button", { name: "Publish listing" }).click();
    await expect(dialog.getByText("Give your tool a name")).toBeVisible();
    await expect(dialog.getByText("Pick a category.")).toBeVisible();
    await expect(dialog.getByText("Pick the condition.")).toBeVisible();
    await expect(dialog.getByText(/Add a short description/)).toBeVisible();

    await dialog.getByLabel("Tool name").fill(DRILL);
    await dialog.getByLabel("Category").selectOption("power-tools");
    await dialog.getByLabel("Condition").selectOption("like-new");
    await dialog.getByLabel("Short description").fill(DRILL_DESCRIPTION);
    await dialog.getByRole("button", { name: "Publish listing" }).click();

    await expect(dialog).toBeHidden();
    await expect(toast(ownerPage, "Tool listed")).toBeVisible();
    await expect(ownerPage.locator(`[data-testid="listing-card"][data-tool-name="${DRILL}"]`)).toBeVisible();

    // Edit the listing: condition and description change, name stays.
    await ownerPage.getByRole("button", { name: `Edit ${DRILL}` }).click();
    const editDialog = ownerPage.getByRole("dialog");
    await expect(editDialog).toBeVisible();
    await expect(editDialog.getByLabel("Tool name")).toHaveValue(DRILL);
    await editDialog.getByLabel("Condition").selectOption("good");
    await editDialog.getByLabel("Short description").fill(DRILL_DESCRIPTION_EDITED);
    await editDialog.getByRole("button", { name: "Save changes" }).click();
    await expect(editDialog).toBeHidden();
    await expect(toast(ownerPage, "Listing updated")).toBeVisible();
    const drillListing = ownerPage.locator(`[data-testid="listing-card"][data-tool-name="${DRILL}"]`);
    await expect(drillListing).toContainText("Power tools · Good");
    await expect(drillListing).toContainText("masonry bit");

    // Second listing, used later to prove admins can remove any listing.
    await ownerPage.getByRole("button", { name: "List a tool" }).click();
    const createDialog = ownerPage.getByRole("dialog");
    await createDialog.getByLabel("Tool name").fill(CHAIR);
    await createDialog.getByLabel("Category").selectOption("camping");
    await createDialog.getByLabel("Condition").selectOption("good");
    await createDialog.getByLabel("Short description").fill(CHAIR_DESCRIPTION);
    await createDialog.getByRole("button", { name: "Publish listing" }).click();
    await expect(createDialog).toBeHidden();
    await expect(ownerPage.locator(`[data-testid="listing-card"][data-tool-name="${CHAIR}"]`)).toBeVisible();
    await expect(ownerPage.getByTestId("listing-card")).toHaveCount(2);

    await takeScreenshot(ownerPage, "05-owner-listings.png");

    const tools = await queryPage<BrowseTool>(borrowerClient, "tools:listAll");
    drillId = tools.find((tool) => tool.name === DRILL)?._id ?? "";
    chairId = tools.find((tool) => tool.name === CHAIR)?._id ?? "";
    expect(drillId).not.toBe("");
    expect(chairId).not.toBe("");
    expect(tools.find((tool) => tool._id === drillId)).toMatchObject({
      ownerName: fullName(OWNER),
      availability: "available",
      condition: "good",
      description: DRILL_DESCRIPTION_EDITED,
    });
  });

  test("3 · public landing page is unauthenticated, read-only, and leaks no owner details", async () => {
    const publicContext = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const publicPage = await publicContext.newPage();
    await publicPage.goto("/", { waitUntil: "domcontentloaded" });

    const heading = publicPage.getByRole("heading", { level: 1 });
    await expect(heading).toContainText("Borrow what you need.");
    await expect(heading).toContainText("Lend what you don't.");
    await expect(publicPage.getByText("LendLoop").first()).toBeVisible();
    await expect(publicPage.getByRole("button", { name: /Sign in to lend or borrow/i }).first()).toBeVisible();

    const list = publicPage.getByTestId("public-tool-list");
    await expect(list).toBeVisible();
    await expect(publicPage.getByTestId("public-tool-count")).toHaveText("2 tools available");
    await expect(list.getByText(DRILL, { exact: true })).toBeVisible();
    await expect(list.getByText(CHAIR, { exact: true })).toBeVisible();
    await expect(list.getByText("Power tools", { exact: true })).toBeVisible();
    await expect(list.getByText("Camping", { exact: true })).toBeVisible();

    // The tent has an active loan, so it must not appear on the public board.
    const bodyText = await publicPage.locator("body").innerText();
    expect(bodyText).not.toContain(TENT);
    // No owner PII, descriptions, conditions or emails anywhere on the public page.
    for (const secret of [
      "Olivia",
      "Ben Borrower",
      "Avery",
      "Sage Seed",
      "Sam Seed",
      "@example.com",
      "lendloop.owner",
      "18V",
      "masonry",
      "folding chair with a carry bag",
      "Like new",
    ]) {
      expect(bodyText).not.toContain(secret);
    }
    const cardTexts = await publicPage.getByTestId("public-tool-card").allInnerTexts();
    expect(cardTexts).toHaveLength(2);
    for (const text of cardTexts) {
      expect(text).not.toMatch(/olivia|owner|@|18v|camping tent/i);
    }

    await takeScreenshot(publicPage, "01-public-landing.png", { fullPage: true });

    // The public Convex query projects ONLY name and category — no document ids or owner fields.
    const projected = await queryPage<PublicTool>(unauthenticatedConvexClient(), "tools:listPublic");
    expect(projected.map((tool) => tool.name).sort()).toEqual([CHAIR, DRILL].sort());
    for (const tool of projected) {
      expect(Object.keys(tool).sort()).toEqual(["category", "name"]);
    }
    const rawProjection = JSON.stringify(projected);
    for (const forbidden of ["_id", "owner", "description", "condition", "email", "Olivia", "@"]) {
      expect(rawProjection.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }

    // Sign-in button is wired to Clerk.
    await publicPage.getByRole("button", { name: /Sign in to lend or borrow/i }).first().click();
    await publicPage.waitForURL(/\/sign-in/, { timeout: 30_000 });
    await expect(publicPage.locator('input[name="identifier"]')).toBeVisible({ timeout: 30_000 });
    await expect(publicPage.getByText("LendLoop").first()).toBeVisible();

    // The single Clerk card must be horizontally centred in the viewport (no left/right drift).
    const cardOffset = async () =>
      publicPage.evaluate(() => {
        const card = document.querySelector(".cl-card");
        if (!card) return null;
        const rect = card.getBoundingClientRect();
        return rect.left + rect.width / 2 - document.documentElement.clientWidth / 2;
      });
    const signInOffset = await cardOffset();
    expect(signInOffset, "Clerk sign-in card should be centred").not.toBeNull();
    expect(Math.abs(signInOffset ?? 99)).toBeLessThanOrEqual(1.5);

    // Sign-up shares the same centred single-card layout.
    await publicPage.goto("/sign-up", { waitUntil: "domcontentloaded" });
    await publicPage.locator(".cl-card").waitFor({ timeout: 30_000 });
    const signUpOffset = await cardOffset();
    expect(signUpOffset, "Clerk sign-up card should be centred").not.toBeNull();
    expect(Math.abs(signUpOffset ?? 99)).toBeLessThanOrEqual(1.5);
    await publicContext.close();

    // Mobile layout of the public page.
    const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileContext.newPage();
    await mobilePage.goto("/", { waitUntil: "domcontentloaded" });
    await expect(mobilePage.getByRole("heading", { level: 1 })).toContainText("Borrow what you need.");
    await expect(mobilePage.getByTestId("public-tool-list")).toBeVisible();
    await takeScreenshot(mobilePage, "02-public-mobile.png", { fullPage: true });
    await mobileContext.close();
  });

  test("4 · unauthenticated route access and Convex calls fail server-side", async () => {
    const anonymousContext = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const anonymousPage = await anonymousContext.newPage();
    await anonymousPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await anonymousPage.waitForURL(/\/sign-in/, { timeout: 30_000 });
    const bodyText = await anonymousPage.locator("body").innerText();
    expect(bodyText).not.toContain("My listings");
    expect(bodyText).not.toContain("Incoming requests");
    await anonymousContext.close();

    // The HTTP response itself is a redirect, not the dashboard HTML.
    const response = await fetch(`${BASE_URL}/dashboard/listings`, { redirect: "manual", headers: { Accept: "text/html" } });
    expect([302, 307, 308]).toContain(response.status);
    expect(response.headers.get("location") ?? "").toMatch(/sign-in|clerk/i);

    const anon = unauthenticatedConvexClient();
    await expectConvexError(anon.query("tools:listAll", {}), "UNAUTHENTICATED");
    await expectConvexError(anon.query("borrowRequests:listMineAsBorrower", {}), "UNAUTHENTICATED");
    await expectConvexError(anon.query("borrowRequests:listIncoming", {}), "UNAUTHENTICATED");
    // users.current is the one tolerant query: it returns null for signed-out visitors so the landing page can boot.
    await expect(anon.query("users:current")).resolves.toBeNull();
    await expectConvexError(
      anon.mutation("tools:create", {
        name: "Anonymous tool",
        category: "other",
        condition: "good",
        description: "This must never be created without a session.",
      }),
      "UNAUTHENTICATED",
    );
    await expectConvexError(anon.mutation("users:ensureUser"), "UNAUTHENTICATED");

    // Nothing leaked through: the board still has only the owner's two tools (plus the unavailable tent).
    const tools = await queryPage<BrowseTool>(borrowerClient, "tools:listAll");
    expect(tools.some((tool) => tool.name === "Anonymous tool")).toBe(false);
  });

  test("5 · RBAC: normal users cannot edit/remove listings, read admin data, or forge roles", async () => {
    // Another user cannot edit or remove the owner's listing.
    await expectConvexError(
      borrowerClient.mutation("tools:update", {
        toolId: drillId,
        name: "Hijacked drill",
        category: "power-tools",
        condition: "good",
        description: "Trying to edit a listing that belongs to someone else.",
      }),
      "FORBIDDEN",
      /only edit your own listings/i,
    );
    await expectConvexError(borrowerClient.mutation("tools:remove", { toolId: drillId }), "FORBIDDEN", /only remove your own/i);

    // Admins may remove listings but may not rewrite other people's content.
    await expectConvexError(
      adminClient.mutation("tools:update", {
        toolId: drillId,
        name: "Admin edited drill",
        category: "power-tools",
        condition: "good",
        description: "Admins can remove listings but should never be able to edit them.",
      }),
      "FORBIDDEN",
      /only edit your own listings/i,
    );

    // Client-supplied ownerId / role fields are rejected by Convex argument validation.
    await expect(
      borrowerClient.mutation("tools:create", {
        name: "Forged owner tool",
        category: "other",
        condition: "good",
        description: "Attempting to inject an ownerId from the client.",
        ownerId: ownerUserId,
      }),
    ).rejects.toThrow();
    await expect(borrowerClient.mutation("users:ensureUser", { role: "admin" })).rejects.toThrow();
    const borrowerProfile = as<{ role: string; email: string }>(await borrowerClient.query("users:current"));
    expect(borrowerProfile).toMatchObject({ role: "user", email: BORROWER.email });

    // Admin-only queries and mutations reject normal users.
    await expectConvexError(borrowerClient.query("borrowRequests:listAllLoans", {}), "FORBIDDEN");
    await expectConvexError(borrowerClient.query("users:listForAdmin", {}), "FORBIDDEN");
    await expectConvexError(borrowerClient.query("automation:listForAdmin", {}), "FORBIDDEN");
    await expectConvexError(
      borrowerClient.mutation("users:setTrustedLender", { userId: borrowerUserId, trustedLender: true }),
      "FORBIDDEN",
    );

    // Even an admin cannot self-grant the Trusted Lender badge via setTrustedLender.
    await expectConvexError(
      adminClient.mutation("users:setTrustedLender", { userId: adminUserId, trustedLender: true }),
      "VALIDATION",
      /cannot change your own/i,
    );

    const tools = await queryPage<BrowseTool>(borrowerClient, "tools:listAll");
    expect(tools).toHaveLength(3);
    expect(tools.find((tool) => tool._id === drillId)).toMatchObject({
      name: DRILL,
      description: DRILL_DESCRIPTION_EDITED,
      ownerId: ownerUserId,
    });
  });

  test("6 · borrower requests a tool and the n8n workflow emails both parties", async () => {
    await borrowerPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(borrowerPage.getByTestId("tool-grid")).toBeVisible();
    await expect(borrowerPage.getByTestId("tool-card")).toHaveCount(3);
    await expect(drillCard(borrowerPage)).toHaveAttribute("data-availability", "available");
    const tentCard = borrowerPage.locator(`[data-testid="tool-card"][data-tool-name="${TENT}"]`);
    await expect(tentCard).toHaveAttribute("data-availability", "unavailable");
    await expect(tentCard.getByRole("button", { name: "Currently on loan" })).toBeDisabled();

    await takeScreenshot(borrowerPage, "03-browse-tools.png");

    // Open the request dialog and prove invalid date ranges cannot be submitted.
    await drillCard(borrowerPage).getByRole("button", { name: "Request to borrow" }).click();
    const dialog = borrowerPage.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.locator('input[name="startDate"]').fill(d3);
    await dialog.locator('input[name="endDate"]').fill(d1);
    await expect(dialog.getByText(/Pick a start and end date within the next 90 days/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Send request" })).toBeDisabled();

    // Valid range: tomorrow through day +3.
    await dialog.locator('input[name="startDate"]').fill(d1);
    await dialog.locator('input[name="endDate"]').fill(d3);
    await expect(dialog.getByText(/3 days/)).toBeVisible();
    await takeScreenshot(borrowerPage, "04-request-modal.png");
    await dialog.getByRole("button", { name: "Send request" }).click();

    await expect(dialog).toBeHidden();
    await expect(toast(borrowerPage, "Borrow request sent")).toBeVisible();
    await expect(drillCard(borrowerPage).getByRole("button", { name: "Request pending" })).toBeDisabled();

    const myRequests = await queryPage<BorrowRequestSummary>(borrowerClient, "borrowRequests:listMineAsBorrower");
    const request = myRequests.find((candidate) => candidate.toolId === drillId);
    expect(request, "request should exist").toBeTruthy();
    borrowerRequestId = request?._id ?? "";
    expect(request).toMatchObject({ status: "pending", startDate: d1, endDate: d3 });

    // Notification emails: lender gets the actionable email, borrower gets a receipt.
    const ownerMail = await waitForMail(
      (message) => message.Subject === `New request: ${fullName(BORROWER)} wants to borrow your ${DRILL}`,
      { count: 1 },
    );
    expect(recipients(ownerMail[0])).toEqual([OWNER.email]);
    expect(ownerMail[0].From.Address).toBe("lendloop@local.test");
    expect(await mailText(ownerMail[0].ID)).toContain(`Request reference: ${borrowerRequestId}`);

    const borrowerMail = await waitForMail((message) => message.Subject === `Request sent: ${DRILL}`, { count: 1 });
    expect(recipients(borrowerMail[0])).toEqual([BORROWER.email]);
    expect(recipients(borrowerMail[0])).not.toContain(OWNER.email);

    // The outbox event is recorded as sent and the borrower's view updates live.
    await borrowerPage.goto("/dashboard/requests", { waitUntil: "domcontentloaded" });
    const borrowerRequestsList = borrowerPage.getByTestId("my-requests-list");
    await expect(borrowerRequestsList).toContainText(DRILL);
    await expect(borrowerRequestsList).toContainText("Pending");
    await expect(borrowerRequestsList).toContainText("Request notification sent", { timeout: 25_000 });
  });

  test("7 · overlapping loans are blocked, decisions belong to the lender, and statuses update live", async () => {
    // Admin acts as a second neighbour and asks for overlapping dates while the first request is pending.
    await adminPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await drillCard(adminPage).getByRole("button", { name: "Request to borrow" }).click();
    const adminDialog = adminPage.getByRole("dialog");
    await adminDialog.locator('input[name="startDate"]').fill(d2);
    await adminDialog.locator('input[name="endDate"]').fill(d4);
    await adminDialog.getByRole("button", { name: "Send request" }).click();
    await expect(adminDialog).toBeHidden();
    await expect(toast(adminPage, "Borrow request sent")).toBeVisible();

    const adminRequests = await queryPage<BorrowRequestSummary>(adminClient, "borrowRequests:listMineAsBorrower");
    adminRequestId = adminRequests.find((candidate) => candidate.toolId === drillId && candidate.status === "pending")?._id ?? "";
    expect(adminRequestId).not.toBe("");
    expect(adminRequestId).not.toBe(borrowerRequestId);

    // Same borrower asking twice for overlapping dates is rejected as a duplicate pending request.
    await expectConvexError(
      adminClient.mutation("borrowRequests:create", { toolId: drillId, startDate: d3, endDate: d5 }),
      "CONFLICT",
      /already have a pending request/i,
    );

    // Owner sees both pending requests (screenshot), then approves the borrower's request.
    await ownerPage.goto("/dashboard/incoming", { waitUntil: "domcontentloaded" });
    await expect(ownerPage.getByTestId("incoming-request-card")).toHaveCount(2);
    await expect(incomingCard(ownerPage, fullName(BORROWER))).toHaveAttribute("data-status", "pending");
    await expect(incomingCard(ownerPage, fullName(ADMIN))).toHaveAttribute("data-status", "pending");
    await expect(incomingCard(ownerPage, fullName(BORROWER))).toContainText("Request notification sent", { timeout: 25_000 });
    await takeScreenshot(ownerPage, "06-owner-incoming.png");

    await incomingCard(ownerPage, fullName(BORROWER)).getByRole("button", { name: "Approve" }).click();
    await expect(toast(ownerPage, "Request approved")).toBeVisible();
    await expect(incomingCard(ownerPage, fullName(BORROWER))).toHaveAttribute("data-status", "approved");

    // Borrower's open page updates in realtime without a reload.
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText("Approved", { timeout: 15_000 });
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText("Approval notification sent", {
      timeout: 25_000,
    });

    const approvedMail = await waitForMail((message) => message.Subject === `Approved: ${DRILL} is ready to arrange`, {
      count: 1,
    });
    expect(recipients(approvedMail[0])).toEqual([BORROWER.email]);
    expect(await mailText(approvedMail[0].ID)).toContain(`Request reference: ${borrowerRequestId}`);

    // Approving the overlapping request is refused server-side and surfaces in the card.
    const adminIncoming = incomingCard(ownerPage, fullName(ADMIN));
    await adminIncoming.getByRole("button", { name: "Approve" }).click();
    await expect(adminIncoming.getByRole("alert")).toContainText(/overlaps these dates/i);
    await expect(toast(ownerPage, "Couldn't approve request")).toBeVisible();
    await expect(adminIncoming).toHaveAttribute("data-status", "pending");

    // Creating an overlapping request while an approved loan exists is rejected before insert.
    await expectConvexError(
      adminClient.mutation("borrowRequests:create", { toolId: drillId, startDate: d2, endDate: d4 }),
      "DATE_CONFLICT",
      /already booked/i,
    );

    // The owner declines the overlapping request; admin's list and inbox update.
    await adminIncoming.getByRole("button", { name: "Decline" }).click();
    await expect(toast(ownerPage, "Request declined")).toBeVisible();
    await expect(adminIncoming).toHaveAttribute("data-status", "declined");

    await adminPage.goto("/dashboard/requests", { waitUntil: "domcontentloaded" });
    const adminRequestList = adminPage.getByTestId("my-requests-list");
    await expect(adminRequestList).toContainText(DRILL);
    await expect(adminRequestList).toContainText("Declined");
    await expect(adminRequestList).toContainText("Decline notification sent", { timeout: 25_000 });

    const declinedMail = await waitForMail((message) => message.Subject === `Update on your request for ${DRILL}`, {
      count: 1,
    });
    expect(recipients(declinedMail[0])).toEqual([ADMIN.email]);

    // Request-level RBAC: only the lender may decide or mark returned — not the borrower, not an admin, not anonymous.
    await expectConvexError(
      borrowerClient.mutation("borrowRequests:approve", { requestId: borrowerRequestId }),
      "FORBIDDEN",
      /only the lender/i,
    );
    await expectConvexError(
      borrowerClient.mutation("borrowRequests:markReturned", { requestId: borrowerRequestId }),
      "FORBIDDEN",
      /only the lender/i,
    );
    await expectConvexError(
      adminClient.mutation("borrowRequests:markReturned", { requestId: borrowerRequestId }),
      "FORBIDDEN",
      /only the lender/i,
    );
    await expectConvexError(
      adminClient.mutation("borrowRequests:decline", { requestId: borrowerRequestId }),
      "FORBIDDEN",
      /only the lender/i,
    );
    await expectConvexError(
      ownerClient.mutation("borrowRequests:markReturned", { requestId: adminRequestId }),
      "CONFLICT",
      /only approved loans/i,
    );
    await expectConvexError(
      unauthenticatedConvexClient().mutation("borrowRequests:approve", { requestId: borrowerRequestId }),
      "UNAUTHENTICATED",
    );

    // Server-side date validation (the UI blocks these too, but the server is the source of truth).
    await expectConvexError(
      ownerClient.mutation("borrowRequests:create", { toolId: drillId, startDate: d8, endDate: d10 }),
      "FORBIDDEN",
      /own tool/i,
    );
    await expectConvexError(
      borrowerClient.mutation("borrowRequests:create", { toolId: chairId, startDate: dayOffset(-2), endDate: d1 }),
      "VALIDATION",
      /cannot be in the past/i,
    );
    await expectConvexError(
      borrowerClient.mutation("borrowRequests:create", { toolId: chairId, startDate: d5, endDate: d4 }),
      "VALIDATION",
      /end date must be on or after/i,
    );
    await expectConvexError(
      borrowerClient.mutation("borrowRequests:create", { toolId: chairId, startDate: d1, endDate: dayOffset(100) }),
      "VALIDATION",
      /at most 90 days/i,
    );

    // An approved loan makes the tool unavailable everywhere and hides it from the public board.
    const browse = await queryPage<BrowseTool>(borrowerClient, "tools:listAll");
    expect(browse.find((tool) => tool._id === drillId)).toMatchObject({
      availability: "unavailable",
      unavailableUntil: d3,
    });
    const publicTools = await queryPage<PublicTool>(unauthenticatedConvexClient(), "tools:listPublic");
    expect(publicTools.map((tool) => tool.name)).toEqual([CHAIR]);

    await borrowerPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(drillCard(borrowerPage)).toHaveAttribute("data-availability", "unavailable");
    await expect(drillCard(borrowerPage).getByRole("button", { name: "Currently on loan" })).toBeDisabled();
  });

  test("8 · marking a loan returned updates status, availability and emails in realtime", async () => {
    // The borrower watches their requests page while the owner marks the loan returned.
    await borrowerPage.goto("/dashboard/requests", { waitUntil: "domcontentloaded" });
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText(DRILL);
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText("Approved");

    await ownerPage.goto("/dashboard/incoming", { waitUntil: "domcontentloaded" });
    const borrowerIncoming = incomingCard(ownerPage, fullName(BORROWER));
    await borrowerIncoming.getByRole("button", { name: "Mark returned" }).click();
    await expect(toast(ownerPage, "Loan marked as returned")).toBeVisible();
    await expect(borrowerIncoming).toHaveAttribute("data-status", "returned");

    // No reload on the borrower's page: Convex pushes the update live.
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText("Returned", { timeout: 15_000 });
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText(/Returned [A-Z][a-z]{2} \d{1,2}, \d{1,2}:\d{2}/);
    await expect(borrowerPage.getByTestId("my-requests-list")).toContainText("Return confirmation sent", {
      timeout: 25_000,
    });
    await takeScreenshot(borrowerPage, "07-my-requests.png");

    const returnedOwnerMail = await waitForMail(
      (message) => message.Subject === `Returned: ${DRILL} is back on the board`,
      { count: 1 },
    );
    expect(recipients(returnedOwnerMail[0])).toEqual([OWNER.email]);
    const returnedBorrowerMail = await waitForMail((message) => message.Subject === `Thanks for returning ${DRILL}`, {
      count: 1,
    });
    expect(recipients(returnedBorrowerMail[0])).toEqual([BORROWER.email]);

    const browse = await queryPage<BrowseTool>(borrowerClient, "tools:listAll");
    expect(browse.find((tool) => tool._id === drillId)).toMatchObject({
      availability: "available",
      unavailableUntil: null,
    });
    const publicTools = await queryPage<PublicTool>(unauthenticatedConvexClient(), "tools:listPublic");
    expect(publicTools.map((tool) => tool.name).sort()).toEqual([CHAIR, DRILL].sort());

    // Marking an already returned loan fails cleanly.
    await expectConvexError(
      ownerClient.mutation("borrowRequests:markReturned", { requestId: borrowerRequestId }),
      "CONFLICT",
      /already been marked as returned/i,
    );
  });

  test("9 · admin removes any listing, grants Trusted Lender, and non-admins see no admin controls", async () => {
    await adminPage.goto("/dashboard/admin", { waitUntil: "domcontentloaded" });
    await expect(adminPage.getByRole("heading", { name: "Admin console" })).toBeVisible();
    const loansTable = adminPage.getByTestId("admin-loans-table");
    await expect(loansTable).toContainText(DRILL);
    await expect(loansTable).toContainText(fullName(OWNER));
    await expect(loansTable).toContainText(fullName(BORROWER));
    await expect(loansTable).toContainText(/Returned/);
    await expect(loansTable).toContainText(/Declined/);
    await takeScreenshot(adminPage, "08-admin-loans.png");

    // Listings tab: remove the owner's second listing as an admin.
    await adminPage.getByRole("tab", { name: "Listings" }).click();
    const listingList = adminPage.getByTestId("admin-listings-list");
    await expect(listingList).toContainText(CHAIR);
    await adminPage.getByRole("button", { name: `Remove ${CHAIR}` }).click();
    const removeDialog = adminPage.getByRole("dialog");
    await expect(removeDialog.getByRole("heading", { name: `Remove ${CHAIR}?` })).toBeVisible();
    await removeDialog.getByRole("button", { name: "Remove listing" }).click();
    await expect(removeDialog).toBeHidden();
    await expect(toast(adminPage, "Listing removed")).toBeVisible();
    await expect(adminPage.getByRole("button", { name: `Remove ${CHAIR}` })).toHaveCount(0);
    await expect(adminPage.getByRole("button", { name: `Remove ${DRILL}` })).toBeVisible();

    const afterRemoval = await queryPage<BrowseTool>(borrowerClient, "tools:listAll");
    expect(afterRemoval.some((tool) => tool._id === chairId)).toBe(false);
    const ownerListings = await queryPage<{ name: string }>(ownerClient, "tools:listMine");
    expect(ownerListings.map((tool) => tool.name)).toEqual([DRILL]);
    await ownerPage.goto("/dashboard/listings", { waitUntil: "domcontentloaded" });
    await expect(ownerPage.getByTestId("listing-card")).toHaveCount(1);
    await expect(ownerPage.locator(`[data-testid="listing-card"][data-tool-name="${CHAIR}"]`)).toHaveCount(0);

    // Members tab: grant the Trusted Lender badge.
    await adminPage.getByRole("tab", { name: "Members" }).click();
    const ownerRow = memberRow(adminPage, OWNER.email);
    await expect(ownerRow).toContainText(fullName(OWNER));
    await ownerRow.getByRole("button", { name: `Mark ${fullName(OWNER)} as Trusted Lender` }).click();
    await expect(toast(adminPage, "Trusted Lender badge granted")).toBeVisible();
    await expect(ownerRow).toContainText("Trusted Lender");
    await expect(ownerRow.getByRole("button", { name: `Revoke Trusted Lender for ${fullName(OWNER)}` })).toBeVisible();
    await expect(memberRow(adminPage, ADMIN.email).getByRole("button", { name: /Trusted Lender/ })).toHaveCount(0);
    await takeScreenshot(adminPage, "10-admin-members.png");

    // The badge is now visible on the owner's listing to borrowers, and on the owner's own sidebar.
    await borrowerPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(drillCard(borrowerPage)).toContainText("Trusted Lender");
    await ownerPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(ownerPage.locator("aside")).toContainText("Trusted Lender");

    // Non-admins hitting the admin URL see only the access-denied state and no admin controls.
    await borrowerPage.goto("/dashboard/admin", { waitUntil: "domcontentloaded" });
    await expect(borrowerPage.getByText("Admins only")).toBeVisible();
    await expect(borrowerPage.getByRole("tablist")).toHaveCount(0);
    await expect(borrowerPage.getByTestId("admin-loans-table")).toHaveCount(0);
    await expect(borrowerPage.getByTestId("admin-members-table")).toHaveCount(0);
    await expect(borrowerPage.getByRole("button", { name: /Trusted Lender/ })).toHaveCount(0);
    await expect(borrowerPage.locator("aside nav")).not.toContainText("Admin");
    await expect(borrowerPage.getByRole("button", { name: `Remove ${DRILL}` })).toHaveCount(0);
  });

  test("10 · automation activity is visible on loans, and failed events surface to admins", async () => {
    await borrowerPage.goto("/dashboard/requests", { waitUntil: "domcontentloaded" });
    const timeline = borrowerPage.getByTestId("my-requests-list");
    await expect(timeline).toContainText("Automation activity");
    for (const entry of ["Request notification sent", "Approval notification sent", "Return confirmation sent"]) {
      await expect(timeline).toContainText(entry, { timeout: 20_000 });
    }

    // Simulate an n8n Error Handler report so admins can see a failed event in the console.
    const secret = webhookSecret();
    const incidentBody = JSON.stringify({
      workflowName: "LendLoop – Overdue Reminders",
      executionId: `e2e-demo-${Date.now()}`,
      failedNode: "Send overdue reminder email",
      errorMessage: "Simulated SMTP outage for demo: connection refused by mailpit",
    });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${canonicalJson(JSON.parse(incidentBody))}`)
      .digest("hex");
    const incidentResponse = await fetch(`${CONVEX_SITE_URL}/automation/incidents`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-lendloop-timestamp": timestamp,
        "x-lendloop-signature": signature,
      },
      body: incidentBody,
    });
    expect(incidentResponse.status).toBe(200);
    expect(await incidentResponse.json()).toMatchObject({ ok: true, deduplicated: false });

    await adminPage.goto("/dashboard/admin", { waitUntil: "domcontentloaded" });
    await adminPage.getByRole("tab", { name: "Automation" }).click();
    const automationList = adminPage.getByTestId("automation-events-list");
    await expect(automationList).toBeVisible();
    const failedIncident = automationList.locator('[data-testid="automation-event"][data-event-type="workflow_incident"]');
    await expect(failedIncident).toHaveCount(1);
    await expect(failedIncident).toHaveAttribute("data-event-status", "failed");
    await expect(failedIncident).toContainText("Simulated SMTP outage");
    await expect(failedIncident).toContainText("Send overdue reminder email");
    const sentEvents = automationList.locator('[data-testid="automation-event"][data-event-status="sent"]');
    expect(await sentEvents.count()).toBeGreaterThanOrEqual(4);

    await adminPage.getByRole("button", { name: "Needs attention" }).click();
    await expect(automationList.locator('[data-testid="automation-event"]')).toHaveCount(1);
    await expect(automationList.locator('[data-testid="automation-event"][data-event-status="sent"]')).toHaveCount(0);
    await expect(failedIncident).toBeVisible();
    await takeScreenshot(adminPage, "09-admin-automation.png");

    // Mailpit's own UI shows the captured notification emails.
    const mailContext = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const mailPage = await mailContext.newPage();
    await mailPage.goto(MAILPIT_URL, { waitUntil: "domcontentloaded" });
    const inboxReady = await mailPage
      .getByText(`New request: ${fullName(BORROWER)} wants to borrow your ${DRILL}`)
      .first()
      .waitFor({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    if (inboxReady) {
      await takeScreenshot(mailPage, "11-mailpit-inbox.png", { fullPage: false });
    }
    const messages = await mailpitMessages();
    const subjects = messages.map((message: MailSummary) => message.Subject);
    expect(subjects).toEqual(
      expect.arrayContaining([
        `New request: ${fullName(BORROWER)} wants to borrow your ${DRILL}`,
        `Request sent: ${DRILL}`,
        `Approved: ${DRILL} is ready to arrange`,
        `Update on your request for ${DRILL}`,
        `Returned: ${DRILL} is back on the board`,
        `Thanks for returning ${DRILL}`,
      ]),
    );
    for (const message of messages) {
      expect(recipients(message).every((address) => address.endsWith("@example.com"))).toBe(true);
    }
    await mailContext.close();

    // Mobile dashboard screenshot using the cached borrower session.
    const storagePath = path.join(ROOT, ".local", "storage", "borrower.json");
    if (fs.existsSync(storagePath)) {
      const mobileContext = await browser.newContext({
        baseURL: BASE_URL,
        viewport: { width: 390, height: 844 },
        storageState: storagePath,
      });
      const mobilePage = await mobileContext.newPage();
      await mobilePage.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await mobilePage.getByTestId("tool-grid").waitFor({ timeout: 30_000 });
      await takeScreenshot(mobilePage, "12-mobile-dashboard.png", { fullPage: false });
      await mobileContext.close();
    }
  });

  test("11 · signing out returns to the public page and ends the dashboard session", async () => {
    const storagePath = path.join(ROOT, ".local", "storage", "borrower.json");
    test.skip(!fs.existsSync(storagePath), "No cached borrower session available to sign out with");

    // Use a copy of the cached session so the sign-out is isolated to this context.
    const context = await browser.newContext({
      baseURL: BASE_URL,
      viewport: { width: 1366, height: 900 },
      storageState: storagePath,
    });
    const page = await context.newPage();
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("profile-name")).toHaveText(fullName(BORROWER), { timeout: 30_000 });

    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL((url) => url.pathname === "/" && url.search === "", { timeout: 30_000 });
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Borrow what you need.");
    await expect(page.getByRole("button", { name: /Sign in to lend or borrow/i }).first()).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator("aside nav")).toHaveCount(0);

    // The signed-out context can no longer open the dashboard.
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/sign-in/, { timeout: 30_000 });
    await context.close();
  });

  test("12 · long lists paginate server-side with numbered pages", async () => {
    // Create eight extra tools as the owner (active tools become: drill + 8 garden tools + the
    // seeded tent = 10; the chair was removed in step 9 and no longer appears in any list).
    for (let index = 1; index <= 8; index += 1) {
      await ownerClient.mutation("tools:create", {
        name: `Garden Tool ${index}`,
        category: "garden",
        condition: "good",
        description: `Pagination test tool number ${index} for the neighbourhood board.`,
      });
    }

    // Public board: 9 available tools over 2 pages of 6 → 6 cards, then 3 different cards.
    const publicContext = await browser.newContext({ viewport: { width: 1366, height: 900 } });
    const publicPage = await publicContext.newPage();
    await publicPage.goto("/", { waitUntil: "domcontentloaded" });
    const publicCount = publicPage.getByTestId("public-tool-count");
    const publicCards = publicPage.getByTestId("public-tool-card");
    await expect(publicCount).toHaveText("9 tools available");
    await expect(publicCards).toHaveCount(6);

    const publicNav = publicPage.getByRole("navigation", { name: "Pagination" });
    const publicPrev = publicNav.getByRole("button", { name: "Previous page" });
    const publicNext = publicNav.getByRole("button", { name: "Next page" });
    await expect(publicNav).toBeVisible();
    await expect(publicPrev).toBeDisabled();
    await expect(publicNext).toBeEnabled();
    await expect(publicNav.getByRole("button", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
    await expect(publicNav.getByRole("button", { name: "Page 2" })).not.toHaveAttribute("aria-current", "page");

    const publicPageOne = await publicCards.locator("h3").allInnerTexts();
    expect(publicPageOne).toHaveLength(6);

    await publicNav.getByRole("button", { name: "Page 2" }).click();
    await expect(publicCards).toHaveCount(3);
    const publicPageTwo = await publicCards.locator("h3").allInnerTexts();
    expect(publicPageTwo).toHaveLength(3);
    for (const name of publicPageTwo) {
      expect(publicPageOne).not.toContain(name);
    }
    expect(new Set([...publicPageOne, ...publicPageTwo]).size).toBe(9);
    await expect(publicCount).toHaveText("9 tools available");
    await expect(publicNav.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await expect(publicNext).toBeDisabled();
    await expect(publicPrev).toBeEnabled();

    // Still no owner PII or descriptions after visiting every page.
    const publicText = await publicPage.locator("body").innerText();
    for (const forbidden of ["@example.com", "Olivia", "Sage Seed", "Pagination test tool"]) {
      expect(publicText).not.toContain(forbidden);
    }

    await publicNav.getByRole("button", { name: "Page 1" }).click();
    await expect(publicCards).toHaveCount(6);
    await expect(publicPrev).toBeDisabled();
    await publicContext.close();

    // Authenticated browse: 10 active tools over 2 pages of 9 → 9 cards, then the last 1.
    await ownerPage.goto("/dashboard", { waitUntil: "domcontentloaded" });
    const browseCards = ownerPage.getByTestId("tool-card");
    const browseNav = ownerPage.getByRole("navigation", { name: "Pagination" });
    const browsePrev = browseNav.getByRole("button", { name: "Previous page" });
    const browseNext = browseNav.getByRole("button", { name: "Next page" });
    await expect(browseCards).toHaveCount(9);
    await expect(browseNav).toBeVisible();
    await expect(browsePrev).toBeDisabled();
    await expect(browseNext).toBeEnabled();
    const browsePageOne = await browseCards.locator("h3").allInnerTexts();
    expect(browsePageOne).toHaveLength(9);

    await browseNext.click();
    await expect(browseCards).toHaveCount(1);
    const browsePageTwo = await browseCards.locator("h3").allInnerTexts();
    expect(browsePageOne).not.toContain(browsePageTwo[0]);
    await expect(browseNext).toBeDisabled();
    await expect(browsePrev).toBeEnabled();
    await expect(browseNav.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await expect(browseNav.getByRole("button", { name: "Page 1" })).not.toHaveAttribute("aria-current", "page");
    // Changing pages keeps the reader looking at the list, not stranded at the footer.
    await expect
      .poll(async () =>
        ownerPage.evaluate(() => {
          const anchor = document.querySelector('[data-testid="list-anchor"]');
          if (!anchor) return false;
          const rect = anchor.getBoundingClientRect();
          return rect.top >= 0 && rect.top < window.innerHeight * 0.5;
        }),
      )
      .toBe(true);

    await browsePrev.click();
    await expect(browseCards).toHaveCount(9);
    await expect(browsePrev).toBeDisabled();

    // Filtering resets to page 1: the 8 garden tools fit one server-side page of 9, so the
    // numbered footer disappears and the chip counts come from the dedicated counts query.
    await browseNext.click();
    await expect(browseCards).toHaveCount(1);
    const gardenChip = ownerPage.getByRole("button", { name: /^Garden/ });
    await expect(gardenChip).toContainText("8");
    await expect(ownerPage.getByRole("button", { name: /^All/ })).toContainText("10");
    await gardenChip.click();
    await expect(browseCards).toHaveCount(8);
    await expect(browseNav).toHaveCount(0);
    for (const card of await browseCards.all()) {
      await expect(card).toContainText("Garden");
    }
  });
});
