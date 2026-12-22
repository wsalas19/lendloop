"use client";

import { describeActivity, relativeTime } from "@/lib/format";
import { AlertIcon, CheckIcon, ClockIcon } from "@/components/icons";

export interface ActivityEntry {
  _id: string;
  eventType: string;
  status: string;
  attempts: number;
  requestStatus: string | null;
  createdAt: number;
  sentAt: number | null;
}

export function ActivityTimeline({ activity }: { activity: ActivityEntry[] }) {
  if (activity.length === 0) {
    return null;
  }
  return (
    <div className="mt-4 rounded-xl border border-line bg-paper/60 px-3.5 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
        Automation activity
      </p>
      <ul className="mt-2 space-y-1.5">
        {activity.map((event) => {
          const tone =
            event.status === "sent"
              ? "text-brand"
              : event.status === "failed"
                ? "text-danger"
                : "text-sun";
          const Icon = event.status === "sent" ? CheckIcon : event.status === "failed" ? AlertIcon : ClockIcon;
          return (
            <li key={event._id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
              <Icon className={`h-3.5 w-3.5 shrink-0 ${tone}`} />
              <span className="font-medium text-ink">{describeActivity(event)}</span>
              <span className="text-muted">
                · {relativeTime(event.sentAt ?? event.createdAt)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
