import { ConvexError } from "convex/values";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/**
 * Converts thrown errors into concise, user-safe copy. Structured ConvexError
 * data comes from our own mutations; everything else gets a generic fallback so
 * internals never leak into the UI or toasts.
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (isRecord(data) && typeof data.message === "string" && data.message.trim().length > 0) {
      return data.message;
    }
  }
  if (error instanceof Error) {
    const message = error.message;
    if (/not authenticated|unauthenticated|sign in/i.test(message)) {
      return "Your session has expired. Please sign in again.";
    }
    if (/failed to fetch|network|websocket|connection/i.test(message)) {
      return "We couldn't reach the server. Check your connection and try again.";
    }
  }
  return "Something went wrong. Please try again.";
}
