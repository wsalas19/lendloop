/**
 * Request signing shared by the Next.js app? No — by Convex functions and tests.
 * The n8n workflows embed the exact same canonicalisation + HMAC logic in Code
 * nodes (n8n cannot import local modules); tests/unit/signing.test.ts evaluates
 * the embedded n8n code against the same vectors to keep both sides in parity.
 *
 * Scheme (both directions):
 *   canonicalBody = body === "" ? "" : canonicalJson(JSON.parse(body))
 *   signingString = `${timestamp}.${canonicalBody}`
 *   signature     = hex(HMAC_SHA256(secret, signingString))
 *   timestamp     = Unix epoch seconds as a string; reject when |now - timestamp| > maxSkew
 *   headers       = x-lendloop-timestamp, x-lendloop-signature
 * GET requests sign an empty body, i.e. `${timestamp}.`.
 */

export const MAX_CLOCK_SKEW_SECONDS = 300;

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? "null" : serialized;
  }
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => (item === undefined ? "null" : canonicalJson(item)))
      .join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(",")}}`;
}

export function canonicalizeBody(body: string): string {
  return body.trim() === "" ? "" : canonicalJson(JSON.parse(body));
}

export function signingString(timestamp: string, canonicalBody: string): string {
  return `${timestamp}.${canonicalBody}`;
}

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[0-9a-f]+$/.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) {
    difference |= a[i] ^ b[i];
  }
  return difference === 0;
}

export async function computeSignature(
  secret: string,
  timestamp: string,
  canonicalBody: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(signingString(timestamp, canonicalBody)),
  );
  return toHex(new Uint8Array(mac));
}

export type VerifyFailureReason = "missing_headers" | "stale_timestamp" | "invalid_signature";

export type VerifyResult = { ok: true } | { ok: false; reason: VerifyFailureReason };

export function isFreshTimestamp(
  timestamp: string,
  nowSeconds: number,
  maxSkewSeconds = MAX_CLOCK_SKEW_SECONDS,
): boolean {
  if (!/^\d{1,12}$/.test(timestamp)) {
    return false;
  }
  const seconds = Number(timestamp);
  return Math.abs(nowSeconds - seconds) <= maxSkewSeconds;
}

export async function verifyRequestSignature(options: {
  secret: string;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  body: string;
  nowSeconds?: number;
  maxSkewSeconds?: number;
}): Promise<VerifyResult> {
  const { secret, timestamp, signature, body } = options;
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxSkewSeconds = options.maxSkewSeconds ?? MAX_CLOCK_SKEW_SECONDS;

  if (!timestamp || !signature) {
    return { ok: false, reason: "missing_headers" };
  }
  if (!isFreshTimestamp(timestamp, nowSeconds, maxSkewSeconds)) {
    return { ok: false, reason: "stale_timestamp" };
  }
  const provided = fromHex(signature.trim().toLowerCase());
  if (!provided) {
    return { ok: false, reason: "invalid_signature" };
  }
  let canonicalBody: string;
  try {
    canonicalBody = canonicalizeBody(body);
  } catch {
    return { ok: false, reason: "invalid_signature" };
  }
  const expectedHex = await computeSignature(secret, timestamp, canonicalBody);
  const expected = fromHex(expectedHex);
  if (!expected || !timingSafeEqual(expected, provided)) {
    return { ok: false, reason: "invalid_signature" };
  }
  return { ok: true };
}
