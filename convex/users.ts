import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { requireAdmin, requireIdentity } from "./lib/auth";
import { appError } from "./lib/errors";
import { PAGE_SIZES, paginateArray } from "./lib/pagination";
import { roleForEmail } from "./lib/policy";

const nameMax = 80;
const emailMax = 254;

/**
 * Creates or refreshes the caller's profile from their verified Clerk identity.
 * Role is derived only from LENDLOOP_ADMIN_EMAILS; there is no client-settable
 * role input anywhere in the API.
 */
export const ensureUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const email = (identity.email ?? "").trim().toLowerCase();
    if (!email) {
      throw appError("VALIDATION", "Your Clerk account needs an email address to use LendLoop.");
    }
    if (email.length > emailMax) {
      throw appError("VALIDATION", "Your email address is too long.");
    }
    const rawName = (identity.name ?? identity.nickname ?? "").trim();
    const name = (rawName || email.split("@")[0]).slice(0, nameMax);
    // Admin bootstrap is deterministic: only a verified primary email that is
    // listed in LENDLOOP_ADMIN_EMAILS becomes admin; everyone else is "user".
    const adminEmails = process.env.LENDLOOP_ADMIN_EMAILS;
    const role = identity.emailVerified === false ? "user" : roleForEmail(email, adminEmails);
    const now = Date.now();

    const byClerkId = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (byClerkId) {
      if (
        byClerkId.email !== email ||
        byClerkId.name !== name ||
        byClerkId.role !== role
      ) {
        await ctx.db.patch(byClerkId._id, { email, name, role, updatedAt: now });
      }
      return byClerkId._id;
    }

    const byEmail = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (byEmail) {
      // Same verified email returning under a new Clerk identity: keep listings/history.
      await ctx.db.patch(byEmail._id, {
        clerkId: identity.subject,
        name,
        role,
        updatedAt: now,
      });
      return byEmail._id;
    }

    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      email,
      name,
      role,
      trustedLender: false,
      createdAt: now,
      updatedAt: now,
    });
  },
});

/** Returns null until ensureUser has created the profile, so the client can sync first. */
export const current = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return null;
    }
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) {
      return null;
    }
    return {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      trustedLender: user.trustedLender,
      createdAt: user.createdAt,
    };
  },
});

export const listForAdmin = query({
  args: { page: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").collect();
    const page = paginateArray(users, args.page, PAGE_SIZES.adminMembers);
    return {
      ...page,
      items: page.items.map((user) => ({
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        trustedLender: user.trustedLender,
        createdAt: user.createdAt,
      })),
    };
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trustedLender: v.boolean() },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (!target) {
      throw appError("NOT_FOUND", "That member no longer exists.");
    }
    if (target._id === admin._id) {
      throw appError("VALIDATION", "You cannot change your own Trusted Lender badge.");
    }
    await ctx.db.patch(target._id, {
      trustedLender: args.trustedLender,
      updatedAt: Date.now(),
    });
    return null;
  },
});
