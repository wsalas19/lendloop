"use client";

import {
  useState,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type SVGProps,
} from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { categoryLabel, conditionLabel } from "@shared/categories";
import { AvailabilityBadge, Avatar, RequestStatusBadge, RoleBadge, TrustedBadge, type RequestStatus } from "@/components/status";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/Button";
import { EmptyState, ErrorBoundary, PageHeader, Skeleton } from "@/components/ui/States";
import { Pagination } from "@/components/ui/Pagination";
import { useToast } from "@/components/ui/Toast";
import { DeleteToolModal, type RemovableTool } from "@/components/tools/DeleteToolModal";
import { CategoryIcon } from "@/components/CategoryIcon";
import { Illustration, hasIllustration } from "@/components/Illustration";
import {
  AlertIcon,
  CheckIcon,
  ClockIcon,
  ListIcon,
  ShieldCheckIcon,
  TrashIcon,
  UsersIcon,
  WrenchIcon,
  ZapIcon,
} from "@/components/icons";
import { getErrorMessage } from "@/lib/errors";
import { useKeptData, usePage } from "@/lib/usePage";
import {
  EVENT_TYPE_LABEL,
  REQUEST_STATUS_LABEL,
  formatDate,
  formatDateTime,
  relativeTime,
} from "@/lib/format";

type AdminTab = "loans" | "listings" | "members" | "automation";

const TABS: Array<{ value: AdminTab; label: string; icon: ComponentType<SVGProps<SVGSVGElement>> }> = [
  { value: "loans", label: "All loans", icon: ListIcon },
  { value: "listings", label: "Listings", icon: WrenchIcon },
  { value: "members", label: "Members", icon: UsersIcon },
  { value: "automation", label: "Automation", icon: ZapIcon },
];

export default function AdminPage() {
  return (
    <ErrorBoundary fallbackTitle="Couldn't load the admin console">
      <AdminGate />
    </ErrorBoundary>
  );
}

