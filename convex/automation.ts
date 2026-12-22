import { internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  buildReminderKey,
  dateStringUtc,
  isAcceptableReminderRunDate,
  parseReminderKey,
} from "./lib/dates";
import { appError } from "./lib/errors";
import { requireAdmin } from "./lib/auth";
import { clampString, sanitizeErrorMessage } from "./lib/validation";
import { canonicalJson, computeSignature } from "../shared/signing";
import { isToolCategory, type ToolCategory } from "../shared/categories";
import type { RequestStatus } from "./lib/policy";

export const MAX_DELIVERY_ATTEMPTS = 5;
const BASE_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 120_000;
const WEBHOOK_TIMEOUT_MS = 10_000;
const MAX_OVERDUE_BATCH = 200;

interface RequestNotificationPayload {
  eventId: string;
  eventType: "borrow_request";
  requestId: string;
  toolName: string;
  category: ToolCategory;
  status: RequestStatus;
  borrower: { email: string; name: string };
  owner: { email: string; name: string };
}

/**
 * Loads the minimum data needed for the outgoing n8n notification. The action
 * reads secrets from the Convex environment, never from this query result.
 */
export const getEventContext = internalQuery({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event || event.eventType !== "request_notification" || !event.requestId || !event.requestStatus) {
      return null;
    }
    const request = await ctx.db.get(event.requestId);
    if (!request) {
      return null;
    }
    const [tool, owner, borrower] = await Promise.all([
      ctx.db.get(request.toolId),
      ctx.db.get(request.ownerId),
      ctx.db.get(request.borrowerId),
    ]);
    if (!tool || !owner || !borrower) {
      return null;
    }
    const category: ToolCategory = isToolCategory(tool.category) ? tool.category : "other";
    const payload: RequestNotificationPayload = {
      eventId: event._id,
      eventType: "borrow_request",
      requestId: request._id,
      toolName: tool.name,
      category,
      status: event.requestStatus,
      borrower: { email: borrower.email, name: borrower.name },
      owner: { email: owner.email, name: owner.name },
    };
    return {
      eventId: event._id,
      eventStatus: event.status,
      attempts: event.attempts,
      payload,
    };
  },
});

export const recordAttempt = internalMutation({
  args: {
    eventId: v.id("automationEvents"),
    ok: v.boolean(),
    error: v.optional(v.string()),
    retryable: v.boolean(),
  },
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (!event) {
      return { attempts: 0, shouldRetry: false, status: "missing" as const };
    }
    if (event.status === "sent") {
      return { attempts: event.attempts, shouldRetry: false, status: "sent" as const };
    }
    const now = Date.now();
    const attempts = event.attempts + 1;
    if (args.ok) {
      await ctx.db.patch(event._id, {
        attempts,
        status: "sent",
        sentAt: now,
        updatedAt: now,
        lastError: undefined,
      });
      return { attempts, shouldRetry: false, status: "sent" as const };
    }
    const shouldRetry = args.retryable && attempts < MAX_DELIVERY_ATTEMPTS;
    await ctx.db.patch(event._id, {
      attempts,
      status: shouldRetry ? "pending" : "failed",
      lastError: sanitizeErrorMessage(args.error),
      updatedAt: now,
    });
    return { attempts, shouldRetry, status: shouldRetry ? ("pending" as const) : ("failed" as const) };
  },
});

/**
 * Outbox worker: signs the canonical payload, POSTs it to the n8n webhook with
 * a hard timeout, and reschedules itself with exponential backoff on failure.
 * After MAX_DELIVERY_ATTEMPTS the event is marked "failed" for admins to see.
 */
