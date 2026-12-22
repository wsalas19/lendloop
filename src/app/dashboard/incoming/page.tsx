"use client";

import { useMemo, useReducer, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { RequestCard } from "@/components/requests/RequestCard";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState, ErrorBoundary, PageHeader, Skeleton } from "@/components/ui/States";
import { useToast } from "@/components/ui/Toast";
import { CheckIcon, InboxIcon, RepeatIcon, XIcon } from "@/components/icons";
import { getErrorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format";

type IncomingFilter = "all" | "pending" | "approved" | "history";
type IncomingSortable = { status: string; createdAt: number };

const STATUS_ORDER: Record<string, number> = { pending: 0, approved: 1, returned: 2, declined: 3 };

export default function IncomingRequestsPage() {
  return (
    <ErrorBoundary fallbackTitle="Couldn't load incoming requests">
      <IncomingRequestsContent />
    </ErrorBoundary>
  );
}

function IncomingRequestsContent() {
  const requests = useQuery(api.borrowRequests.listIncoming);
  const [filter, setFilter] = useState<IncomingFilter>("all");

  const sorted = useMemo(() => {
    const list = [...(requests ?? [])];
    list.sort((a: IncomingSortable, b: IncomingSortable) => {
      const order = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
      return order !== 0 ? order : b.createdAt - a.createdAt;
    });
    return list;
  }, [requests]);

  const counts = useMemo(() => {
    const list = requests ?? [];
    return {
      all: list.length,
      pending: list.filter((request) => request.status === "pending").length,
      approved: list.filter((request) => request.status === "approved").length,
      history: list.filter((request) => request.status === "returned" || request.status === "declined").length,
    };
  }, [requests]);

  const visible = sorted.filter((request) => {
    if (filter === "all") return true;
    if (filter === "history") return request.status === "returned" || request.status === "declined";
    return request.status === filter;
  });

  return (
    <div>
      <PageHeader
        title="Incoming requests"
        description="Requests for your tools. Approving reserves the dates; marking an approved loan returned puts the tool straight back on the board."
        actions={
          <Link href="/dashboard/listings" className={buttonClasses("secondary", "md")}>
            My listings
          </Link>
        }
      />

      {requests === undefined ? (
        <div className="space-y-4" role="status" aria-label="Loading incoming requests">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-start gap-4">
                <Skeleton className="h-11 w-11" />
                <div className="flex-1 space-y-2.5">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-4 w-1/4" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<InboxIcon className="h-6 w-6" />}
          illustration="request-inbox"
          title="No incoming requests yet"
          description="When a neighbour asks to borrow one of your tools, it lands here so you can approve or decline. Share a listing to get started."
          action={
            <Link href="/dashboard/listings" className={buttonClasses("primary", "md")}>
              Go to My listings
            </Link>
          }
        />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter incoming requests">
            {(
              [
                ["all", "All"],
                ["pending", "Needs a decision"],
                ["approved", "On loan"],
                ["history", "History"],
              ] as Array<[IncomingFilter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
                  filter === value
                    ? "border-brand bg-brand text-white"
                    : "border-line-strong bg-surface text-muted hover:border-brand/40 hover:text-ink"
                }`}
              >
                {label}
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                    filter === value ? "bg-white/20 text-white" : "bg-ink/6 text-muted"
                  }`}
                >
                  {counts[value]}
                </span>
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <EmptyState
              icon={<InboxIcon className="h-6 w-6" />}
              illustration="request-inbox"
              title="Nothing here right now"
              description="No requests match this filter. Try another tab to see the rest of your incoming requests."
              action={
                <Button variant="secondary" size="sm" onClick={() => setFilter("all")}>
                  Show all requests
                </Button>
              }
            />
          ) : (
            <ul className="space-y-4" data-testid="incoming-requests-list">
              {visible.map((request) => (
                <li key={request._id}>
                  <IncomingRequestCard
                    request={request}
                    borrowerName={request.borrowerName}
                    borrowerTrusted={request.borrowerTrusted}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

type IncomingActionKind = "approve" | "decline" | "return";

interface IncomingCardState {
  busy: IncomingActionKind | null;
  error: string | null;
}

type IncomingCardAction =
  | { type: "start"; action: IncomingActionKind }
  | { type: "done" }
  | { type: "failure"; message: string };

function incomingCardReducer(state: IncomingCardState, action: IncomingCardAction): IncomingCardState {
  switch (action.type) {
    case "start":
      return { busy: action.action, error: null };
    case "done":
      return { busy: null, error: null };
    case "failure":
      return { busy: null, error: action.message };
  }
}

const FAILURE_TITLES: Record<IncomingActionKind, string> = {
  approve: "Couldn't approve request",
  decline: "Couldn't decline request",
  return: "Couldn't mark as returned",
};

function IncomingRequestCard({
  request,
  borrowerName,
  borrowerTrusted,
}: {
  request: {
    _id: Id<"borrowRequests">;
    toolName: string;
    category: string;
    listingRemoved: boolean;
    startDate: string;
    endDate: string;
    status: "pending" | "approved" | "declined" | "returned";
    createdAt: number;
    decidedAt: number | null;
    returnedAt: number | null;
    activity: Array<{
      _id: string;
      eventType: string;
      status: string;
      attempts: number;
      requestStatus: string | null;
      createdAt: number;
      sentAt: number | null;
    }>;
  };
  borrowerName: string;
  borrowerTrusted: boolean;
}) {
  const approve = useMutation(api.borrowRequests.approve);
  const decline = useMutation(api.borrowRequests.decline);
  const markReturned = useMutation(api.borrowRequests.markReturned);
  const toast = useToast();
  const [state, dispatch] = useReducer(incomingCardReducer, { busy: null, error: null });
  const { busy, error } = state;

  async function run(action: IncomingActionKind) {
    dispatch({ type: "start", action });
    try {
      if (action === "approve") {
        await approve({ requestId: request._id });
        toast.push({
          tone: "success",
          title: "Request approved",
          description: `${borrowerName} can pick up ${request.toolName} from ${formatDate(request.startDate)}.`,
        });
      } else if (action === "decline") {
        await decline({ requestId: request._id });
        toast.push({
          tone: "info",
          title: "Request declined",
          description: `${borrowerName} has been notified about ${request.toolName}.`,
        });
      } else {
        await markReturned({ requestId: request._id });
        toast.push({
          tone: "success",
          title: "Loan marked as returned",
          description: `${request.toolName} is available to borrow again.`,
        });
      }
      dispatch({ type: "done" });
    } catch (actionError) {
      const message = getErrorMessage(actionError);
      dispatch({ type: "failure", message });
      toast.push({
        tone: "error",
        title: FAILURE_TITLES[action],
        description: message,
      });
    }
  }

  const actions =
    request.status === "pending" ? (
      <>
        <Button size="sm" onClick={() => run("approve")} loading={busy === "approve"} disabled={busy !== null}>
          {busy !== "approve" ? <CheckIcon className="h-4 w-4" /> : null}
          Approve
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => run("decline")}
          loading={busy === "decline"}
          disabled={busy !== null}
        >
          {busy !== "decline" ? <XIcon className="h-4 w-4" /> : null}
          Decline
        </Button>
      </>
    ) : request.status === "approved" ? (
      <Button size="sm" onClick={() => run("return")} loading={busy === "return"} disabled={busy !== null}>
        {busy !== "return" ? <RepeatIcon className="h-4 w-4" /> : null}
        Mark returned
      </Button>
    ) : undefined;

  return (
    <div data-testid="incoming-request-card" data-status={request.status}>
      <RequestCard
        request={request}
        party={{ label: "Requested by", name: borrowerName, trusted: borrowerTrusted }}
        actions={actions}
        footer={
          error ? (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {error}
            </p>
          ) : undefined
        }
      />
    </div>
  );
}
