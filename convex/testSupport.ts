import { internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { categoryValidator, conditionValidator } from "./schema";
import type { Id } from "./_generated/dataModel";

/**
 * Local demo helper, also an internalMutation (CLI/admin-key only). Wipes all
 * tables so the e2e suite and screenshots can start from a deterministic state.
 * Never call this against a deployment whose data you care about.
 *   npx convex run testSupport:resetLocalDemoData
 */
export const resetLocalDemoData = internalMutation({
  args: {},
  handler: async (ctx) => {
    const tables = ["automationEvents", "borrowRequests", "tools", "users"] as const;
    const deleted: Record<string, number> = {};
    for (const table of tables) {
      const rows = await ctx.db.query(table).collect();
      for (const row of rows) {
        await ctx.db.delete(row._id);
      }
      deleted[table] = rows.length;
    }
    return deleted;
  },
});

/**
 * Test/demo helper, registered as an internalMutation so it is unreachable from
 * browsers and mobile clients (only the Convex CLI / admin key can run it).
 *
 * Seeds an approved loan whose endDate is already in the past so the overdue
 * reminder workflow can be exercised without waiting for a real date to pass.
 * Usage:
 *   npx convex run testSupport:seedOverdueLoan '{"ownerEmail":...}'
 */
export const seedOverdueLoan = internalMutation({
  args: {
    ownerClerkId: v.string(),
    ownerEmail: v.string(),
    ownerName: v.string(),
    borrowerClerkId: v.string(),
    borrowerEmail: v.string(),
    borrowerName: v.string(),
    toolName: v.string(),
    category: categoryValidator,
    condition: conditionValidator,
    description: v.string(),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    if (args.endDate >= new Date().toISOString().slice(0, 10)) {
      throw new Error("endDate must be in the past (YYYY-MM-DD) to seed an overdue loan.");
    }

    async function upsertUser(clerkId: string, email: string, name: string): Promise<Id<"users">> {
      const existing = await ctx.db
        .query("users")
        .withIndex("by_clerkId", (q) => q.eq("clerkId", clerkId))
        .unique();
      if (existing) {
        return existing._id;
      }
      return await ctx.db.insert("users", {
        clerkId,
        email: email.trim().toLowerCase(),
        name,
        role: "user",
        trustedLender: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }

    const ownerId = await upsertUser(args.ownerClerkId, args.ownerEmail, args.ownerName);
    const borrowerId = await upsertUser(args.borrowerClerkId, args.borrowerEmail, args.borrowerName);
    const now = Date.now();
    const toolId = await ctx.db.insert("tools", {
      ownerId,
      name: args.toolName,
      category: args.category,
      condition: args.condition,
      description: args.description,
      createdAt: now,
      updatedAt: now,
    });
    const requestId = await ctx.db.insert("borrowRequests", {
      toolId,
      ownerId,
      borrowerId,
      startDate: args.startDate,
      endDate: args.endDate,
      status: "approved",
      statusHistory: [
        { status: "pending", at: now - 86_400_000, by: borrowerId },
        { status: "approved", at: now - 86_400_000, by: ownerId },
      ],
      createdAt: now - 86_400_000,
      updatedAt: now - 86_400_000,
      decidedAt: now - 86_400_000,
    });

    return { toolId, requestId, ownerId, borrowerId };
  },
});