export const dispatchEvent = internalAction({
  args: { eventId: v.id("automationEvents") },
  handler: async (ctx, args) => {
    const context = await ctx.runQuery(internal.automation.getEventContext, { eventId: args.eventId });
    if (!context || context.eventStatus !== "pending") {
      return;
    }
    const webhookUrl = process.env.LENDLOOP_N8N_WEBHOOK_URL;
    const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
    if (!webhookUrl || !secret) {
      await ctx.runMutation(internal.automation.recordAttempt, {
        eventId: args.eventId,
        ok: false,
        retryable: false,
        error: "Automation is not configured: set LENDLOOP_N8N_WEBHOOK_URL and LENDLOOP_WEBHOOK_SECRET on the Convex deployment.",
      });
      return;
    }

    const timestamp = Math.floor(Date.now() / 1000).toString();
    const body = canonicalJson(context.payload);
    const signature = await computeSignature(secret, timestamp, body);

    let failure: string | null = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lendloop-timestamp": timestamp,
          "x-lendloop-signature": signature,
          "x-lendloop-event-id": args.eventId,
        },
        body,
        signal: controller.signal,
      });
      if (!response.ok) {
        failure = `Notification workflow responded with HTTP ${response.status}`;
      }
    } catch (error) {
      failure =
        error instanceof Error && error.name === "AbortError"
          ? "Notification workflow timed out"
          : "Notification workflow was unreachable";
    } finally {
      clearTimeout(timeout);
    }

    const result = await ctx.runMutation(internal.automation.recordAttempt, {
      eventId: args.eventId,
      ok: failure === null,
      error: failure ?? undefined,
      retryable: true,
    });
    if (failure !== null && result.shouldRetry) {
      const delayMs = Math.min(
        MAX_RETRY_DELAY_MS,
        BASE_RETRY_DELAY_MS * 2 ** Math.max(0, result.attempts - 1),
      );
      await ctx.scheduler.runAfter(delayMs, internal.automation.dispatchEvent, {
        eventId: args.eventId,
      });
    }
  },
});

/**
 * Returns approved loans whose end date is before today (UTC) and which have
 * not been reminded yet today. Minimal projection only — no owner data.
 */
export const getOverdueLoans = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = dateStringUtc();
    const overdue = await ctx.db
      .query("borrowRequests")
      .withIndex("by_status_endDate", (q) => q.eq("status", "approved").lt("endDate", today))
      .order("asc")
      .take(MAX_OVERDUE_BATCH);

    const loans: Array<{
      requestId: Id<"borrowRequests">;
      toolName: string;
      borrowerName: string;
      borrowerEmail: string;
      endDate: string;
    }> = [];
    for (const request of overdue) {
      const reminderKey = buildReminderKey(request._id, request.endDate, today);
      const alreadyReminded = await ctx.db
        .query("automationEvents")
        .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", reminderKey))
        .unique();
      if (alreadyReminded) {
        continue;
      }
      const [tool, borrower] = await Promise.all([
        ctx.db.get(request.toolId),
        ctx.db.get(request.borrowerId),
      ]);
      if (!borrower) {
        continue;
      }
      loans.push({
        requestId: request._id,
        toolName: tool?.name ?? "Borrowed tool",
        borrowerName: borrower.name,
        borrowerEmail: borrower.email,
        endDate: request.endDate,
      });
    }
    return loans;
  },
});

/**
 * Idempotent write-back for a reminder that n8n sent. The reminderKey is
 * deterministic (`${requestId}:${endDate}:${YYYY-MM-DD}`) and unique via the
 * by_idempotencyKey index, so retries or duplicate runs return the existing row.
 */
