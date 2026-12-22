const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MAX_LOAN_DAYS = 90;

export function isValidDateString(value: string): boolean {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** Calendar date in UTC as YYYY-MM-DD. All loan dates are date-only (no timezone ambiguity). */
export function dateStringUtc(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function daysBetween(startDate: string, endDate: string): number {
  const start = Date.parse(`${startDate}T00:00:00.000Z`);
  const end = Date.parse(`${endDate}T00:00:00.000Z`);
  return Math.round((end - start) / DAY_MS);
}

export type RangeValidation = { ok: true } | { ok: false; message: string };

export function validateLoanRange(
  startDate: string,
  endDate: string,
  nowMs: number = Date.now(),
): RangeValidation {
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
    return { ok: false, message: "Choose valid start and end dates." };
  }
  if (endDate < startDate) {
    return { ok: false, message: "The end date must be on or after the start date." };
  }
  if (startDate < dateStringUtc(nowMs)) {
    return { ok: false, message: "The start date cannot be in the past." };
  }
  if (daysBetween(startDate, endDate) > MAX_LOAN_DAYS) {
    return { ok: false, message: `Loans can be at most ${MAX_LOAN_DAYS} days long.` };
  }
  return { ok: true };
}

/** Deterministic idempotency key for an overdue reminder: `${requestId}:${endDate}:${YYYY-MM-DD}`. */
export function buildReminderKey(requestId: string, endDate: string, runDate: string): string {
  return `${requestId}:${endDate}:${runDate}`;
}

export interface ParsedReminderKey {
  requestId: string;
  endDate: string;
  runDate: string;
}

export function parseReminderKey(key: string): ParsedReminderKey | null {
  const firstColon = key.indexOf(":");
  const lastColon = key.lastIndexOf(":");
  if (firstColon <= 0 || lastColon <= firstColon + 1 || lastColon === key.length - 1) {
    return null;
  }
  const requestId = key.slice(0, firstColon);
  const endDate = key.slice(firstColon + 1, lastColon);
  const runDate = key.slice(lastColon + 1);
  if (/[:]/.test(requestId) || !isValidDateString(endDate) || !isValidDateString(runDate)) {
    return null;
  }
  return { requestId, endDate, runDate };
}

/**
 * A reminder write-back is accepted for a run date within one UTC day of the
 * server's clock. This tolerates a run that crosses midnight while keeping the
 * key deterministic for the day it belongs to.
 */
export function isAcceptableReminderRunDate(
  runDate: string,
  nowMs: number = Date.now(),
): boolean {
  if (!isValidDateString(runDate)) {
    return false;
  }
  const today = dateStringUtc(nowMs);
  const yesterday = dateStringUtc(nowMs - DAY_MS);
  const tomorrow = dateStringUtc(nowMs + DAY_MS);
  return runDate === today || runDate === yesterday || runDate === tomorrow;
}
