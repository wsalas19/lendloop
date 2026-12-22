import type { RequestStatus } from "@convex/lib/policy";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const shortDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

function parseDateOnly(dateOnly: string): number | null {
  const ms = Date.parse(`${dateOnly}T00:00:00.000Z`);
  return Number.isNaN(ms) ? null : ms;
}

/** Formats an ISO date (YYYY-MM-DD) in UTC so it never shifts a day across timezones. */
export function formatDate(dateOnly: string): string {
  const ms = parseDateOnly(dateOnly);
  return ms === null ? dateOnly : dateFormatter.format(ms);
}

export function formatDateRange(startDate: string, endDate: string): string {
  if (startDate === endDate) {
    return formatDate(startDate);
  }
  const startMs = parseDateOnly(startDate);
  const endMs = parseDateOnly(endDate);
  if (startMs === null || endMs === null) {
    return `${startDate} – ${endDate}`;
  }
  return `${shortDateFormatter.format(startMs)} – ${formatDate(endDate)}`;
}

export function formatDateTime(timestampMs: number): string {
  return dateTimeFormatter.format(new Date(timestampMs));
}

export function relativeTime(timestampMs: number, nowMs: number = Date.now()): string {
  const diffMs = Math.max(0, nowMs - timestampMs);
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 45) {
    return "just now";
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} hr ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `${days} day${days === 1 ? "" : "s"} ago`;
  }
  return formatDateTime(timestampMs);
}

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
  returned: "Returned",
};

export const EVENT_TYPE_LABEL: Record<string, string> = {
  request_notification: "Request notification",
  overdue_reminder: "Overdue reminder",
  workflow_incident: "Workflow incident",
};

const NOTIFICATION_SUBJECT: Record<string, string> = {
  pending: "Request notification",
  approved: "Approval notification",
  declined: "Decline notification",
  returned: "Return confirmation",
};

export function describeActivity(event: {
  eventType: string;
  status: string;
  attempts: number;
  requestStatus: string | null;
  sentAt?: number | null;
}): string {
  const subject =
    event.eventType === "request_notification"
      ? (event.requestStatus ? NOTIFICATION_SUBJECT[event.requestStatus] : "Request notification") ??
        "Request notification"
      : (EVENT_TYPE_LABEL[event.eventType] ?? "Automation event");
  if (event.status === "sent") {
    return `${subject} sent`;
  }
  if (event.status === "failed") {
    return `${subject} delivery failed`;
  }
  return `${subject} retrying (attempt ${event.attempts})`;
}
