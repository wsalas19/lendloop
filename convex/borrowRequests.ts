import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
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

/** "My requests": loans the caller asked to borrow. */
export const listMineAsBorrower = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .collect();

    return await Promise.all(
      requests.map(async (request) => {
        const tool = await ctx.db.get(request.toolId);
        const owner = await ctx.db.get(request.ownerId);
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
          activity: await activityForRequest(ctx, request._id),
        };
      }),
    );
  },
});

/** "Incoming requests": requests other people made for the caller's tools. */
export const listIncoming = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const requests = await ctx.db
      .query("borrowRequests")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .collect();

    return await Promise.all(
      requests.map(async (request) => {
        const tool = await ctx.db.get(request.toolId);
        const borrower = await ctx.db.get(request.borrowerId);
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
          activity: await activityForRequest(ctx, request._id),
        };
      }),
    );
  },
});

/** Admin-only: every loan on the platform. */
export const listAllLoans = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    if (!canViewAllLoans(user)) {
      throw appError("FORBIDDEN", "Admin access is required to view all loans.");
    }
    const requests = await ctx.db.query("borrowRequests").order("desc").collect();
    return await Promise.all(
      requests.map(async (request) => {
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
