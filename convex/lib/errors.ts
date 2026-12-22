import { ConvexError } from "convex/values";

export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "PROFILE_NOT_READY"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "DATE_CONFLICT";

export type AppErrorData = {
  code: AppErrorCode;
  message: string;
};

/** Structured error surfaced to clients as ConvexError data. Messages are safe for end users. */
export function appError(code: AppErrorCode, message: string): ConvexError<AppErrorData> {
  return new ConvexError({ code, message });
}

export function isAppErrorData(value: unknown): value is AppErrorData {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return typeof record.code === "string" && typeof record.message === "string";
}
