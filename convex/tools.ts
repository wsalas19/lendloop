import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { v } from "convex/values";
import { requireUser } from "./lib/auth";
import { appError } from "./lib/errors";
import { canDeleteTool, canEditTool } from "./lib/policy";
import { transitionRequest } from "./lib/requestLifecycle";
import { validateToolInput } from "./lib/validation";
import { categoryValidator, conditionValidator } from "./schema";
import type { Doc, Id } from "./_generated/dataModel";

async function activeApprovedRequests(ctx: QueryCtx) {
  return await ctx.db
    .query("borrowRequests")
    .withIndex("by_status", (q) => q.eq("status", "approved"))
    .collect();
}

async function getActiveLoanForTool(ctx: QueryCtx, toolId: Id<"tools">) {
  return await ctx.db
    .query("borrowRequests")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .first();
}

/**
 * PUBLIC, unauthenticated. Returns AVAILABLE tools with an explicit projection
 * of name + category (+ opaque document id for keys). No owner fields, no
 * description, no counts — nothing that identifies a neighbour.
 */
export const listPublic = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db.query("tools").order("desc").collect();
    const busyToolIds = new Set(
      (await activeApprovedRequests(ctx)).map((request) => request.toolId.toString()),
    );
    return tools
      .filter((tool) => tool.deletedAt === undefined && !busyToolIds.has(tool._id.toString()))
      .map((tool) => ({
        _id: tool._id,
        name: tool.name,
        category: tool.category,
      }));
  },
});

/** Authenticated browse view: every active listing with live availability and safe owner info. */
export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = (await ctx.db.query("tools").order("desc").collect()).filter(
      (tool) => tool.deletedAt === undefined,
    );
    const approved = await activeApprovedRequests(ctx);
    const activeByTool = new Map(approved.map((request) => [request.toolId.toString(), request]));
    const myPending = (
      await ctx.db
        .query("borrowRequests")
        .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
        .collect()
    ).filter((request) => request.status === "pending");
    const pendingToolIds = new Set(myPending.map((request) => request.toolId.toString()));
    const allPending = await ctx.db
      .query("borrowRequests")
      .withIndex("by_status", (q) => q.eq("status", "pending"))
      .collect();
    const pendingCountByTool = new Map<string, number>();
    for (const request of allPending) {
      const key = request.toolId.toString();
      pendingCountByTool.set(key, (pendingCountByTool.get(key) ?? 0) + 1);
    }

    const ownerIds = Array.from(new Set(tools.map((tool) => tool.ownerId)));
    const owners = await Promise.all(ownerIds.map((ownerId) => ctx.db.get(ownerId)));
    const ownerById = new Map<string, Doc<"users">>();
    for (const owner of owners) {
      if (owner) {
        ownerById.set(owner._id.toString(), owner);
      }
    }

    return tools.map((tool) => {
      const activeLoan = activeByTool.get(tool._id.toString());
      const owner = ownerById.get(tool.ownerId.toString());
      return {
        _id: tool._id,
        name: tool.name,
        category: tool.category,
        condition: tool.condition,
        description: tool.description,
        ownerId: tool.ownerId,
        ownerName: owner?.name ?? "Neighbour",
        ownerTrusted: owner?.trustedLender ?? false,
        availability: activeLoan ? ("unavailable" as const) : ("available" as const),
        unavailableUntil: activeLoan?.endDate ?? null,
        hasPendingRequestFromMe: pendingToolIds.has(tool._id.toString()),
        pendingCount: pendingCountByTool.get(tool._id.toString()) ?? 0,
        createdAt: tool.createdAt,
        updatedAt: tool.updatedAt,
      };
    });
  },
});

/** "My listings": the caller's own active tools with their request counters. */
export const listMine = query({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const tools = (
      await ctx.db
        .query("tools")
        .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
        .order("desc")
        .collect()
    ).filter((tool) => tool.deletedAt === undefined);

    return await Promise.all(
      tools.map(async (tool) => {
        const pending = await ctx.db
          .query("borrowRequests")
          .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
          .collect();
        const activeLoan = await getActiveLoanForTool(ctx, tool._id);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          availability: activeLoan ? ("unavailable" as const) : ("available" as const),
          unavailableUntil: activeLoan?.endDate ?? null,
          activeLoanId: activeLoan?._id ?? null,
          pendingCount: pending.length,
          createdAt: tool.createdAt,
          updatedAt: tool.updatedAt,
        };
      }),
    );
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const validated = validateToolInput(args);
    if (!validated.ok) {
      throw appError("VALIDATION", validated.message);
    }
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      ...validated.value,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const update = mutation({
  args: {
    toolId: v.id("tools"),
    name: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.deletedAt !== undefined) {
      throw appError("NOT_FOUND", "That listing no longer exists.");
    }
    // Editing is strictly owner-only; admins can remove listings but not rewrite them.
    if (!canEditTool(user, tool)) {
      throw appError("FORBIDDEN", "You can only edit your own listings.");
    }
    const validated = validateToolInput(args);
    if (!validated.ok) {
      throw appError("VALIDATION", validated.message);
    }
    await ctx.db.patch(tool._id, {
      ...validated.value,
      updatedAt: Date.now(),
    });
    return null;
  },
});

export const remove = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await ctx.db.get(args.toolId);
    if (!tool || tool.deletedAt !== undefined) {
      throw appError("NOT_FOUND", "That listing no longer exists.");
    }
    if (!canDeleteTool(user, tool)) {
      throw appError("FORBIDDEN", "You can only remove your own listings.");
    }
    const activeLoan = await getActiveLoanForTool(ctx, tool._id);
    if (activeLoan) {
      throw appError(
        "CONFLICT",
        "This tool has an active loan. Mark it as returned before removing the listing.",
      );
    }

    // Soft delete keeps loan history intact while removing the tool from every listing view.
    const now = Date.now();
    await ctx.db.patch(tool._id, { deletedAt: now, deletedBy: user._id, updatedAt: now });

    // Pending requests on a removed listing are declined and their borrowers notified.
    const pending = await ctx.db
      .query("borrowRequests")
      .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
      .collect();
    for (const request of pending) {
      await transitionRequest(
        ctx,
        request,
        "declined",
        user._id,
        tool.ownerId === user._id ? "Listing removed by owner" : "Listing removed by admin",
      );
    }
    return null;
  },
});
