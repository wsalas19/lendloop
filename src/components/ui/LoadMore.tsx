"use client";

import { Button } from "@/components/ui/Button";

export type PaginationStatus = "LoadingFirstPage" | "LoadingMore" | "CanLoadMore" | "Exhausted";

/** "Load more" control for server-paginated Convex lists (usePaginatedQuery). */
export function LoadMore({
  status,
  onLoadMore,
  label = "Load more",
}: {
  status: PaginationStatus;
  onLoadMore: () => void;
  label?: string;
}) {
  if (status === "CanLoadMore") {
    return (
      <div className="mt-6 flex justify-center">
        <Button variant="secondary" onClick={onLoadMore}>
          {label}
        </Button>
      </div>
    );
  }
  if (status === "LoadingMore") {
    return (
      <div className="mt-6 flex justify-center" role="status" aria-live="polite">
        <Button variant="secondary" loading disabled>
          Loading…
        </Button>
      </div>
    );
  }
  return null;
}
