import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { requireOwner, requireUser } from "./lib/auth";
import { validateLoanRange } from "./lib/dates";
import { appError } from "./lib/errors";
import {
  canDecideRequest,
  canMarkReturned,
  canRequestTool,
  canViewAllLoans,
  findOverlappingLoan,
} from "./lib/policy";
import { enqueueRequestNotification } from "./lib/outbox";
import { projectActivity } from "./lib/projections";
import { transitionRequest } from "./lib/requestLifecycle";
import { requestStatusValidator } from "./schema";
import type { Doc, Id } from "./_generated/dataModel";

async function getToolOrThrow(ctx: QueryCtx, toolId: Id<"tools">): Promise<Doc<"tools">> {
  const tool = await ctx.db.get(toolId);
  if (!tool || tool.deletedAt !== undefined) {
    throw appError("NOT_FOUND", "That listing is no longer available.");
  }
  return tool;
}

async function approvedLoansForTool(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("borrowRequests")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

async function activityForRequest(ctx: QueryCtx, requestId: Id<"borrowRequests">) {
  const events = await ctx.db
    .query("automationEvents")
    .withIndex("by_request", (q) => q.eq("requestId", requestId))
    .order("desc")
    .take(8);
  return events.map(projectActivity);
}

/** Request to borrow a tool for an inclusive date range. */
export const create = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await getToolOrThrow(ctx, args.toolId);

    if (!canRequestTool(user, tool)) {
      throw appError("FORBIDDEN", "You cannot request to borrow your own tool.");
    }
    const range = validateLoanRange(args.startDate, args.endDate, Date.now());
    if (!range.ok) {
      throw appError("VALIDATION", range.message);
    }

    const approved = await approvedLoansForTool(ctx, tool._id);
    const approvedConflict = findOverlappingLoan(approved, args);
    if (approvedConflict) {
      throw appError(
        "DATE_CONFLICT",
        `This tool is already booked ${approvedConflict.startDate} to ${approvedConflict.endDate}. Try different dates.`,
      );
    }

    const myRequests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .collect();
    const duplicatePending = findOverlappingLoan(
      myRequests.filter((request) => request.toolId === tool._id && request.status === "pending"),
      args,
    );
    if (duplicatePending) {
      throw appError("CONFLICT", "You already have a pending request for this tool on those dates.");
    }

    const now = Date.now();
    const requestId = await ctx.db.insert("borrowRequests", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "pending",
      statusHistory: [{ status: "pending", at: now, by: user._id }],
      createdAt: now,
      updatedAt: now,
    });
    await enqueueRequestNotification(ctx, { requestId, status: "pending" });
    return requestId;
  },
});

/** "My requests": a page of loans the caller asked to borrow, newest first. */
export const listMineAsBorrower = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const result = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .paginate(args.paginationOpts);

    const page = await Promise.all(
      result.page.map(async (request) => {
        const [tool, owner, activity] = await Promise.all([
          ctx.db.get(request.toolId),
          ctx.db.get(request.ownerId),
          activityForRequest(ctx, request._id),
        ]);
        return {
          _id: request._id,
          toolId: request.toolId,
          toolName: tool?.name ?? "Removed listing",
          category: tool?.category ?? ("other" as const),
          listingRemoved: !tool || tool.deletedAt !== undefined,
          ownerId: request.ownerId,
          ownerName: owner?.name ?? "Former member",
          ownerTrusted: owner?.trustedLender ?? false,
          startDate: request.startDate,
          endDate: request.endDate,
          status: request.status,
          createdAt: request.createdAt,
          updatedAt: request.updatedAt,
          decidedAt: request.decidedAt ?? null,
          returnedAt: request.returnedAt ?? null,
          activity,
        };
      }),
    );
    return { ...result, page };
  },
});

const incomingFilterValidator = v.union(
  v.literal("all"),
  v.literal("pending"),
  v.literal("approved"),
  v.literal("history"),
);

