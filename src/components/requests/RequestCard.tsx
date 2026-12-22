"use client";

import type { ReactNode } from "react";
import { CategoryIcon } from "@/components/CategoryIcon";
import { ActivityTimeline, type ActivityEntry } from "@/components/requests/ActivityTimeline";
import { RequestStatusBadge, TrustedBadge, type RequestStatus } from "@/components/status";
import { Badge } from "@/components/ui/Badge";
import { CalendarIcon } from "@/components/icons";
import { formatDateRange, formatDateTime, relativeTime } from "@/lib/format";

export interface RequestCardData {
  _id: string;
  toolName: string;
  category: string;
  listingRemoved: boolean;
  startDate: string;
  endDate: string;
  status: RequestStatus;
  createdAt: number;
  decidedAt: number | null;
  returnedAt: number | null;
  activity: ActivityEntry[];
}

export function RequestCard({
  request,
  party,
  actions,
  footer,
}: {
  request: RequestCardData;
  party: { label: string; name: string; trusted: boolean };
  actions?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <article className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
            <CategoryIcon category={request.category} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold tracking-tight text-ink">{request.toolName}</h3>
              <RequestStatusBadge status={request.status} />
              {request.listingRemoved ? <Badge tone="neutral">Listing removed</Badge> : null}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
              <span>
                {party.label} <span className="font-medium text-ink">{party.name}</span>
              </span>
              {party.trusted ? <TrustedBadge /> : null}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink">
              <span className="inline-flex items-center gap-1.5">
                <CalendarIcon className="h-4 w-4 text-muted" />
                {formatDateRange(request.startDate, request.endDate)}
              </span>
              <span className="text-xs text-muted">Requested {relativeTime(request.createdAt)}</span>
            </div>
            {request.status === "returned" && request.returnedAt ? (
              <p className="mt-1.5 text-xs font-medium text-info">
                Returned {formatDateTime(request.returnedAt)}
              </p>
            ) : null}
            {request.status === "declined" && request.decidedAt ? (
              <p className="mt-1.5 text-xs text-muted">Declined {relativeTime(request.decidedAt)}</p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {footer ? <div className="mt-3">{footer}</div> : null}
      <ActivityTimeline activity={request.activity} />
    </article>
  );
}