function AdminGate() {
  const me = useQuery(api.users.current);
  if (me === undefined) {
    return (
      <div role="status" aria-label="Checking admin access">
        <Skeleton className="h-9 w-56" />
        <Skeleton className="mt-3 h-5 w-96 max-w-full" />
        <Skeleton className="mt-8 h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (!me || me.role !== "admin") {
    return (
      <div className="mx-auto max-w-lg">
        <EmptyState
          icon={<ShieldCheckIcon className="h-6 w-6" />}
          illustration="admin-workbench"
          title="Admins only"
          description="Your account doesn't have admin access. Admin rights are granted server-side only when your verified Clerk email is listed in the LENDLOOP_ADMIN_EMAILS deployment variable."
          action={
            <Link href="/dashboard" className={buttonClasses("primary", "md")}>
              Back to Browse tools
            </Link>
          }
        />
      </div>
    );
  }
  return <AdminConsole />;
}

function AdminConsole() {
  const [tab, setTab] = useState<AdminTab>("loans");

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % TABS.length;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + TABS.length) % TABS.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = TABS.length - 1;
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextTab = TABS[nextIndex].value;
    setTab(nextTab);
    document.getElementById(`admin-tab-${nextTab}`)?.focus();
  }

  return (
    <div>
      <PageHeader
        title="Admin console"
        description="Review every loan, moderate listings, manage trusted lenders, and keep an eye on the automation pipeline."
        actions={
          hasIllustration("admin-workbench") ? (
            <div className="relative hidden h-40 w-40 shrink-0 md:block lg:h-48 lg:w-48">
              <Illustration name="admin-workbench" sizes="(max-width: 1024px) 160px, 192px" priority />
            </div>
          ) : undefined
        }
      />

      <div
        role="tablist"
        aria-label="Admin sections"
        className="mb-6 flex gap-2 overflow-x-auto border-b border-line pb-px"
      >
        {TABS.map((item, index) => {
          const selected = tab === item.value;
          const Icon = item.icon;
          return (
            <button
              key={item.value}
              id={`admin-tab-${item.value}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`admin-panel-${item.value}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(item.value)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-t-xl border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
                selected
                  ? "border-brand text-brand-ink"
                  : "border-transparent text-muted hover:border-line-strong hover:text-ink"
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        id={`admin-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`admin-tab-${tab}`}
      >
        {tab === "loans" ? <LoansPanel /> : null}
        {tab === "listings" ? <ListingsPanel /> : null}
        {tab === "members" ? <MembersPanel /> : null}
        {tab === "automation" ? <AutomationPanel /> : null}
      </div>
    </div>
  );
}

function LoansPanel() {
  const [statusFilter, setStatusFilter] = useState<RequestStatus | "all">("all");
  const { page, setPage, anchorRef } = usePage();
  const counts = useQuery(api.borrowRequests.loanStatusCounts);
  const queryArgs = statusFilter === "all" ? { page } : { status: statusFilter, page };
  const { data, isStale } = useKeptData(useQuery(api.borrowRequests.listAllLoans, queryArgs));
  const filters: Array<RequestStatus | "all"> = ["all", "pending", "approved", "declined", "returned"];
  const staleClass = isStale ? "opacity-60" : "opacity-100";

  function selectStatus(next: RequestStatus | "all") {
    setStatusFilter(next);
    setPage(1);
  }

  return (
    <div ref={anchorRef} className="scroll-mt-24">
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filter loans by status">
        {filters.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={statusFilter === value}
            onClick={() => selectStatus(value)}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
              statusFilter === value
                ? "border-brand bg-brand text-white"
                : "border-line-strong bg-surface text-muted hover:border-brand/40 hover:text-ink"
            }`}
          >
            {value === "all" ? "All" : REQUEST_STATUS_LABEL[value]}
            <span className="text-xs opacity-80">{counts ? counts[value] : "…"}</span>
          </button>
        ))}
      </div>

      {data === undefined ? (
        <Skeleton className="h-72 w-full rounded-2xl" />
      ) : counts && counts.all === 0 ? (
        <EmptyState
          icon={<ListIcon className="h-6 w-6" />}
          illustration="admin-workbench"
          title="No loans yet"
          description="Borrow requests will appear here as soon as neighbours start lending."
        />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={<ListIcon className="h-6 w-6" />}
          title={`No ${statusFilter === "all" ? "" : REQUEST_STATUS_LABEL[statusFilter].toLowerCase()} loans`}
          description="Nothing matches this filter right now."
        />
      ) : (
        <>
          <div
            key={data.page}
            className={`overflow-x-auto rounded-2xl border border-line bg-surface shadow-sm animate-fade-up transition-opacity ${staleClass}`}
            aria-busy={isStale || undefined}
          >
            <table className="w-full min-w-[820px] text-left text-sm" data-testid="admin-loans-table">
              <caption className="sr-only">All borrow requests on LendLoop</caption>
              <thead className="border-b border-line bg-paper/70 text-xs uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">Tool</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Lender</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Borrower</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Dates</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Returned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((loan) => (
                  <tr key={loan._id} className="align-top">
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-ink">{loan.toolName}</div>
                      <div className="mt-0.5 text-xs text-muted">
                        {categoryLabel(loan.category)}
                        {loan.listingRemoved ? " · listing removed" : ""}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-ink">{loan.ownerName}</td>
                    <td className="px-4 py-3.5 text-ink">{loan.borrowerName}</td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-ink">
                      {formatDate(loan.startDate)}
                      <span className="text-muted"> → </span>
                      {formatDate(loan.endDate)}
                    </td>
                    <td className="px-4 py-3.5">
                      <RequestStatusBadge status={loan.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-muted">
                      {loan.returnedAt ? formatDateTime(loan.returnedAt) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function ListingsPanel() {
  const { page, setPage, anchorRef } = usePage();
  const { data, isStale } = useKeptData(useQuery(api.tools.listAll, { page }));
  const [deleting, setDeleting] = useState<RemovableTool | null>(null);

  if (data === undefined) {
    return <Skeleton className="h-72 w-full rounded-2xl" />;
  }

  const staleClass = isStale ? "opacity-60" : "opacity-100";

  return (
    <div ref={anchorRef} className="scroll-mt-24">
      {data.items.length === 0 ? (
        <EmptyState
          icon={<WrenchIcon className="h-6 w-6" />}
          illustration="admin-workbench"
          title="No active listings"
          description="Listings shared by members will show up here. Admins can remove any listing that breaks the community's trust."
        />
      ) : (
        <>
          <ul
            key={data.page}
            className={`space-y-3 animate-fade-up transition-opacity ${staleClass}`}
            data-testid="admin-listings-list"
            aria-busy={isStale || undefined}
          >
            {data.items.map((tool) => (
              <li key={tool._id}>
              <article className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <CategoryIcon category={tool.category} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold tracking-tight text-ink">{tool.name}</h3>
                      <AvailabilityBadge availability={tool.availability} />
                      {tool.pendingCount > 0 ? (
                        <Badge tone="amber">
                          {tool.pendingCount} pending {tool.pendingCount === 1 ? "request" : "requests"}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs font-medium uppercase tracking-[0.08em] text-muted">
                      {categoryLabel(tool.category)} · {conditionLabel(tool.condition)}
                    </p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                      <Avatar name={tool.ownerName} className="h-5 w-5 text-[10px]" />
                      <span className="font-medium text-ink">{tool.ownerName}</span>
                      {tool.ownerTrusted ? <TrustedBadge /> : null}
                    </p>
                  </div>
                </div>
                <Button
                  variant="danger-ghost"
                  size="sm"
                  className="self-start sm:self-center"
                  onClick={() =>
                    setDeleting({
                      _id: tool._id,
                      name: tool.name,
                      pendingCount: tool.pendingCount,
                      isActiveLoan: tool.availability === "unavailable",
                      isAdminAction: true,
                    })
                  }
                  aria-label={`Remove ${tool.name}`}
                >
                  <TrashIcon className="h-4 w-4" />
                  Remove listing
                </Button>
              </article>
            </li>
          ))}
          </ul>
          <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
        </>
      )}
      <DeleteToolModal tool={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function MembersPanel() {
  const me = useQuery(api.users.current);
  const { page, setPage, anchorRef } = usePage();
  const { data, isStale } = useKeptData(useQuery(api.users.listForAdmin, { page }));

  if (data === undefined || me === undefined) {
    return <Skeleton className="h-72 w-full rounded-2xl" />;
  }

  const staleClass = isStale ? "opacity-60" : "opacity-100";

  return (
    <div ref={anchorRef} className="scroll-mt-24">
      <div
        key={data.page}
        className={`overflow-x-auto rounded-2xl border border-line bg-surface shadow-sm animate-fade-up transition-opacity ${staleClass}`}
        aria-busy={isStale || undefined}
      >
        <table className="w-full min-w-[680px] text-left text-sm" data-testid="admin-members-table">
          <caption className="sr-only">LendLoop members and their roles</caption>
          <thead className="border-b border-line bg-paper/70 text-xs uppercase tracking-[0.08em] text-muted">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Member</th>
              <th scope="col" className="px-4 py-3 font-semibold">Role</th>
              <th scope="col" className="px-4 py-3 font-semibold">Trusted Lender</th>
              <th scope="col" className="px-4 py-3 text-right font-semibold">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.items.map((member) => (
              <MemberRow key={member._id} member={member} isSelf={member._id === me?._id} />
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
    </div>
  );
}

function MemberRow({
  member,
  isSelf,
}: {
  member: {
    _id: Id<"users">;
    name: string;
    email: string;
    role: "user" | "admin";
    trustedLender: boolean;
  };
  isSelf: boolean;
}) {
  const setTrustedLender = useMutation(api.users.setTrustedLender);
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function toggleTrust() {
    setBusy(true);
    const next = !member.trustedLender;
    try {
      await setTrustedLender({ userId: member._id, trustedLender: next });
      toast.push({
        tone: "success",
        title: next ? "Trusted Lender badge granted" : "Trusted Lender badge revoked",
        description: next
          ? `${member.name} is now shown as a Trusted Lender on their listings.`
          : `${member.name} is no longer marked as a Trusted Lender.`,
      });
    } catch (error) {
      toast.push({ tone: "error", title: "Couldn't update trusted status", description: getErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <tr>
      <td className="px-4 py-3.5">
        <div className="flex items-center gap-3">
          <Avatar name={member.name} />
          <div className="min-w-0">
            <div className="font-medium text-ink">
              {member.name}
              {isSelf ? <span className="ml-2 text-xs font-normal text-muted">(you)</span> : null}
            </div>
            <div className="truncate text-xs text-muted">{member.email}</div>
          </div>
        </div>
      </td>
      <td className="px-4 py-3.5">
        <RoleBadge role={member.role} />
      </td>
      <td className="px-4 py-3.5">
        {member.trustedLender ? <TrustedBadge /> : <span className="text-sm text-muted">Not yet</span>}
      </td>
      <td className="px-4 py-3.5 text-right">
        {isSelf ? (
          <span className="text-xs text-muted">Managed by you</span>
        ) : (
          <Button
            variant={member.trustedLender ? "secondary" : "primary"}
            size="sm"
            loading={busy}
            onClick={toggleTrust}
            aria-label={
              member.trustedLender ? `Revoke Trusted Lender for ${member.name}` : `Mark ${member.name} as Trusted Lender`
            }
          >
            {member.trustedLender ? "Revoke trusted" : "Mark trusted"}
          </Button>
        )}
      </td>
    </tr>
  );
}

function AutomationPanel() {
  const [onlyAttention, setOnlyAttention] = useState(false);
  const { page, setPage, anchorRef } = usePage();
  const counts = useQuery(api.automation.countsForAdmin);
  const queryArgs = onlyAttention ? { onlyAttention: true, page } : { page };
  const { data, isStale } = useKeptData(useQuery(api.automation.listForAdmin, queryArgs));
  const staleClass = isStale ? "opacity-60" : "opacity-100";

  function selectAttention(next: boolean) {
    setOnlyAttention(next);
    setPage(1);
  }

  return (
    <div ref={anchorRef} className="scroll-mt-24">
      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <SummaryCard label="Sent" value={counts?.sent ?? 0} tone="green" icon={<CheckIcon className="h-4 w-4" />} />
        <SummaryCard label="Pending / retrying" value={counts?.pending ?? 0} tone="amber" icon={<ClockIcon className="h-4 w-4" />} />
        <SummaryCard label="Failed" value={counts?.failed ?? 0} tone="red" icon={<AlertIcon className="h-4 w-4" />} />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-sm text-muted">
          Request notifications leave Convex through a signed, retrying outbox. Overdue reminders run
          daily in n8n and write back idempotently. Workflow failures reported by n8n land here too.
        </p>
        <div className="flex shrink-0 gap-2" role="group" aria-label="Filter automation events">
          <Button variant={onlyAttention ? "secondary" : "primary"} size="sm" onClick={() => selectAttention(false)} aria-pressed={!onlyAttention}>
            All events
          </Button>
          <Button variant={onlyAttention ? "primary" : "secondary"} size="sm" onClick={() => selectAttention(true)} aria-pressed={onlyAttention}>
            Needs attention
          </Button>
        </div>
      </div>

      {data === undefined ? (
        <Skeleton className="h-72 w-full rounded-2xl" />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={onlyAttention ? <CheckIcon className="h-6 w-6" /> : <ZapIcon className="h-6 w-6" />}
          illustration={onlyAttention ? "step-return" : "request-inbox"}
          title={onlyAttention ? "Nothing needs attention" : "No automation events yet"}
          description={
            onlyAttention
              ? "Every notification and reminder has been delivered. Failed or pending events will show up here."
              : "Create a borrow request or run the overdue reminder workflow to see automation activity."
          }
        />
      ) : (
        <>
          <ul
            key={`${onlyAttention}-${data.page}`}
            className={`space-y-3 animate-fade-up transition-opacity ${staleClass}`}
            data-testid="automation-events-list"
            aria-busy={isStale || undefined}
          >
            {data.items.map((event) => {
            const tone =
              event.status === "sent" ? "text-brand bg-brand-soft" : event.status === "failed" ? "text-danger bg-danger-soft" : "text-sun bg-sun-soft";
            const StatusIcon = event.status === "sent" ? CheckIcon : event.status === "failed" ? AlertIcon : ClockIcon;
            return (
              <li
                key={event._id}
                className={`rounded-2xl border bg-surface p-4 shadow-sm ${
                  event.status === "failed" ? "border-danger/30" : "border-line"
                }`}
                data-testid="automation-event"
                data-event-status={event.status}
                data-event-type={event.eventType}
              >
                <div className="flex items-start gap-3.5">
                  <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
                    <StatusIcon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">
                        {EVENT_TYPE_LABEL[event.eventType] ?? event.eventType}
                        {event.toolName ? ` · ${event.toolName}` : ""}
                      </h3>
                      <Badge tone={event.status === "sent" ? "green" : event.status === "failed" ? "red" : "amber"}>
                        {event.status === "sent" ? "Sent" : event.status === "failed" ? "Failed" : "Pending"}
                      </Badge>
                      {event.eventType === "request_notification" && event.requestStatus ? (
                        <Badge tone="neutral">{REQUEST_STATUS_LABEL[event.requestStatus]}</Badge>
                      ) : null}
                      <Badge tone="neutral">
                        {event.attempts} {event.attempts === 1 ? "attempt" : "attempts"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {event.sentAt
                        ? `Delivered ${relativeTime(event.sentAt)} · created ${formatDateTime(event.createdAt)}`
                        : `Created ${relativeTime(event.createdAt)} · updated ${formatDateTime(event.updatedAt)}`}
                      <span className="ml-2 font-mono text-[11px] text-muted/80" title={event.idempotencyKey}>
                        {event.idempotencyKey}
                      </span>
                    </p>
                    {event.lastError ? (
                      <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-danger/20 bg-danger-soft/60 px-3 py-2 text-xs text-danger">
                        <AlertIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span className="break-words font-mono">{event.lastError}</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              </li>
            );
            })}
          </ul>
          <Pagination page={data.page} totalPages={data.totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: number;
  tone: "green" | "amber" | "red";
  icon: ReactNode;
}) {
  const styles =
    tone === "green"
      ? "bg-brand-soft text-brand"
      : tone === "amber"
        ? "bg-sun-soft text-sun"
        : "bg-danger-soft text-danger";
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${styles}`}>{icon}</span>
      <div>
        <p className="text-2xl font-semibold leading-none tracking-tight text-ink">{value}</p>
        <p className="mt-1 text-xs font-medium text-muted">{label}</p>
      </div>
    </div>
  );
}
