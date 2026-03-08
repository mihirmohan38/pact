/**
 * apps/collab — Hocuspocus WebSocket collaboration server
 *
 * Phase 3: HMAC auth + PostgreSQL persistence + role-based write guard.
 *
 * Auth flow:
 *   1. Browser sends a short-lived HMAC-signed token (created server-side in
 *      apps/web) as the `token` field of the Hocuspocus handshake.
 *   2. `onAuthenticate` verifies the token's signature, checks expiry, and
 *      confirms the token's `contractId` matches the document name the client
 *      is connecting to.
 *   3. On success, attaches `{ userId, orgId, contractId, isExternal, party,
 *      role, displayName, tokenExp }` to the connection context.
 *   4. On failure, throws — Hocuspocus closes the WebSocket with a 403.
 *
 * Token expiry enforcement:
 *   A periodic interval (every 30s) disconnects connections whose 60-second
 *   tokens have expired. The client's `onAuthenticationFailed` handler fetches
 *   a fresh token via GET /api/auth/collab-token, which calls
 *   `resolveContractAccess()`. If access was revoked, the refresh fails and
 *   the client is locked out — enforcing revocations within ~60s.
 *
 * Write guard:
 *   `onChange` enforces role-based write permissions. Viewers and commenters
 *   cannot modify the document. See `guards.ts` for the full policy.
 *
 * Persistence:
 *   The `Database` extension reads/writes the raw Yjs binary state to Postgres
 *   via the `contract_documents` table. Hocuspocus calls `fetch` on connect and
 *   `store` after every edit session.
 */
import "dotenv/config"; // loads apps/collab/.env (symlink → ../../.env) before any module reads process.env
import { createServer } from "node:http";
import { Server } from "@hocuspocus/server";
import * as Sentry from "@sentry/node";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { verifyCollabToken } from "./auth";
import { databaseExtension } from "./persistence";
import { checkWritePermission } from "./guards";

const PORT = parseInt(process.env.COLLAB_PORT ?? "1234", 10);
const log = createChildLogger({ service: "collab" });

/** Known stateless message types. Messages with unknown types are logged as warnings. */
const KNOWN_STATELESS_TYPES = new Set(["annotations-changed"]);

// Initialise Sentry error tracking (only in production where DSN is set).
const sentryDsn = process.env.SENTRY_DSN;
if (sentryDsn) {
  Sentry.init({ dsn: sentryDsn });
}

const server = Server.configure({
  // The Database extension handles fetch/store automatically.
  extensions: [databaseExtension],

  /**
   * Called for every new WebSocket connection before the document is opened.
   * Throwing here closes the connection with a 403.
   *
   * `data.token` is the HMAC-signed token created by `createCollabToken` in
   * apps/web. We verify the signature + expiry + contractId match before
   * allowing the connection through.
   */
  async onAuthenticate(data) {
    const token = data.token;

    if (!token) {
      log.warn({
        event: LOG_EVENTS.COLLAB_AUTH_REJECTED,
        documentName: data.documentName,
        reason: "missing_token",
      });
      throw new Error("Missing authentication token");
    }

    const payload = verifyCollabToken(token);

    if (!payload) {
      log.warn({
        event: LOG_EVENTS.COLLAB_AUTH_REJECTED,
        documentName: data.documentName,
        reason: "invalid_or_expired_token",
      });
      throw new Error("Invalid or expired authentication token");
    }

    // The document name must exactly match the contractId in the token.
    // This prevents a user from using a valid token for contract A to open
    // the Yjs document for contract B.
    if (payload.contractId !== data.documentName) {
      log.warn({
        event: LOG_EVENTS.COLLAB_AUTH_REJECTED,
        documentName: data.documentName,
        tokenContractId: payload.contractId,
        reason: "contract_id_mismatch",
      });
      throw new Error("Token contract ID does not match document name");
    }

    log.info({
      event: LOG_EVENTS.COLLAB_AUTH_ACCEPTED,
      documentName: data.documentName,
      userId: payload.userId,
      orgId: payload.orgId,
    });

    // Attaching to `data.context` makes the payload available in subsequent
    // hooks (onDisconnect, onChange, etc.) via `data.context`.
    data.context = {
      userId: payload.userId,
      orgId: payload.orgId,
      contractId: payload.contractId,
      isExternal: payload.isExternal,
      party: payload.party,
      role: payload.role,
      displayName: payload.displayName,
      tokenExp: payload.exp,
    };

    // Use Hocuspocus's native readOnly mechanism to enforce write permissions.
    // When readOnly is true, Hocuspocus rejects Yjs document updates at the
    // message level (before apply) while keeping the connection alive for reads.
    // This is more correct than onChange (which fires after apply).
    const writeResult = checkWritePermission({
      userId: payload.userId,
      contractId: payload.contractId,
      isExternal: payload.isExternal,
      party: payload.party,
      role: payload.role,
    });

    if (!writeResult.allowed) {
      data.connection.readOnly = true;
    }
  },

  /**
   * Relay stateless messages (e.g. "annotations-changed") to all other
   * connections on the same document. Without this, sendStateless() from
   * one client is received by the server but never forwarded to peers.
   *
   * Validates message type against a known whitelist and logs unknown types
   * at warn level for debugging.
   */
  async onStateless(data) {
    try {
      // Validate message structure before relaying.
      let msgType: string | undefined;
      try {
        const parsed = JSON.parse(data.payload) as { type?: string };
        msgType = parsed.type;
      } catch {
        log.warn({
          event: "collab.stateless_malformed",
          documentName: data.document.name,
          payload: data.payload.slice(0, 200),
        });
        return; // don't relay malformed messages
      }

      if (msgType && !KNOWN_STATELESS_TYPES.has(msgType)) {
        log.warn({
          event: "collab.stateless_unknown_type",
          documentName: data.document.name,
          type: msgType,
        });
      }

      // Broadcast to every connection on this document EXCEPT the sender.
      const senderSocketId = data.connection.socketId;
      data.document.broadcastStateless(
        data.payload,
        (conn) => conn.socketId !== senderSocketId,
      );
    } catch (err) {
      log.error({ event: "collab.stateless_error", err });
      Sentry.captureException(err);
    }
  },

  async onDisconnect(data) {
    log.info({
      event: LOG_EVENTS.COLLAB_DISCONNECTED,
      documentName: data.documentName,
    });
  },

  async onDestroy() {
    // Stop the token expiry enforcement interval on shutdown.
    clearInterval(tokenExpiryInterval);
  },
});

