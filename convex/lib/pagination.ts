/**
 * Numbered (page 1..N) pagination for list queries.
 *
 * Convex's built-in `.paginate()` is cursor-based ("next" relative to the last
 * item), which cannot jump to an arbitrary page or report a total. The UI wants
 * Prev · 1 2 3 … N · Next, so list queries collect the (filtered, ordered) rows
 * on the server, slice out the requested page, and return the totals. That is
 * cheap at neighbourhood scale; see docs/architecture.md for the scaling note.
 */

export const PAGE_SIZES = {
  publicTools: 6,
  browseTools: 9,
  myListings: 6,
  myRequests: 5,
  incomingRequests: 5,
  adminLoans: 10,
  adminListings: 9,
  adminMembers: 10,
  adminEvents: 10,
} as const;

export interface PageResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  /** Always at least 1, so an empty list is "page 1 of 1". */
  totalPages: number;
}

/**
 * Slices one page out of `all`. Out-of-range pages are clamped to
 * [1, totalPages] (so a stale page number after deletes lands on the last page),
 * and an empty list still reports page 1 of 1.
 */
export function paginateArray<T>(
  all: readonly T[],
  requestedPage: number | undefined,
  pageSize: number,
): PageResult<T> {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new Error("pageSize must be a positive integer");
  }
  const totalItems = all.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const requested =
    typeof requestedPage === "number" && Number.isFinite(requestedPage)
      ? Math.floor(requestedPage)
      : 1;
  const page = Math.min(Math.max(requested, 1), totalPages);
  const start = (page - 1) * pageSize;
  return {
    items: all.slice(start, start + pageSize),
    page,
    pageSize,
    totalItems,
    totalPages,
  };
}
