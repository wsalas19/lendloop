import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MAX_CLOCK_SKEW_SECONDS,
  canonicalJson,
  canonicalizeBody,
  computeSignature,
  isFreshTimestamp,
  signingString,
  verifyRequestSignature,
} from "../../shared/signing";

const SECRET = "unit-test-secret-not-used-anywhere-else-0123456789";
const NOW = 1_797_960_000;

describe("canonicalJson", () => {
  it("sorts object keys recursively without whitespace", () => {
    const value = { zebra: 1, alpha: { delta: true, beta: [3, 2, 1], charlie: null } };
    expect(canonicalJson(value)).toBe('{"alpha":{"beta":[3,2,1],"charlie":null,"delta":true},"zebra":1}');
  });

  it("is independent of insertion order", () => {
    const a = { b: 1, a: { y: "two", x: "one" }, c: [true, false] };
    const b = { c: [true, false], a: { x: "one", y: "two" }, b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it("preserves array order and canonicalises nested objects", () => {
    expect(canonicalJson([{ b: 1, a: 2 }, { d: 4, c: 3 }])).toBe('[{"a":2,"b":1},{"c":3,"d":4}]');
  });

  it("matches JSON.stringify for scalars, including escapes and unicode", () => {
    expect(canonicalJson("héllo \"world\"\n")).toBe(JSON.stringify("héllo \"world\"\n"));
    expect(canonicalJson(42.5)).toBe("42.5");
    expect(canonicalJson(true)).toBe("true");
    expect(canonicalJson(null)).toBe("null");
  });

  it("drops undefined object properties like JSON.stringify", () => {
    expect(canonicalJson({ b: undefined, a: 1 })).toBe('{"a":1}');
  });
});

describe("canonicalizeBody", () => {
  it("treats an empty body as the empty string (used by GET requests)", () => {
    expect(canonicalizeBody("")).toBe("");
    expect(canonicalizeBody("   ")).toBe("");
  });

  it("canonicalises JSON bodies regardless of key order or whitespace", () => {
    const raw = '{ "b": 2,\n  "a": 1 }';
    expect(canonicalizeBody(raw)).toBe('{"a":1,"b":2}');
  });

  it("throws on malformed JSON so the verifier can reject it", () => {
    expect(() => canonicalizeBody("{not json")).toThrow();
  });
});

describe("HMAC-SHA256 signing", () => {
  it("matches an independent Node crypto implementation", async () => {
    const timestamp = String(NOW);
    const body = canonicalJson({ b: 2, a: 1 });
    const expected = crypto.createHmac("sha256", SECRET).update(`${timestamp}.${body}`).digest("hex");
    await expect(computeSignature(SECRET, timestamp, body)).resolves.toBe(expected);
    expect(signingString(timestamp, body)).toBe(`${timestamp}.${body}`);
  });

  it("produces a 64-character lowercase hex digest", async () => {
    const signature = await computeSignature(SECRET, String(NOW), "{}");
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("isFreshTimestamp", () => {
  it("accepts timestamps inside the replay window, including the boundary", () => {
    expect(isFreshTimestamp(String(NOW), NOW)).toBe(true);
    expect(isFreshTimestamp(String(NOW - MAX_CLOCK_SKEW_SECONDS), NOW)).toBe(true);
    expect(isFreshTimestamp(String(NOW + MAX_CLOCK_SKEW_SECONDS), NOW)).toBe(true);
  });

  it("rejects timestamps outside the window and non-numeric values", () => {
    expect(isFreshTimestamp(String(NOW - MAX_CLOCK_SKEW_SECONDS - 1), NOW)).toBe(false);
    expect(isFreshTimestamp(String(NOW + MAX_CLOCK_SKEW_SECONDS + 1), NOW)).toBe(false);
    expect(isFreshTimestamp("not-a-timestamp", NOW)).toBe(false);
    expect(isFreshTimestamp("", NOW)).toBe(false);
  });
});

describe("verifyRequestSignature", () => {
  async function signedHeaders(body: string, timestamp = String(NOW)) {
    const canonical = canonicalizeBody(body);
    return {
      timestamp,
      signature: await computeSignature(SECRET, timestamp, canonical),
    };
  }

  it("accepts a correctly signed POST body", async () => {
    const body = JSON.stringify({ requestId: "r1", endDate: "2026-12-19", reminderKey: "r1:2026-12-19:2026-12-22" });
    const headers = await signedHeaders(body);
    await expect(
      verifyRequestSignature({ secret: SECRET, ...headers, body, nowSeconds: NOW }),
    ).resolves.toEqual({ ok: true });
  });

  it("accepts a correctly signed GET with an empty body", async () => {
    const timestamp = String(NOW);
    const signature = await computeSignature(SECRET, timestamp, "");
    await expect(
      verifyRequestSignature({ secret: SECRET, timestamp, signature, body: "", nowSeconds: NOW }),
    ).resolves.toEqual({ ok: true });
  });

  it("rejects tampered bodies, wrong secrets, and modified payload fields", async () => {
    const body = JSON.stringify({ a: 1, b: 2 });
    const headers = await signedHeaders(body);
    await expect(
      verifyRequestSignature({ secret: SECRET, ...headers, body: JSON.stringify({ a: 1, b: 3 }), nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "invalid_signature" });
    await expect(
      verifyRequestSignature({ secret: "another-secret", ...headers, body, nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("rejects a signature computed for a different timestamp", async () => {
    const body = "{}";
    const headers = await signedHeaders(body, String(NOW - 10));
    await expect(
      verifyRequestSignature({ secret: SECRET, timestamp: String(NOW), signature: headers.signature, body, nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("rejects stale timestamps even when the HMAC is valid", async () => {
    const body = "{}";
    const headers = await signedHeaders(body, String(NOW - 301));
    await expect(
      verifyRequestSignature({ secret: SECRET, ...headers, body, nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "stale_timestamp" });
  });

  it("rejects missing headers and malformed signatures", async () => {
    await expect(
      verifyRequestSignature({ secret: SECRET, timestamp: null, signature: null, body: "{}", nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "missing_headers" });
    await expect(
      verifyRequestSignature({ secret: SECRET, timestamp: String(NOW), signature: "zzzz", body: "{}", nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "invalid_signature" });
    const headers = await signedHeaders("{}");
    await expect(
      verifyRequestSignature({ secret: SECRET, ...headers, body: "{broken", nowSeconds: NOW }),
    ).resolves.toEqual({ ok: false, reason: "invalid_signature" });
  });
});

/**
 * The n8n workflows cannot import shared/signing.ts, so each signing Code node
 * embeds the same functions between `// <lendloop-signing>` markers. These
 * tests execute that embedded code and prove it matches the Convex side.
 */
describe("n8n workflow signing parity", () => {
  const workflowFiles = [
    "n8n/request-notification.json",
    "n8n/overdue-reminders.json",
    "n8n/error-handler.json",
  ];
  const markerPattern = /\/\/ <lendloop-signing>([\s\S]*?)\/\/ <\/lendloop-signing>/g;

  function extractBlocks(): Array<{ file: string; node: string; code: string }> {
    const blocks: Array<{ file: string; node: string; code: string }> = [];
    for (const file of workflowFiles) {
      const workflow = JSON.parse(fs.readFileSync(path.join(process.cwd(), file), "utf8")) as {
        nodes: Array<{ name: string; parameters?: { jsCode?: string } }>;
      };
      for (const node of workflow.nodes) {
        const code = node.parameters?.jsCode ?? "";
        for (const match of code.matchAll(markerPattern)) {
          blocks.push({ file, node: node.name, code: match[0] });
        }
      }
    }
    return blocks;
  }

  function loadEmbedded(block: string) {
    const factory = new Function(
      "crypto",
      "Buffer",
      `${block}\nreturn { canonicalJson, verifySignature, timingSafeEqualHex };`,
    );
    return factory(crypto, Buffer) as {
      canonicalJson: (value: unknown) => string;
      verifySignature: (
        secret: string,
        timestamp: string,
        signature: string,
        body: string,
        nowSeconds: number,
        maxSkewSeconds: number,
      ) => { ok: boolean; reason?: string };
      timingSafeEqualHex: (a: string, b: string) => boolean;
    };
  }

  it("embeds no literal secrets or webhook URLs in workflow files", () => {
    for (const file of workflowFiles) {
      const raw = fs.readFileSync(path.join(process.cwd(), file), "utf8");
      expect(raw, file).not.toMatch(/LENDLOOP_WEBHOOK_SECRET\s*[:=]\s*["'][0-9a-f]{16,}/i);
      expect(raw, file).not.toMatch(/https?:\/\/[a-z0-9-]+\.(trycloudflare\.com|lhr\.life|loca\.lt)/);
      expect(raw, file).not.toMatch(/N8N_API_KEY/);
    }
  });

  it("finds the expected number of embedded signing blocks", () => {
    const blocks = extractBlocks();
    // 1 verify + 2 signing nodes in overdue workflow + 1 signing node in error handler.
    expect(blocks.length).toBe(4);
  });

  it("n8n canonicalJson and verifySignature behave identically to shared/signing.ts", async () => {
    const vectors: unknown[] = [
      { zebra: 1, alpha: { delta: true, beta: [3, 2, 1], charlie: null } },
      { eventId: "e1", eventType: "borrow_request", requestId: "r1", toolName: "Drill", category: "power-tools", status: "pending", borrower: { email: "b@example.com", name: "Ben" }, owner: { email: "o@example.com", name: "Olivia" } },
      [{ b: 1, a: 2 }, "text", 7, false, null],
      { nested: { z: [{ y: 1, x: 2 }], a: "é\n\"" } },
    ];
    const blocks = extractBlocks();
    for (const block of blocks) {
      const embedded = loadEmbedded(block.code);
      for (const vector of vectors) {
        expect(embedded.canonicalJson(vector), `${block.file} / ${block.node}`).toBe(canonicalJson(vector));
      }

      const timestamp = String(NOW);
      const body = JSON.stringify(vectors[1]);
      const valid = await computeSignature(SECRET, timestamp, canonicalizeBody(body));
      expect(embedded.verifySignature(SECRET, timestamp, valid, body, NOW, MAX_CLOCK_SKEW_SECONDS)).toEqual({ ok: true });
      expect(embedded.verifySignature(SECRET, timestamp, "0".repeat(64), body, NOW, MAX_CLOCK_SKEW_SECONDS).ok).toBe(false);
      expect(embedded.verifySignature(SECRET, String(NOW - 301), valid, body, NOW, MAX_CLOCK_SKEW_SECONDS).reason).toBe("stale_timestamp");
      // Key order in the raw body must not matter: both sides sign the canonical form.
      const reordered = JSON.stringify({ status: "pending", owner: vectors[1] && (vectors[1] as { owner: unknown }).owner, borrower: (vectors[1] as { borrower: unknown }).borrower, category: "power-tools", toolName: "Drill", requestId: "r1", eventType: "borrow_request", eventId: "e1" });
      expect(embedded.verifySignature(SECRET, timestamp, valid, reordered, NOW, MAX_CLOCK_SKEW_SECONDS)).toEqual({ ok: true });
      // GET requests: empty body, string to sign is `${timestamp}.`
      const emptySig = await computeSignature(SECRET, timestamp, "");
      expect(embedded.verifySignature(SECRET, timestamp, emptySig, "", NOW, MAX_CLOCK_SKEW_SECONDS)).toEqual({ ok: true });
    }
  });
});