// ── Token expiry enforcement ──────────────────────────────────────────────────
// Every 30 seconds, scan all active connections and disconnect any whose token
// has expired. The client's `onAuthenticationFailed` handler fetches a fresh
// token from GET /api/auth/collab-token (which calls `resolveContractAccess`).
// If access was revoked in the meantime, the refresh fails → client locked out.
const TOKEN_EXPIRY_CHECK_INTERVAL_MS = 30_000;

const tokenExpiryInterval = setInterval(() => {
  const now = Math.floor(Date.now() / 1000);
  let disconnected = 0;

  for (const [, doc] of server.documents) {
    for (const conn of doc.getConnections()) {
      const exp = conn.context?.tokenExp as number | undefined;
      if (exp && exp < now) {
        conn.close();
        disconnected++;
      }
    }
  }

  if (disconnected > 0) {
    log.info({
      event: "collab.token_expiry_sweep",
      disconnectedCount: disconnected,
    });
  }
}, TOKEN_EXPIRY_CHECK_INTERVAL_MS);

// Don't let the interval prevent the process from exiting.
tokenExpiryInterval.unref();

// ── Health check HTTP endpoint ────────────────────────────────────────────────
// GET /health returns 200 with connection/document counts. Runs on a separate
// port because Hocuspocus manages its own HTTP server internally.
// Used by Fly.io and other orchestrators to detect hung processes.
const HEALTH_PORT = parseInt(process.env.COLLAB_HEALTH_PORT ?? String(PORT + 1), 10);

const healthServer = createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    let connectionCount = 0;
    for (const [, doc] of server.documents) {
      connectionCount += doc.getConnectionsCount();
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        status: "ok",
        documents: server.documents.size,
        connections: connectionCount,
        uptime: process.uptime(),
      }),
    );
    return;
  }

  res.writeHead(404);
  res.end();
});

healthServer.listen(HEALTH_PORT, () => {
  log.info({ msg: `Health check available at http://localhost:${HEALTH_PORT}/health` });
});

// Global unhandled rejection handler as a safety net for errors that escape
// Hocuspocus's hook error handling.
process.on("unhandledRejection", (reason) => {
  log.error({ msg: "Unhandled rejection in collab server", reason });
  Sentry.captureException(reason);
});

// Start the Hocuspocus WebSocket server on its own port.
server.listen(PORT);
log.info({ msg: `Hocuspocus listening on ws://localhost:${PORT}` });
