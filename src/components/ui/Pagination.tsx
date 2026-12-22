"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "@/components/icons";

/** Page numbers to render: 1 … current-1 current current+1 … N (with all pages when few). */
export function buildPageItems(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }
  const pages = new Set<number>([1, total, current - 1, current, current + 1]);
  if (current <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (current >= total - 2) {
    pages.add(total - 3);
    pages.add(total - 2);
    pages.add(total - 1);
  }
  const sorted = [...pages].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
  const items: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of sorted) {
    if (page - previous > 1) {
      items.push("ellipsis");
    }
    items.push(page);
    previous = page;
  }
  return items;
}

/**
 * Numbered pagination footer: Prev · 1 2 3 … N · Next.
 * Hidden when there is only one page.
 */
export function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}) {
  if (totalPages <= 1) {
    return null;
  }
  const current = Math.min(Math.max(page, 1), totalPages);
  const items = buildPageItems(current, totalPages);
  const base =
    "inline-flex h-9 items-center justify-center gap-1 rounded-xl border text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45";
  const edge =
    "border-line-strong bg-surface px-3 text-ink hover:border-brand/40 hover:text-brand-ink";

  return (
    <nav aria-label="Pagination" className="mt-8 flex flex-wrap items-center justify-center gap-1.5">
      <button
        type="button"
        className={`${base} ${edge}`}
        onClick={() => onPageChange(current - 1)}
        disabled={current <= 1}
        aria-label="Previous page"
      >
        <ChevronLeftIcon className="h-4 w-4" />
        Prev
      </button>

      {items.map((item, index) =>
        item === "ellipsis" ? (
          <span
            key={`ellipsis-${index}`}
            className="px-1 text-sm text-muted"
            aria-hidden="true"
          >
            …
          </span>
        ) : (
          <button
            key={item}
            type="button"
            onClick={() => onPageChange(item)}
            aria-label={`Page ${item}`}
            aria-current={item === current ? "page" : undefined}
            className={`${base} min-w-9 px-2.5 ${
              item === current
                ? "border-brand bg-brand text-white"
                : "border-transparent text-muted hover:border-line-strong hover:bg-surface hover:text-ink"
            }`}
          >
            {item}
          </button>
        ),
      )}

      <button
        type="button"
        className={`${base} ${edge}`}
        onClick={() => onPageChange(current + 1)}
        disabled={current >= totalPages}
        aria-label="Next page"
      >
        Next
        <ChevronRightIcon className="h-4 w-4" />
      </button>

      <span className="sr-only" aria-live="polite">
        Page {current} of {totalPages}
      </span>
    </nav>
  );
}
