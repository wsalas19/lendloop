import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { requireOwner, requireUser } from "./lib/auth";
import { appError } from "./lib/errors";
import { canDeleteTool } from "./lib/policy";
import { transitionRequest } from "./lib/requestLifecycle";
import { validateToolInput } from "./lib/validation";
import { categoryValidator, conditionValidator } from "./schema";
import type { Id } from "./_generated/dataModel";
import type { ToolCategory } from "../shared/categories";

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
 * PUBLIC, unauthenticated. Returns a paginated page of AVAILABLE tools with an
 * explicit projection of name + category ONLY. No document ids, owner fields,
 * description or condition — nothing beyond what the public board renders.
 * Soft-deleted tools and tools with an approved loan are filtered out (they are
 * rare, so pages stay full in practice).
 */
export const listPublic = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const busyToolIds = new Set(
      (await activeApprovedRequests(ctx)).map((request) => request.toolId.toString()),
    );
    const result = await ctx.db
      .query("tools")
      .order("desc")
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .paginate(args.paginationOpts);
    const page = result.page
      .filter((tool) => !busyToolIds.has(tool._id.toString()))
      .map((tool) => ({
        name: tool.name,
        category: tool.category,
      }));
    return { ...result, page };
  },
});

/** Public count of available tools (a single number, no PII) for the board summary. */
export const publicAvailableCount = query({
  args: {},
  handler: async (ctx) => {
    const busyToolIds = new Set(
      (await activeApprovedRequests(ctx)).map((request) => request.toolId.toString()),
    );
    const tools = await ctx.db
      .query("tools")
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .collect();
    return tools.filter((tool) => !busyToolIds.has(tool._id.toString())).length;
  },
});

/**
 * Authenticated browse view: one page of active listings with live availability
 * and safe owner info. Optional category filter runs on the `by_category` index.
 */
export const listAll = query({
  args: {
    category: v.optional(categoryValidator),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);

    const result = args.category
      ? await ctx.db
          .query("tools")
          .withIndex("by_category", (q) => q.eq("category", args.category!))
          .order("desc")
          .filter((q) => q.eq(q.field("deletedAt"), undefined))
          .paginate(args.paginationOpts)
      : await ctx.db
          .query("tools")
          .order("desc")
          .filter((q) => q.eq(q.field("deletedAt"), undefined))
          .paginate(args.paginationOpts);

    const myPending = (
      await ctx.db
        .query("borrowRequests")
        .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
        .collect()
    ).filter((request) => request.status === "pending");
    const pendingToolIds = new Set(myPending.map((request) => request.toolId.toString()));

    const page = await Promise.all(
      result.page.map(async (tool) => {
        const [activeLoan, owner, pending] = await Promise.all([
            getActiveLoanForTool(ctx, tool._id),
            ctx.db.get(tool.ownerId),
            ctx.db
              .query("borrowRequests")
              .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
              .collect(),
          ]);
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
            pendingCount: pending.length,
            createdAt: tool.createdAt,
            updatedAt: tool.updatedAt,
          };
        }),
    );
    return { ...result, page };
  },
});

/** Counts per category (plus "all") for the browse filter chips. */
export const categoryCounts = query({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    const tools = (await ctx.db.query("tools").collect()).filter(
      (tool) => tool.deletedAt === undefined,
    );
    const counts: Record<ToolCategory | "all", number> = {
      all: tools.length,
      "power-tools": 0,
      garden: 0,
      kitchen: 0,
      camping: 0,
      cleaning: 0,
      sports: 0,
      electronics: 0,
      other: 0,
    };
    for (const tool of tools) {
      counts[tool.category] += 1;
    }
    return counts;
  },
});

/** "My listings": a page of the caller's own active tools with their request counters. */
export const listMine = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const result = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .paginate(args.paginationOpts);

    const page = await Promise.all(
      result.page.map(async (tool) => {
          const [pending, activeLoan] = await Promise.all([
            ctx.db
              .query("borrowRequests")
              .withIndex("by_tool_status", (q) => q.eq("toolId", tool._id).eq("status", "pending"))
              .collect(),
            getActiveLoanForTool(ctx, tool._id),
          ]);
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
    return { ...result, page };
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
    requireOwner(user, tool.ownerId, "You can only edit your own listings.");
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
