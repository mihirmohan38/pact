/**
 * Server-only HMAC-SHA256 collab token utility.
 *
 * Token format: base64url(JSON payload) + "." + hex(HMAC-SHA256)
 *
 * Why roll our own instead of using a JWT library?
 * - We only need one token type with a fixed 5-minute TTL.
 * - Node's built-in `crypto` module handles this in ~15 lines.
 * - Avoids a dependency and keeps the token format easy to audit.
 *
 * SECURITY: This file MUST remain server-only. Never import it in client
 * components or pages — it reads COLLAB_AUTH_SECRET from the process env.
 * The `"server-only"` sentinel below causes Next.js to throw a build error
 * if it's ever accidentally imported from a Client Component bundle.
 */
import "server-only";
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

/**
 * Reads and validates the COLLAB_AUTH_SECRET env var.
 * Throws at call time (not module load time) so unit tests can override it.
 */
function getSecret(): string {
  const secret = process.env.COLLAB_AUTH_SECRET;
  if (!secret) {
    throw new Error("COLLAB_AUTH_SECRET environment variable is required");
  }
  return secret;
}

/**
 * Computes HMAC-SHA256 over the encoded payload string and returns it as hex.
 */
function sign(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("hex");
}

// ─── Public API ───────────────────────────────────────────────────────────────

/** TTL for collab tokens: 60 seconds. Short TTL ensures mid-session access
 *  revocations are enforced quickly — the collab server disconnects connections
 *  with expired tokens, forcing a reconnect that re-checks `contract_accesses`
 *  via the token refresh endpoint. */
const TOKEN_TTL_SECONDS = 60;

/**
 * Creates a signed collab token for the given user/org/contract triple.
 *
 * @example
 * const token = createCollabToken({ userId, orgId, contractId })
 * // → "eyJ1c2VyS..."  (pass to HocuspocusProvider as `token`)
 */
export function createCollabToken(
  payload: Omit<CollabTokenPayload, "iat" | "exp">,
): string {
  const secret = getSecret();
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: CollabTokenPayload = {
    ...payload,
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };

  // base64url-encode the JSON payload (URL-safe, no padding issues).
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString("base64url");
  const signature = sign(encoded, secret);

  return `${encoded}.${signature}`;
}

/**
 * Verifies a collab token. Returns the decoded payload on success, or `null`
 * on any failure (wrong secret, expired, malformed, tampered).
 *
 * Uses `timingSafeEqual` to prevent timing attacks on the HMAC comparison.
 *
 * @example
 * const payload = verifyCollabToken(token)
 * if (!payload) throw new Error("Invalid token")
 * // payload.userId, payload.orgId, payload.contractId are verified
 */
export function verifyCollabToken(token: string): CollabTokenPayload | null {
  try {
    const secret = getSecret();
    const dotIndex = token.lastIndexOf(".");
    if (dotIndex === -1) return null;

    const encoded = token.slice(0, dotIndex);
    const providedSig = token.slice(dotIndex + 1);
    const expectedSig = sign(encoded, secret);

    // Constant-time comparison prevents timing-based secret extraction.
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

    // Reject expired tokens.
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now) return null;

    // Sanity-check required fields are present.
    if (!payload.userId || !payload.orgId || !payload.contractId) return null;

    return payload;
  } catch {
    // Any parse error (malformed JSON, bad base64, etc.) → reject.
    return null;
  }
}
