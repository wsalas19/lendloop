import { describe, expect, it } from "vitest";
import {
  canDecideRequest,
  canDeleteTool,
  canEditTool,
  canManageTrust,
  canMarkReturned,
  canRequestTool,
  canViewAllLoans,
  canViewRequest,
  findOverlappingLoan,
  parseAdminEmails,
  rangesOverlap,
  roleForEmail,
  type PolicyUser,
  type RequestRef,
} from "../../convex/lib/policy";
import {
  buildReminderKey,
  dateStringUtc,
  daysBetween,
  isAcceptableReminderRunDate,
  isValidDateString,
  parseReminderKey,
  validateLoanRange,
} from "../../convex/lib/dates";
import {
  sanitizeErrorMessage,
  validateToolInput,
} from "../../convex/lib/validation";

const owner: PolicyUser = { _id: "u_owner", role: "user", trustedLender: false };
const other: PolicyUser = { _id: "u_other", role: "user", trustedLender: false };
const admin: PolicyUser = { _id: "u_admin", role: "admin", trustedLender: false };

const tool = { ownerId: "u_owner" };

function request(overrides: Partial<RequestRef> = {}): RequestRef {
  return {
    ownerId: "u_owner",
    borrowerId: "u_other",
    toolId: "t_1",
    status: "pending",
    startDate: "2026-12-22",
    endDate: "2026-12-24",
    ...overrides,
  };
}

describe("tool permissions", () => {
  it("lets only the owner edit a listing, even when an admin is asking", () => {
    expect(canEditTool(owner, tool)).toBe(true);
    expect(canEditTool(other, tool)).toBe(false);
    expect(canEditTool(admin, tool)).toBe(false);
  });

  it("lets the owner or an admin remove a listing", () => {
    expect(canDeleteTool(owner, tool)).toBe(true);
    expect(canDeleteTool(admin, tool)).toBe(true);
    expect(canDeleteTool(other, tool)).toBe(false);
  });

  it("never lets anyone request their own tool", () => {
    expect(canRequestTool(owner, tool)).toBe(false);
    expect(canRequestTool(other, tool)).toBe(true);
    expect(canRequestTool(admin, tool)).toBe(true);
  });
});

describe("request permissions", () => {
  it("allows the lender (and only the lender) to decide a pending request", () => {
    expect(canDecideRequest(owner, request())).toBe(true);
    expect(canDecideRequest(other, request())).toBe(false);
    expect(canDecideRequest(admin, request())).toBe(false);
  });

  it("rejects deciding requests that are not pending", () => {
    for (const status of ["approved", "declined", "returned"] as const) {
      expect(canDecideRequest(owner, request({ status }))).toBe(false);
    }
  });

  it("allows only the lender to mark an approved loan returned", () => {
    expect(canMarkReturned(owner, request({ status: "approved" }))).toBe(true);
    expect(canMarkReturned(other, request({ status: "approved" }))).toBe(false);
    expect(canMarkReturned(admin, request({ status: "approved" }))).toBe(false);
    expect(canMarkReturned(owner, request({ status: "pending" }))).toBe(false);
    expect(canMarkReturned(owner, request({ status: "returned" }))).toBe(false);
  });

  it("shows a request only to its two parties and admins", () => {
    const subject = request();
    expect(canViewRequest(owner, subject)).toBe(true);
    expect(canViewRequest(other, subject)).toBe(true);
    expect(canViewRequest(admin, subject)).toBe(true);
    expect(canViewRequest({ _id: "u_stranger", role: "user", trustedLender: false }, subject)).toBe(false);
  });

  it("restricts platform-wide loan viewing and trust management to admins", () => {
    expect(canViewAllLoans(admin)).toBe(true);
    expect(canViewAllLoans(owner)).toBe(false);
    expect(canManageTrust(admin)).toBe(true);
    expect(canManageTrust(owner)).toBe(false);
  });
});

describe("admin bootstrap from LENDLOOP_ADMIN_EMAILS", () => {
  it("parses, normalises, dedupes and ignores blank entries", () => {
    expect(parseAdminEmails(" Admin@Example.com, , ops@example.com,admin@example.com ")).toEqual([
      "admin@example.com",
      "ops@example.com",
    ]);
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(parseAdminEmails("")).toEqual([]);
  });

  it("assigns admin only when the verified email matches the allow-list", () => {
    expect(roleForEmail("admin@example.com", "admin@example.com")).toBe("admin");
    expect(roleForEmail("ADMIN@example.com ", "admin@example.com")).toBe("admin");
    expect(roleForEmail("someone@example.com", "admin@example.com")).toBe("user");
    expect(roleForEmail("admin@example.com", undefined)).toBe("user");
    expect(roleForEmail("admin@example.com", "")).toBe("user");
    expect(roleForEmail("admin@example.com.evil", "admin@example.com")).toBe("user");
  });
});

