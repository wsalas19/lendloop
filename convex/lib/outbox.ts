import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { RequestStatus } from "./policy";

/** One notification per request lifecycle transition, so retries can never duplicate it. */
export function requestEventKey(requestId: Id<"borrowRequests">, status: RequestStatus): string {
  return `request:${requestId}:${status}`;
}

/**
 * Transactional outbox: writes a pending automationEvents row inside the same
 * mutation that changes the loan, then schedules delivery. The scheduled action
 * handles signing, timeouts, retries with backoff, and final failure state.
 */
export async function enqueueRequestNotification(
  ctx: MutationCtx,
  args: { requestId: Id<"borrowRequests">; status: RequestStatus },
): Promise<Id<"automationEvents">> {
  const idempotencyKey = requestEventKey(args.requestId, args.status);
  const existing = await ctx.db
    .query("automationEvents")
    .withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", idempotencyKey))
    .unique();
  if (existing) {
    return existing._id;
  }
  const now = Date.now();
  const eventId = await ctx.db.insert("automationEvents", {
    eventType: "request_notification",
    requestId: args.requestId,
    idempotencyKey,
    status: "pending",
    attempts: 0,
    requestStatus: args.status,
    channel: "webhook",
    createdAt: now,
    updatedAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.automation.dispatchEvent, { eventId });
  return eventId;
}
