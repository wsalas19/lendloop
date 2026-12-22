import type { Doc } from "../_generated/dataModel";

/** Safe, minimal automation activity shown on a loan/request to its two parties. */
export function projectActivity(event: Doc<"automationEvents">) {
  return {
    _id: event._id,
    eventType: event.eventType,
    status: event.status,
    attempts: event.attempts,
    requestStatus: event.requestStatus ?? null,
    createdAt: event.createdAt,
    sentAt: event.sentAt ?? null,
  };
}

export type ActivityItem = ReturnType<typeof projectActivity>;
