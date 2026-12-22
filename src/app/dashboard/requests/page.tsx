"use client";

import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { RequestCard } from "@/components/requests/RequestCard";
import { buttonClasses } from "@/components/ui/Button";
import { EmptyState, ErrorBoundary, PageHeader, Skeleton } from "@/components/ui/States";
import { LoadMore } from "@/components/ui/LoadMore";
import { SendIcon } from "@/components/icons";
import { PAGE_SIZE } from "@/lib/pagination";

export default function MyRequestsPage() {
  return (
    <ErrorBoundary fallbackTitle="Couldn't load your requests">
      <MyRequestsContent />
    </ErrorBoundary>
  );
}

function MyRequestsContent() {
  const {
    results: requests,
    status,
    loadMore,
  } = usePaginatedQuery(api.borrowRequests.listMineAsBorrower, {}, {
    initialNumItems: PAGE_SIZE.myRequests,
  });

  return (
    <div>
      <PageHeader
        title="My requests"
        description="Tools you've asked to borrow and where each request stands. Updates arrive live."
        actions={
          <Link href="/dashboard" className={buttonClasses("secondary", "md")}>
            Browse tools
          </Link>
        }
      />

      {status === "LoadingFirstPage" ? (
        <div className="space-y-4" role="status" aria-label="Loading your requests">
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
          icon={<SendIcon className="h-6 w-6" />}
          illustration="request-inbox"
          title="No requests yet"
          description="Find something you need on the board and ask for a date range. The lender approves or declines, and you'll get an email either way."
          action={
            <Link href="/dashboard" className={buttonClasses("primary", "md")}>
              Browse tools
            </Link>
          }
        />
      ) : (
        <>
          <ul className="space-y-4" data-testid="my-requests-list">
            {requests.map((request) => (
              <li key={request._id}>
                <RequestCard
                  request={request}
                  party={{ label: "Lent by", name: request.ownerName, trusted: request.ownerTrusted }}
                />
              </li>
            ))}
          </ul>
          <LoadMore
            status={status}
            onLoadMore={() => loadMore(PAGE_SIZE.myRequests)}
            label="Load more requests"
          />
        </>
      )}
    </div>
  );
}
