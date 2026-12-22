"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { categoryLabel, conditionLabel } from "@shared/categories";
import { AvailabilityBadge } from "@/components/status";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorBoundary, PageHeader, Skeleton } from "@/components/ui/States";
import { Pagination } from "@/components/ui/Pagination";
import { ToolFormModal, type EditableTool } from "@/components/tools/ToolFormModal";
import { DeleteToolModal, type RemovableTool } from "@/components/tools/DeleteToolModal";
import { CategoryIcon } from "@/components/CategoryIcon";
import { InboxIcon, PencilIcon, PlusIcon, TrashIcon, WrenchIcon } from "@/components/icons";
import { formatDate, relativeTime } from "@/lib/format";
import { useKeptData, usePage } from "@/lib/usePage";

export default function MyListingsPage() {
  return (
    <ErrorBoundary fallbackTitle="Couldn't load your listings">
      <MyListingsContent />
    </ErrorBoundary>
  );
}

function MyListingsContent() {
  const { page, setPage, anchorRef } = usePage();
  const { data, isStale } = useKeptData(useQuery(api.tools.listMine, { page }));
  const [formOpen, setFormOpen] = useState(false);
  const [editingTool, setEditingTool] = useState<EditableTool | null>(null);
  const [deletingTool, setDeletingTool] = useState<RemovableTool | null>(null);

  function openCreate() {
    setEditingTool(null);
    setFormOpen(true);
  }

  function openEdit(tool: EditableTool) {
    setEditingTool(tool);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingTool(null);
  }

  const staleClass = isStale ? "opacity-60" : "opacity-100";

  return (
    <div>
      <PageHeader
        title="My listings"
        description="The tools you're sharing. Edit the details, keep an eye on requests, or take a listing down."
        actions={
          <Button onClick={openCreate}>
            <PlusIcon className="h-4 w-4" />
            List a tool
          </Button>
        }
      />

      {data === undefined ? (
        <div className="space-y-4" role="status" aria-label="Loading your listings">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-start gap-4">
                <Skeleton className="h-11 w-11" />
                <div className="flex-1 space-y-2.5">
                  <Skeleton className="h-5 w-1/3" />
                  <Skeleton className="h-4 w-1/4" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div ref={anchorRef} className="scroll-mt-24">
          {data.items.length === 0 ? (
            <EmptyState
              icon={<WrenchIcon className="h-6 w-6" />}
              illustration="empty-toolbox"
              title="You haven't listed anything yet"
              description="Turn the tools you rarely use into neighbourly goodwill. Listings take about thirty seconds — name, category, condition and a short description."
              action={
                <Button onClick={openCreate}>
                  <PlusIcon className="h-4 w-4" />
                  List your first tool
                </Button>
              }
            />
          ) : (
            <>
              <ul
                key={data.page}
                className={`space-y-4 animate-fade-up transition-opacity ${staleClass}`}
                data-testid="listings-list"
                aria-busy={isStale || undefined}
              >
                {data.items.map((tool) => (
                  <li key={tool._id}>
                    <article
                      className="rounded-2xl border border-line bg-surface p-5 shadow-sm"
                      data-testid="listing-card"
                      data-tool-name={tool.name}
                    >
                      <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
                        <div className="flex min-w-0 items-start gap-3.5">
                          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                            <CategoryIcon category={tool.category} />
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-semibold tracking-tight text-ink">{tool.name}</h3>
                              <AvailabilityBadge availability={tool.availability} />
                              {tool.pendingCount > 0 ? (
                                <Link href="/dashboard/incoming" aria-label={`${tool.pendingCount} pending requests for ${tool.name}`}>
                                  <Badge tone="amber">
                                    <InboxIcon className="h-3.5 w-3.5" />
                                    {tool.pendingCount} pending {tool.pendingCount === 1 ? "request" : "requests"}
                                  </Badge>
                                </Link>
                              ) : null}
                            </div>
                            <p className="mt-1 text-xs font-medium uppercase tracking-[0.08em] text-muted">
                              {categoryLabel(tool.category)} · {conditionLabel(tool.condition)} · Updated{" "}
                              {relativeTime(tool.updatedAt)}
                            </p>
                            <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-muted">{tool.description}</p>
                            {tool.availability === "unavailable" && tool.unavailableUntil ? (
                              <p className="mt-2 text-xs font-medium text-sun">
                                On loan until {formatDate(tool.unavailableUntil)}. Remove is available once it&apos;s returned.
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
                          <Button variant="secondary" size="sm" onClick={() => openEdit(tool)} aria-label={`Edit ${tool.name}`}>
                            <PencilIcon className="h-4 w-4" />
                            Edit
                          </Button>
                          <Button
                            variant="danger-ghost"
                            size="sm"
                            aria-label={`Remove ${tool.name}`}
                            onClick={() =>
                              setDeletingTool({
                                _id: tool._id,
                                name: tool.name,
                                pendingCount: tool.pendingCount,
                                isActiveLoan: tool.availability === "unavailable",
                                isAdminAction: false,
                              })
                            }
                          >
                            <TrashIcon className="h-4 w-4" />
                            Remove
                          </Button>
                        </div>
                      </div>
                    </article>
                  </li>
                ))}
              </ul>
              <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
            </>
          )}
        </div>
      )}

      <ToolFormModal open={formOpen} tool={editingTool} onClose={closeForm} />
      <DeleteToolModal tool={deletingTool} onClose={() => setDeletingTool(null)} />
    </div>
  );
}
