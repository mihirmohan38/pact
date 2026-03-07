/**
 * Unit tests for apps/web/lib/collab-token.ts
 *
 * Tests:
 *   1. Valid token round-trips (create → verify → payload matches)
 *   2. Expired token returns null
 *   3. Tampered payload (wrong HMAC) returns null
 *   4. Missing COLLAB_AUTH_SECRET throws at createCollabToken
 *   5. Token signed with a different secret returns null on verify
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock "server-only" — in Next.js it throws if imported outside server context.
// In Vitest's node environment, we just stub it out.
vi.mock("server-only", () => ({}));

// We import the module after setting env vars (see individual beforeEach blocks).
// Because Vitest module resolution is per-file, we can rely on process.env mutations.

const VALID_SECRET = "test-secret-at-least-32-chars-long";
const PAYLOAD = {
  userId: "user_abc",
  orgId: "org_xyz",
  contractId: "ctr_123",
  isExternal: false,
  party: "internal",
  role: null as string | null,
  displayName: "Test User",
};

async function importModule() {
  // Dynamic import so we get a fresh module after env changes in some tests.
  // Vitest doesn't re-execute already-imported modules, so we import once here
  // and rely on the module reading process.env at call time (which it does).
  return import("@/lib/collab-token");
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("collab-token", () => {
  beforeEach(() => {
    process.env.COLLAB_AUTH_SECRET = VALID_SECRET;
    vi.resetModules();
  });

  // 1. Happy path: create → verify → payload matches
  it("round-trips a valid token correctly", async () => {
    const { createCollabToken, verifyCollabToken } = await importModule();

    const token = createCollabToken(PAYLOAD);
    expect(typeof token).toBe("string");
    expect(token).toContain(".");

    const result = verifyCollabToken(token);
    expect(result).not.toBeNull();
    expect(result?.userId).toBe(PAYLOAD.userId);
    expect(result?.orgId).toBe(PAYLOAD.orgId);
    expect(result?.contractId).toBe(PAYLOAD.contractId);
    expect(result?.isExternal).toBe(PAYLOAD.isExternal);
    expect(result?.party).toBe(PAYLOAD.party);
    expect(result?.displayName).toBe(PAYLOAD.displayName);
    expect(result?.iat).toBeTypeOf("number");
    expect(result?.exp).toBeGreaterThan(result?.iat ?? 0);
  });

  // 2. Expired token
  it("returns null for an expired token", async () => {
    const { verifyCollabToken } = await importModule();

    // Construct a token with exp in the past.
    const now = Math.floor(Date.now() / 1000);
    const expiredPayload = {
      userId: PAYLOAD.userId,
      orgId: PAYLOAD.orgId,
      contractId: PAYLOAD.contractId,
      isExternal: PAYLOAD.isExternal,
      party: PAYLOAD.party,
      displayName: PAYLOAD.displayName,
      iat: now - 600, // issued 10 minutes ago
      exp: now - 300, // expired 5 minutes ago
    };
    const encoded = Buffer.from(JSON.stringify(expiredPayload)).toString("base64url");
    const { createHmac } = await import("node:crypto");
    const sig = createHmac("sha256", VALID_SECRET).update(encoded).digest("hex");
    const expiredToken = `${encoded}.${sig}`;

    expect(verifyCollabToken(expiredToken)).toBeNull();
  });

  // 3. Tampered payload (HMAC mismatch)
  it("returns null when the payload has been tampered", async () => {
    const { createCollabToken, verifyCollabToken } = await importModule();

    const token = createCollabToken(PAYLOAD);
    const dotIndex = token.lastIndexOf(".");
    const encoded = token.slice(0, dotIndex);
    const sig = token.slice(dotIndex + 1);

    // Change the userId in the encoded payload but keep the original signature.
    const tamperedPayload = {
      ...JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")),
      userId: "attacker",
    };
    const tamperedEncoded = Buffer.from(JSON.stringify(tamperedPayload)).toString("base64url");
    const tamperedToken = `${tamperedEncoded}.${sig}`;

    expect(verifyCollabToken(tamperedToken)).toBeNull();
  });

  // 4. Missing COLLAB_AUTH_SECRET throws at createCollabToken
  it("throws when COLLAB_AUTH_SECRET is not set", async () => {
    delete process.env.COLLAB_AUTH_SECRET;
    const { createCollabToken } = await importModule();

    expect(() => createCollabToken(PAYLOAD)).toThrow("COLLAB_AUTH_SECRET");
  });

  // 5. Token signed with a different secret returns null
  it("returns null when token was signed with a different secret", async () => {
    // Create a token with one secret.
    process.env.COLLAB_AUTH_SECRET = "secret-A-at-least-32-chars-long!!";
    const { createCollabToken } = await importModule();
    const token = createCollabToken(PAYLOAD);

    // Now verify with a different secret.
    vi.resetModules();
    process.env.COLLAB_AUTH_SECRET = "secret-B-at-least-32-chars-long!!";
    const { verifyCollabToken } = await importModule();

    expect(verifyCollabToken(token)).toBeNull();
  });
});