describe("date ranges and overlaps", () => {
  it("treats ranges as inclusive and detects overlaps", () => {
    const base = { startDate: "2026-12-22", endDate: "2026-12-24" };
    expect(rangesOverlap(base, { startDate: "2026-12-24", endDate: "2026-12-26" })).toBe(true);
    expect(rangesOverlap(base, { startDate: "2026-12-20", endDate: "2026-12-22" })).toBe(true);
    expect(rangesOverlap(base, { startDate: "2026-12-23", endDate: "2026-12-23" })).toBe(true);
    expect(rangesOverlap(base, { startDate: "2026-12-25", endDate: "2026-12-27" })).toBe(false);
    expect(rangesOverlap(base, { startDate: "2026-12-19", endDate: "2026-12-21" })).toBe(false);
  });

  it("finds the first overlapping approved loan", () => {
    const approved = [
      { id: "a", startDate: "2026-12-01", endDate: "2026-12-03" },
      { id: "b", startDate: "2026-12-22", endDate: "2026-12-24" },
    ];
    expect(findOverlappingLoan(approved, { startDate: "2026-12-24", endDate: "2026-12-28" })?.id).toBe("b");
    expect(findOverlappingLoan(approved, { startDate: "2026-12-10", endDate: "2026-12-12" })).toBeUndefined();
  });

  it("validates loan date ranges", () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    expect(validateLoanRange("2026-12-22", "2026-12-22", now).ok).toBe(true);
    expect(validateLoanRange("2026-12-24", "2026-12-22", now)).toEqual({
      ok: false,
      message: "The end date must be on or after the start date.",
    });
    expect(validateLoanRange("2026-12-21", "2026-12-23", now).ok).toBe(false);
    expect(validateLoanRange("2026-02-30", "2026-03-02", now).ok).toBe(false);
    expect(validateLoanRange("22-12-2026", "2026-12-23", now).ok).toBe(false);
    // A 90-day difference is the maximum; 91 days is rejected.
    expect(daysBetween("2026-12-22", "2027-03-21")).toBe(89);
    expect(validateLoanRange("2026-12-22", "2027-03-21", now).ok).toBe(true);
    expect(daysBetween("2026-12-22", "2027-03-22")).toBe(90);
    expect(validateLoanRange("2027-03-22", "2027-03-22", Date.parse("2027-03-01T00:00:00Z")).ok).toBe(true);
    expect(validateLoanRange("2026-12-22", "2027-03-23", now).ok).toBe(false);
  });

  it("validates calendar dates and UTC date strings", () => {
    expect(isValidDateString("2026-12-22")).toBe(true);
    expect(isValidDateString("2026-02-29")).toBe(false);
    expect(isValidDateString("2024-02-29")).toBe(true);
    expect(isValidDateString("2026-13-01")).toBe(false);
    expect(dateStringUtc(Date.parse("2026-12-22T23:59:59Z"))).toBe("2026-12-22");
    expect(dateStringUtc(Date.parse("2026-12-23T00:00:00Z"))).toBe("2026-12-23");
  });
});

describe("reminder idempotency keys", () => {
  it("builds and parses the deterministic requestId:endDate:YYYY-MM-DD key", () => {
    const key = buildReminderKey("req123", "2026-12-19", "2026-12-22");
    expect(key).toBe("req123:2026-12-19:2026-12-22");
    expect(parseReminderKey(key)).toEqual({ requestId: "req123", endDate: "2026-12-19", runDate: "2026-12-22" });
  });

  it("rejects malformed keys", () => {
    expect(parseReminderKey("no-colons")).toBeNull();
    expect(parseReminderKey("req:2026-12-19")).toBeNull();
    expect(parseReminderKey(":2026-12-19:2026-12-22")).toBeNull();
    expect(parseReminderKey("req:2026-13-40:2026-12-22")).toBeNull();
    expect(parseReminderKey("req:2026-12-19:not-a-date")).toBeNull();
  });

  it("accepts run dates within one UTC day of the server clock only", () => {
    const now = Date.parse("2026-12-22T00:30:00Z");
    expect(isAcceptableReminderRunDate("2026-12-22", now)).toBe(true);
    expect(isAcceptableReminderRunDate("2026-12-21", now)).toBe(true);
    expect(isAcceptableReminderRunDate("2026-12-23", now)).toBe(true);
    expect(isAcceptableReminderRunDate("2026-12-20", now)).toBe(false);
    expect(isAcceptableReminderRunDate("2026-12-24", now)).toBe(false);
    expect(isAcceptableReminderRunDate("garbage", now)).toBe(false);
  });
});

describe("tool input validation and error hygiene", () => {
  const valid = {
    name: "  Cordless   drill ",
    category: "power-tools",
    condition: "good",
    description: "  Includes two batteries and a charger.  ",
  };

  it("accepts and normalises valid tool input", () => {
    expect(validateToolInput(valid)).toEqual({
      ok: true,
      value: {
        name: "Cordless drill",
        category: "power-tools",
        condition: "good",
        description: "Includes two batteries and a charger.",
      },
    });
  });

  it("rejects short names, invalid categories/conditions and short or long descriptions", () => {
    expect(validateToolInput({ ...valid, name: " " }).ok).toBe(false);
    expect(validateToolInput({ ...valid, name: "x".repeat(81) }).ok).toBe(false);
    expect(validateToolInput({ ...valid, category: "spaceships" }).ok).toBe(false);
    expect(validateToolInput({ ...valid, condition: "broken" }).ok).toBe(false);
    expect(validateToolInput({ ...valid, description: "too short" }).ok).toBe(false);
    expect(validateToolInput({ ...valid, description: "x".repeat(601) }).ok).toBe(false);
  });

  it("keeps lastError single-line and bounded", () => {
    expect(sanitizeErrorMessage("line one\nline two\t\tend")).toBe("line one line two end");
    expect(sanitizeErrorMessage("x".repeat(500))).toHaveLength(240);
    expect(sanitizeErrorMessage("")).toBe("Unknown error");
    expect(sanitizeErrorMessage(undefined)).toBe("Unknown error");
  });
});
