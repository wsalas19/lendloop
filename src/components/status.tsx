import type { ReactNode } from "react";
import { Badge } from "@/components/ui/Badge";
import { ShieldCheckIcon } from "@/components/icons";

export type RequestStatus = "pending" | "approved" | "declined" | "returned";

const STATUS_META: Record<RequestStatus, { label: string; tone: "amber" | "green" | "red" | "blue" }> = {
  pending: { label: "Pending", tone: "amber" },
  approved: { label: "Approved", tone: "green" },
  declined: { label: "Declined", tone: "red" },
  returned: { label: "Returned", tone: "blue" },
};

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  const meta = STATUS_META[status];
  return (
    <Badge tone={meta.tone} dot>
      {meta.label}
    </Badge>
  );
}

export function AvailabilityBadge({ availability }: { availability: "available" | "unavailable" }) {
  return availability === "available" ? (
    <Badge tone="green" dot>
      Available
    </Badge>
  ) : (
    <Badge tone="amber" dot>
      Unavailable
    </Badge>
  );
}

export function TrustedBadge({ className = "" }: { className?: string }) {
  return (
    <Badge tone="green" className={className}>
      <ShieldCheckIcon className="h-3.5 w-3.5" />
      Trusted Lender
    </Badge>
  );
}

export function RoleBadge({ role }: { role: "user" | "admin" }) {
  return role === "admin" ? <Badge tone="brand">Admin</Badge> : <Badge tone="neutral">Member</Badge>;
}

export function Avatar({ name, className = "" }: { name: string; className?: string }): ReactNode {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <span
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink/8 text-[11px] font-semibold text-ink ${className}`}
      aria-hidden="true"
    >
      {initials || "?"}
    </span>
  );
}
