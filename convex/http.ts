import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { isAppErrorData } from "./lib/errors";
import {
  MAX_CLOCK_SKEW_SECONDS,
  verifyRequestSignature,
  type VerifyFailureReason,
} from "../shared/signing";

const http = httpRouter();

const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function unauthorized(reason: VerifyFailureReason): Response {
  // Generic body: never echo which secret or expected signature was involved.
  return jsonResponse({ error: "unauthorized", reason }, 401);
}

/**
 * Verifies x-lendloop-timestamp + x-lendloop-signature (HMAC-SHA256 over
 * `${timestamp}.${canonicalBody}`, GET body = ""). Returns a 401/503 response
 * when the request must be rejected, or null when it is authentic and fresh.
 */
async function authenticate(
  request: Request,
  rawBody: string,
): Promise<{ denied: Response } | { denied: null }> {
  const secret = process.env.LENDLOOP_WEBHOOK_SECRET;
  if (!secret) {
    return { denied: jsonResponse({ error: "endpoint_not_configured" }, 503) };
  }
  const result = await verifyRequestSignature({
    secret,
    timestamp: request.headers.get("x-lendloop-timestamp"),
    signature: request.headers.get("x-lendloop-signature"),
    body: rawBody,
    maxSkewSeconds: MAX_CLOCK_SKEW_SECONDS,
  });
  return result.ok ? { denied: null } : { denied: unauthorized(result.reason) };
}

async function parseJsonObject(rawBody: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function readString(
  payload: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | null {
  const value = payload[key];
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    return null;
  }
  return trimmed;
}

function convexErrorMessage(error: unknown): string | null {
  if (error instanceof ConvexError && isAppErrorData(error.data)) {
    return error.data.message;
  }
  return null;
}

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => jsonResponse({ ok: true, service: "lendloop" })),
});

/**
 * Signed GET (n8n -> Convex): returns only overdue approved loans that have
 * not been reminded today, with minimal borrower fields.
 */
http.route({
  path: "/automation/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const auth = await authenticate(request, "");
    if (auth.denied) {
      return auth.denied;
    }
    const overdueLoans = await ctx.runQuery(internal.automation.getOverdueLoans, {});
    return jsonResponse({ overdueLoans, generatedAt: new Date().toISOString() });
  }),
});

/**
 * Signed POST (n8n -> Convex): idempotent reminder write-back.
 * Body: { requestId, endDate, reminderKey }.
 */
http.route({
  path: "/automation/reminders",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const auth = await authenticate(request, rawBody);
    if (auth.denied) {
      return auth.denied;
    }
    const payload = await parseJsonObject(rawBody);
    if (!payload) {
      return jsonResponse({ error: "invalid_json" }, 400);
    }
    const requestIdRaw = readString(payload, "requestId", 64);
    const endDate = readString(payload, "endDate", 10);
    const reminderKey = readString(payload, "reminderKey", 200);
    if (!requestIdRaw || !endDate || !reminderKey) {
      return jsonResponse({ error: "invalid_payload" }, 400);
    }
    try {
      const result = await ctx.runMutation(internal.automation.recordReminder, {
        requestId: requestIdRaw,
        endDate,
        reminderKey,
      });
      return jsonResponse({ ok: true, ...result }, 200);
    } catch (error) {
      const message = convexErrorMessage(error);
      if (message) {
        return jsonResponse({ error: "invalid_request", message }, 400);
      }
      throw error;
    }
  }),
});

/**
 * Signed POST (n8n Error Trigger workflow -> Convex): records a workflow
 * failure so admins see it in the app even if email delivery also fails.
 */
http.route({
  path: "/automation/incidents",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const auth = await authenticate(request, rawBody);
    if (auth.denied) {
      return auth.denied;
    }
    const payload = await parseJsonObject(rawBody);
    if (!payload) {
      return jsonResponse({ error: "invalid_json" }, 400);
    }
    const workflowName = readString(payload, "workflowName", 120);
    const executionId = readString(payload, "executionId", 80);
    const failedNode = readString(payload, "failedNode", 120);
    const errorMessage = readString(payload, "errorMessage", 500);
    if (!workflowName || !executionId || !failedNode || !errorMessage) {
      return jsonResponse({ error: "invalid_payload" }, 400);
    }
    const result = await ctx.runMutation(internal.automation.recordIncident, {
      workflowName,
      executionId,
      failedNode,
      errorMessage,
    });
    return jsonResponse({ ok: true, ...result }, 200);
  }),
});

// Wrong methods on automation paths are rejected before any work happens.
const rejectPost = httpAction(async () => jsonResponse({ error: "method_not_allowed" }, 405));
const rejectGet = httpAction(async () => jsonResponse({ error: "method_not_allowed" }, 405));

http.route({ path: "/automation/overdue-loans", method: "POST", handler: rejectPost });
http.route({ path: "/automation/reminders", method: "GET", handler: rejectGet });
http.route({ path: "/automation/incidents", method: "GET", handler: rejectGet });

export default http;
