/**
 * apps/collab — Hocuspocus token verification
 *
 * Symmetric counterpart to apps/web/lib/collab-token.ts.
 * Both sides use the same COLLAB_AUTH_SECRET and the same
 * base64url(JSON) + "." + hex(HMAC-SHA256) token format.
 *
 * This module is Node-only (uses `node:crypto`) and runs
 * exclusively in the collab server process. It never touches
 * the browser.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CollabTokenPayload {
  userId: string;
  orgId: string;
  contractId: string;
  /** Whether the user is an external/counterparty user (from contract_accesses). */
  isExternal: boolean;
  /** Party affiliation: "internal" or "counterparty". Used by the write guard. */
  party: string;
  /** Contract-level role: "viewer" | "commenter" | "reviewer" | "editor" | null (org member = full access). */
  role: string | null;
  /** Display name for cursor/presence awareness. */
  displayName: string;
  /** Issued-at: Unix timestamp in seconds */
  iat: number;
  /** Expiry: Unix timestamp in seconds */
  exp: number;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function getSecret(): string {
  const secret = process.env.COLLAB_AUTH_SECRET;
  if (!secret) {
    throw new Error("COLLAB_AUTH_SECRET environment variable is required");
  }
  return secret;
}

function sign(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("hex");
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Verifies a collab token produced by `createCollabToken` in apps/web.
 * Returns the decoded payload on success, or `null` on any failure
 * (wrong secret, expired, malformed, tampered).
 *
 * Uses constant-time comparison (`timingSafeEqual`) to prevent timing attacks.
 */
export function verifyCollabToken(token: string): CollabTokenPayload | null {
  try {
    const secret = getSecret();
    const dotIndex = token.lastIndexOf(".");
    if (dotIndex === -1) return null;

    const encoded = token.slice(0, dotIndex);
    const providedSig = token.slice(dotIndex + 1);
    const expectedSig = sign(encoded, secret);

    const providedBuf = Buffer.from(providedSig, "hex");
    const expectedBuf = Buffer.from(expectedSig, "hex");
    if (
      providedBuf.length !== expectedBuf.length ||
      !timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8")
    ) as CollabTokenPayload;

    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now) return null;

    if (!payload.userId || !payload.orgId || !payload.contractId) return null;

    return payload;
  } catch {
    return null;
  }
}