export const recordReminder = internalMutation({
  args: {
    requestId: v.string(),
    endDate: v.string(),
    reminderKey: v.string(),
  },
  handler: async (ctx, args) => {
    const requestId = ctx.db.normalizeId("borrowRequests", args.requestId);
    if (!requestId) {
      throw appError("VALIDATION", "Unknown loan.");
    }
    const request = await ctx.db.get(requestId);
    if (!request) {
      throw appError("NOT_FOUND", "Unknown loan.");
    }
    const parsed = parseReminderKey(args.reminderKey);
    if (!parsed) {
      throw appError("VALIDATION", "reminderKey must look like requestId:endDate:YYYY-MM-DD.");
    }
    if (
      parsed.requestId !== requestId ||
      parsed.endDate !== args.endDate ||
      args.endDate !== request.endDate
    ) {
      throw appError("VALIDATION", "reminderKey does not match this loan.");
    }
    if (!isAcceptableReminderRunDate(parsed.runDate, Date.now())) {
      throw appError("VALIDATION", "Reminder run date is outside the accepted window.");
    }

    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", args.reminderKey))
      .unique();
    if (existing) {
      return { deduplicated: true, eventId: existing._id };
    }

    const now = Date.now();
    const eventId = await ctx.db.insert("automationEvents", {
      eventType: "overdue_reminder",
      requestId,
      idempotencyKey: args.reminderKey,
      status: "sent",
      attempts: 1,
      channel: "email",
      createdAt: now,
      updatedAt: now,
      sentAt: now,
    });
    return { deduplicated: false, eventId };
  },
});

/** Records an n8n workflow failure reported by the Error Trigger workflow. */
export const recordIncident = internalMutation({
  args: {
    workflowName: v.string(),
    executionId: v.string(),
    failedNode: v.string(),
    errorMessage: v.string(),
  },
  handler: async (ctx, args) => {
    const workflowName = clampString(args.workflowName, 120) || "Unknown workflow";
    const executionId = clampString(args.executionId, 80) || "unknown";
    const failedNode = clampString(args.failedNode, 120) || "Unknown node";
    const idempotencyKey = `incident:${workflowName}:${executionId}`;
    const existing = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", idempotencyKey))
      .unique();
    if (existing) {
      return { deduplicated: true, eventId: existing._id };
    }
    const now = Date.now();
    const eventId = await ctx.db.insert("automationEvents", {
      eventType: "workflow_incident",
      idempotencyKey,
      status: "failed",
      attempts: 1,
      lastError: sanitizeErrorMessage(`${workflowName} / ${failedNode}: ${args.errorMessage}`),
      channel: "webhook",
      createdAt: now,
      updatedAt: now,
    });
    return { deduplicated: false, eventId };
  },
});

async function toolNameForRequest(ctx: QueryCtx, requestId?: Id<"borrowRequests">) {
  if (!requestId) {
    return null;
  }
  const request = await ctx.db.get(requestId);
  if (!request) {
    return null;
  }
  const tool = await ctx.db.get(request.toolId);
  return tool?.name ?? "Removed listing";
}

/**
 * Admin observability: a page of automation events, newest first, optionally
 * only the ones needing attention (pending retries + failed events/incidents).
 */
export const listForAdmin = query({
  args: {
    onlyAttention: v.optional(v.boolean()),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const result = args.onlyAttention
      ? await ctx.db
          .query("automationEvents")
          .withIndex("by_createdAt")
          .order("desc")
          .filter((q) => q.neq(q.field("status"), "sent"))
          .paginate(args.paginationOpts)
      : await ctx.db
          .query("automationEvents")
          .withIndex("by_createdAt")
          .order("desc")
          .paginate(args.paginationOpts);

    const page = await Promise.all(
      result.page.map(async (event: Doc<"automationEvents">) => {
        const toolName = await toolNameForRequest(ctx, event.requestId);
        return {
          _id: event._id,
          eventType: event.eventType,
          status: event.status,
          attempts: event.attempts,
          lastError: event.lastError ?? null,
          requestId: event.requestId ?? null,
          requestStatus: event.requestStatus ?? null,
          toolName,
          idempotencyKey: event.idempotencyKey,
          createdAt: event.createdAt,
          updatedAt: event.updatedAt,
          sentAt: event.sentAt ?? null,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Admin observability: sent / pending / failed counters across all events. */
export const countsForAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const counts = { pending: 0, sent: 0, failed: 0 };
    for (const status of ["pending", "sent", "failed"] as const) {
      const rows = await ctx.db
        .query("automationEvents")
        .withIndex("by_status", (q) => q.eq("status", status))
        .collect();
      counts[status] = rows.length;
    }
    return counts;
  },
});
