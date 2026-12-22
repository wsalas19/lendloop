import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { appError } from "./errors";

type AuthCtx = Pick<QueryCtx, "auth" | "db"> | Pick<MutationCtx, "auth" | "db">;

/** Resolves the Clerk identity from the verified JWT. Never accepts IDs from the client. */
export async function requireIdentity(ctx: AuthCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw appError("UNAUTHENTICATED", "Sign in to continue.");
  }
  return identity;
}

/**
 * Resolves the caller's LendLoop user row from their Clerk identity. The row is
 * created by users.ensureUser, which derives role and email from the token.
 */
export async function requireUser(ctx: AuthCtx): Promise<Doc<"users">> {
  const identity = await requireIdentity(ctx);
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerkId", (q) => q.eq("clerkId", identity.subject))
    .unique();
  if (!user) {
    throw appError("PROFILE_NOT_READY", "Your profile is still being prepared. Please try again.");
  }
  return user;
}

export async function requireAdmin(ctx: AuthCtx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") {
    throw appError("FORBIDDEN", "Admin access is required for this action.");
  }
  return user;
}

export function requireOwner(
  user: Doc<"users">,
  ownerId: Id<"users">,
  message = "Only the owner can do that.",
): void {
  if (user._id !== ownerId) {
    throw appError("FORBIDDEN", message);
  }
}

/** Narrows an optional lookup and throws a consistent NOT_FOUND error. */
export function requireFound<T>(value: T | null, message: string): T {
  if (value === null) {
    throw appError("NOT_FOUND", message);
  }
  return value;
}
