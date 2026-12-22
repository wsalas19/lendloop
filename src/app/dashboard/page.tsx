"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import {
  CATEGORY_LABELS,
  TOOL_CATEGORIES,
  categoryLabel,
  conditionLabel,
  type ToolCategory,
} from "@shared/categories";
import { RequestLoanModal, type RequestableTool } from "@/components/tools/RequestLoanModal";
import { AvailabilityBadge, Avatar } from "@/components/status";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState, ErrorBoundary, PageHeader, Skeleton } from "@/components/ui/States";
import { Pagination } from "@/components/ui/Pagination";
import { ClockIcon, PlusIcon, ShieldCheckIcon } from "@/components/icons";
import { CategoryIcon } from "@/components/CategoryIcon";
import { formatDate } from "@/lib/format";
import { useKeptData, usePage } from "@/lib/usePage";

type CategoryFilter = ToolCategory | "all";

export default function BrowseToolsPage() {
  return (
    <ErrorBoundary fallbackTitle="Couldn't load tools" fallbackDescription="The tool board didn't load. Try again in a moment.">
      <BrowseToolsContent />
    </ErrorBoundary>
  );
}

function BrowseToolsContent() {
  const me = useQuery(api.users.current);
  const counts = useQuery(api.tools.categoryCounts);
  const { page, setPage, anchorRef } = usePage();
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [requestTool, setRequestTool] = useState<RequestableTool | null>(null);

  const queryArgs = category === "all" ? { page } : { category, page };
  const { data, isStale } = useKeptData(useQuery(api.tools.listAll, queryArgs));

  function selectCategory(next: CategoryFilter) {
    setCategory(next);
    setPage(1);
  }

  if (me === undefined || me === null || data === undefined) {
    return (
      <div>
        <PageHeader title="Browse tools" description="Everything your neighbours are sharing right now." />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Loading tools">
          {Array.from({ length: 9 }, (_, index) => (
            <div key={index} className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-start justify-between">
                <Skeleton className="h-11 w-11" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <Skeleton className="mt-4 h-5 w-2/3" />
              <Skeleton className="mt-2 h-3 w-1/2" />
              <Skeleton className="mt-4 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-5/6" />
              <Skeleton className="mt-6 h-10 w-full rounded-xl" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isEmptyBoard = counts ? counts.all === 0 : category === "all" && data.totalItems === 0;
  const staleClass = isStale ? "opacity-60" : "opacity-100";

  return (
    <div>
      <PageHeader
        title="Browse tools"
        description="Everything your neighbours are sharing right now. Tools on loan reopen as soon as they're returned."
        actions={
          <Link href="/dashboard/listings" className={buttonClasses("primary", "md")}>
            <PlusIcon className="h-4 w-4" />
            List a tool
          </Link>
        }
      />

      <div ref={anchorRef} className="scroll-mt-24" data-testid="list-anchor">
        <div className="mb-6 -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Filter by category">
          <FilterChip
            label="All"
            count={counts?.all ?? "…"}
            active={category === "all"}
            onClick={() => selectCategory("all")}
          />
          {TOOL_CATEGORIES.map((value) => (
            <FilterChip
              key={value}
              label={CATEGORY_LABELS[value]}
              count={counts?.[value] ?? "…"}
              active={category === value}
              onClick={() => selectCategory(value)}
            />
          ))}
        </div>

        {isEmptyBoard ? (
          <EmptyState
            icon={<PlusIcon className="h-6 w-6" />}
            illustration="empty-toolbox"
            title="No tools listed yet"
            description="Be the first on your street to share something. A drill, a tent, a stand mixer — anything you're happy to lend."
            action={
              <Link href="/dashboard/listings" className={buttonClasses("primary", "md")}>
                List the first tool
              </Link>
            }
          />
        ) : data.items.length === 0 ? (
          <EmptyState
            illustration="step-list"
            title={category === "all" ? "No tools to show yet" : `No ${categoryLabel(category).toLowerCase()} tools yet`}
            description="Nothing in this category right now. Try another category or check back soon."
            action={
              <Button variant="secondary" size="sm" onClick={() => selectCategory("all")}>
                Show all categories
              </Button>
            }
          />
        ) : (
          <ul
            key={`${category}-${data.page}`}
            className={`grid animate-fade-up gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${staleClass}`}
            data-testid="tool-grid"
            aria-busy={isStale || undefined}
          >
            {data.items.map((tool) => {
              const isOwner = tool.ownerId === me._id;
              return (
                <li key={tool._id} className="h-full">
                  <article
                    className="flex h-full flex-col rounded-2xl border border-line bg-surface p-5 shadow-sm transition-shadow hover:shadow-md"
                    data-testid="tool-card"
                    data-tool-name={tool.name}
                    data-availability={tool.availability}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
                        <CategoryIcon category={tool.category} />
                      </span>
                      <AvailabilityBadge availability={tool.availability} />
                    </div>

                    <div className="mt-4 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold tracking-tight text-ink">{tool.name}</h3>
                        {isOwner ? <Badge tone="neutral">Your listing</Badge> : null}
                      </div>
                      <p className="mt-1 text-xs font-medium uppercase tracking-[0.08em] text-muted">
                        {categoryLabel(tool.category)} · {conditionLabel(tool.condition)}
                      </p>
                      <p className="mt-2.5 text-sm leading-relaxed text-muted">{tool.description}</p>
                    </div>

                    <div className="mt-5 flex items-center gap-2.5 border-t border-line pt-4">
                      <Avatar name={tool.ownerName} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">
                          {isOwner ? "Listed by you" : tool.ownerName}
                        </p>
                        {tool.ownerTrusted && !isOwner ? (
                          <p className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-brand">
                            <ShieldCheckIcon className="h-3.5 w-3.5" />
                            Trusted Lender
                          </p>
                        ) : null}
                      </div>
                      {tool.availability === "unavailable" && tool.unavailableUntil ? (
                        <span className="shrink-0 text-xs font-medium text-sun">
                          Back {formatDate(tool.unavailableUntil)}
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-3">
                      {isOwner ? (
                        <Link href="/dashboard/listings" className={buttonClasses("secondary", "md", "w-full")}>
                          Manage in My listings
                        </Link>
                      ) : tool.availability === "unavailable" ? (
                        <Button variant="secondary" className="w-full" disabled>
                          Currently on loan
                        </Button>
                      ) : tool.hasPendingRequestFromMe ? (
                        <Button variant="secondary" className="w-full" disabled>
                          <ClockIcon className="h-4 w-4" />
                          Request pending
                        </Button>
                      ) : (
                        <Button
                          className="w-full"
                          onClick={() =>
                            setRequestTool({
                              _id: tool._id,
                              name: tool.name,
                              category: tool.category,
                              ownerName: tool.ownerName,
                              ownerTrusted: tool.ownerTrusted,
                            })
                          }
                        >
                          Request to borrow
                        </Button>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}

        <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
      </div>

      <RequestLoanModal tool={requestTool} onClose={() => setRequestTool(null)} />
    </div>
  );
}

function FilterChip({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number | string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
        active
          ? "border-brand bg-brand text-white"
          : "border-line-strong bg-surface text-muted hover:border-brand/40 hover:text-ink"
      }`}
    >
      {label}
      <span
        className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
          active ? "bg-white/20 text-white" : "bg-ink/6 text-muted"
        }`}
      >
        {count}
      </span>
    </button>
  );
}
