import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { enqueueRequestNotification } from "./outbox";
import type { RequestStatus } from "./policy";


/**
 * Applies a loan status transition, appends to statusHistory, and enqueues the
 * matching notification event atomically in the same mutation.
 */
export async function transitionRequest(
  ctx: MutationCtx,
  request: Doc<"borrowRequests">,
  next: RequestStatus,
  actorId: Id<"users">,
  note?: string,
): Promise<void> {
  const now = Date.now();
  await ctx.db.patch(request._id, {
    status: next,
    updatedAt: now,
    ...(next === "approved" || next === "declined" ? { decidedAt: now } : {}),
    ...(next === "returned" ? { returnedAt: now } : {}),
    statusHistory: [
      ...request.statusHistory,
      { status: next, at: now, by: actorId, ...(note ? { note } : {}) },
    ],
  });
  await enqueueRequestNotification(ctx, { requestId: request._id, status: next });
}
