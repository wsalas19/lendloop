"use client";

import { useCallback, useRef, useState } from "react";

/**
 * Page-number state for a numbered list (1-based). Changing the page also brings
 * the list's anchor back into view, so the reader keeps looking at the list
 * instead of being left at the footer.
 */
export function usePage() {
  const [page, setPageState] = useState(1);
  const anchorRef = useRef<HTMLDivElement | null>(null);

  const setPage = useCallback((next: number) => {
    setPageState(next);
    const anchor = anchorRef.current;
    if (!anchor) {
      return;
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.requestAnimationFrame(() => {
      anchor.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
  }, []);

  return { page, setPage, anchorRef };
}

/**
 * Keeps the last loaded page rendered while the next page is loading, so
 * switching pages swaps the items in place with the same page size (no skeleton
 * flash or layout jump). `isStale` is true while fresh data is in flight.
 */
export function useKeptData<T>(data: T | undefined): { data: T | undefined; isStale: boolean } {
  const [kept, setKept] = useState<T | undefined>(data);
  if (data !== undefined && data !== kept) {
    setKept(data);
  }
  const resolved = data ?? kept;
  return { data: resolved, isStale: data === undefined && resolved !== undefined };
}
