/**
 * Pure authorization policy. Every Convex mutation/query calls these helpers
 * after resolving the caller from ctx.auth.getUserIdentity(), so the same
 * rules unit tests exercise are the rules enforced in production.
 */

export type Role = "user" | "admin";
export type RequestStatus = "pending" | "approved" | "declined" | "returned";

export interface PolicyUser {
  _id: string;
  role: Role;
  trustedLender: boolean;
}

export interface ToolRef {
  ownerId: string;
}

export interface RequestRef {
  ownerId: string;
  borrowerId: string;
  toolId: string;
  status: RequestStatus;
  startDate: string;
  endDate: string;
}

export interface DateRange {
  startDate: string;
  endDate: string;
}

/** Owners may edit their own listings. Admins cannot edit other people's listings. */
export function canEditTool(user: PolicyUser, tool: ToolRef): boolean {
  return tool.ownerId === user._id;
}

/** Owners may remove their own listings; admins may remove any listing. */
export function canDeleteTool(user: PolicyUser, tool: ToolRef): boolean {
  return tool.ownerId === user._id || user.role === "admin";
}

/** Only admins can view every loan on the platform. */
export function canViewAllLoans(user: PolicyUser): boolean {
  return user.role === "admin";
}

/** Only admins can grant or revoke the Trusted Lender badge. */
export function canManageTrust(user: PolicyUser): boolean {
  return user.role === "admin";
}

/** Nobody can borrow the tool they listed themselves. */
export function canRequestTool(user: PolicyUser, tool: ToolRef): boolean {
  return tool.ownerId !== user._id;
}

/** A lender (and only that lender) can approve or decline a pending request on their tool. */
export function canDecideRequest(user: PolicyUser, request: RequestRef): boolean {
  return request.ownerId === user._id && request.status === "pending";
}

/** A lender (and only that lender) can mark an approved loan as returned. */
export function canMarkReturned(user: PolicyUser, request: RequestRef): boolean {
  return request.ownerId === user._id && request.status === "approved";
}

/** A request is visible to its lender, its borrower, and admins. */
export function canViewRequest(user: PolicyUser, request: RequestRef): boolean {
  return (
    request.ownerId === user._id ||
    request.borrowerId === user._id ||
    user.role === "admin"
  );
}

/** Inclusive overlap check for ISO (YYYY-MM-DD) dates. */
export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export function findOverlappingLoan<T extends DateRange>(
  existing: readonly T[],
  range: DateRange,
): T | undefined {
  return existing.find((loan) => rangesOverlap(loan, range));
}

/** Parses the comma-separated LENDLOOP_ADMIN_EMAILS env var into normalised emails. */
export function parseAdminEmails(raw: string | undefined | null): string[] {
  if (!raw) {
    return [];
  }
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter((email) => email.length > 0),
    ),
  );
}

/** Role assigned on every ensureUser call: admin only when the verified email is allow-listed. */
export function roleForEmail(email: string, rawAdminEmails: string | undefined | null): Role {
  const normalised = email.trim().toLowerCase();
  return parseAdminEmails(rawAdminEmails).includes(normalised) ? "admin" : "user";
}