/** "Incoming requests": a page of requests for the caller's tools, filterable by state. */
export const listIncoming = query({
  args: {
    filter: v.optional(incomingFilterValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const filter = args.filter ?? "all";

    const result =
      filter === "pending" || filter === "approved"
        ? await ctx.db
            .query("borrowRequests")
            .withIndex("by_owner_status", (q) => q.eq("ownerId", user._id).eq("status", filter))
            .order("desc")
            .paginate(args.paginationOpts)
        : filter === "history"
          ? await ctx.db
              .query("borrowRequests")
              .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
              .order("desc")
              .filter((q) =>
                q.or(q.eq(q.field("status"), "returned"), q.eq(q.field("status"), "declined")),
              )
              .paginate(args.paginationOpts)
          : await ctx.db
              .query("borrowRequests")
              .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
              .order("desc")
              .paginate(args.paginationOpts);

    const page = await Promise.all(
      result.page.map(async (request) => {
        const [tool, borrower, activity] = await Promise.all([
          ctx.db.get(request.toolId),
          ctx.db.get(request.borrowerId),
          activityForRequest(ctx, request._id),
        ]);
        return {
          _id: request._id,
          toolId: request.toolId,
          toolName: tool?.name ?? "Removed listing",
          category: tool?.category ?? ("other" as const),
          listingRemoved: !tool || tool.deletedAt !== undefined,
          borrowerId: request.borrowerId,
          borrowerName: borrower?.name ?? "Former member",
          borrowerTrusted: borrower?.trustedLender ?? false,
          startDate: request.startDate,
          endDate: request.endDate,
          status: request.status,
          createdAt: request.createdAt,
          updatedAt: request.updatedAt,
          decidedAt: request.decidedAt ?? null,
          returnedAt: request.returnedAt ?? null,
          activity,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Counts for the incoming-request filter tabs (all rows for this lender). */
export const incomingCounts = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .collect();
    const counts = { all: requests.length, pending: 0, approved: 0, history: 0 };
    for (const request of requests) {
      if (request.status === "pending") counts.pending += 1;
      else if (request.status === "approved") counts.approved += 1;
      else counts.history += 1;
    }
    return counts;
  },
});

/** Admin-only: a page of every loan on the platform, optionally filtered by status. */
export const listAllLoans = query({
  args: {
    status: v.optional(requestStatusValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (!canViewAllLoans(user)) {
      throw appError("FORBIDDEN", "Admin access is required to view all loans.");
    }
    const result = args.status
      ? await ctx.db
          .query("borrowRequests")
          .withIndex("by_status", (q) => q.eq("status", args.status!))
          .order("desc")
          .paginate(args.paginationOpts)
      : await ctx.db.query("borrowRequests").order("desc").paginate(args.paginationOpts);

    const page = await Promise.all(
      result.page.map(async (request) => {
        const [tool, owner, borrower] = await Promise.all([
          ctx.db.get(request.toolId),
          ctx.db.get(request.ownerId),
          ctx.db.get(request.borrowerId),
        ]);
        return {
          _id: request._id,
          toolId: request.toolId,
          toolName: tool?.name ?? "Removed listing",
          category: tool?.category ?? ("other" as const),
          listingRemoved: !tool || tool.deletedAt !== undefined,
          ownerId: request.ownerId,
          ownerName: owner?.name ?? "Former member",
          borrowerId: request.borrowerId,
          borrowerName: borrower?.name ?? "Former member",
          startDate: request.startDate,
          endDate: request.endDate,
          status: request.status,
          createdAt: request.createdAt,
          decidedAt: request.decidedAt ?? null,
          returnedAt: request.returnedAt ?? null,
        };
      }),
    );
    return { ...result, page };
  },
});

/** Counts per loan status for the admin filter chips. */
export const loanStatusCounts = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!canViewAllLoans(user)) {
      throw appError("FORBIDDEN", "Admin access is required to view all loans.");
    }
    const counts = { all: 0, pending: 0, approved: 0, declined: 0, returned: 0 };
    for (const status of ["pending", "approved", "declined", "returned"] as const) {
      const rows = await ctx.db
        .query("borrowRequests")
        .withIndex("by_status", (q) => q.eq("status", status))
        .collect();
      counts[status] = rows.length;
      counts.all += rows.length;
    }
    return counts;
  },
});

/** Lender approves a pending request on their own tool (re-checks date conflicts). */
export const approve = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request) {
      throw appError("NOT_FOUND", "That request no longer exists.");
    }
    // Ownership is enforced from the verified identity; only the lender may respond.
    requireOwner(user, request.ownerId, "Only the lender can respond to this request.");
    if (!canDecideRequest(user, request)) {
      throw appError("CONFLICT", "This request has already been decided.");
    }
    await getToolOrThrow(ctx, request.toolId);

    const approved = await approvedLoansForTool(ctx, request.toolId);
    const conflict = findOverlappingLoan(approved, request);
    if (conflict) {
      throw appError(
        "DATE_CONFLICT",
        `Another approved loan (${conflict.startDate} to ${conflict.endDate}) overlaps these dates. Decline this request instead.`,
      );
    }
    await transitionRequest(ctx, request, "approved", user._id);
    return null;
  },
});

/** Lender declines a pending request on their own tool. */
export const decline = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request) {
      throw appError("NOT_FOUND", "That request no longer exists.");
    }
    // Ownership is enforced from the verified identity; only the lender may respond.
    requireOwner(user, request.ownerId, "Only the lender can respond to this request.");
    if (!canDecideRequest(user, request)) {
      throw appError("CONFLICT", "This request has already been decided.");
    }
    await transitionRequest(ctx, request, "declined", user._id);
    return null;
  },
});

/** Lender marks an approved loan as returned, making the tool available again. */
export const markReturned = mutation({
  args: { requestId: v.id("borrowRequests") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const request = await ctx.db.get(args.requestId);
    if (!request) {
      throw appError("NOT_FOUND", "That request no longer exists.");
    }
    requireOwner(user, request.ownerId, "Only the lender can mark this loan as returned.");
    if (request.status === "returned") {
      throw appError("CONFLICT", "This loan has already been marked as returned.");
    }
    if (!canMarkReturned(user, request)) {
      throw appError("CONFLICT", "Only approved loans can be marked as returned.");
    }
    await transitionRequest(ctx, request, "returned", user._id);
    return null;
  },
});
