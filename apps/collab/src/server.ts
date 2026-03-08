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
 *      role, displayName }` to the connection context.
 *   4. On failure, throws — Hocuspocus closes the WebSocket with a 403.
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
import { Server } from "@hocuspocus/server";
import * as Sentry from "@sentry/node";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { verifyCollabToken } from "./auth";
import { databaseExtension } from "./persistence";
import { checkWritePermission } from "./guards";

const PORT = parseInt(process.env.COLLAB_PORT ?? "1234", 10);
const log = createChildLogger({ service: "collab" });

// Initialise Sentry error tracking (only in production where DSN is set).
const sentryDsn = process.env.SENTRY_DSN;
if (sentryDsn) {
  Sentry.init({ dsn: sentryDsn });
}

const server = Server.configure({
  port: PORT,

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
    };
  },

  /**
   * Called before a Yjs update is applied and broadcast.
   * Enforces role-based write permissions: viewers and commenters cannot
   * modify the document via WebSocket.
   */
  async onChange(data) {
    const ctx = data.context;
    if (!ctx) return; // no context = unauthenticated (shouldn't happen post-onAuthenticate)

    const result = checkWritePermission({
      userId: ctx.userId,
      contractId: ctx.contractId,
      isExternal: ctx.isExternal,
      party: ctx.party,
      role: ctx.role,
    });

    if (!result.allowed) {
      // Throwing in onChange prevents the update from being broadcast
      // and persisted.
      throw new Error(`Write rejected: ${result.reason}`);
    }
  },

  /**
   * Relay stateless messages (e.g. "annotations-changed") to all other
   * connections on the same document. Without this, sendStateless() from
   * one client is received by the server but never forwarded to peers.
   */
  async onStateless(data) {
    // Broadcast to every connection on this document EXCEPT the sender.
    const senderSocketId = data.connection.socketId;
    data.document.broadcastStateless(
      data.payload,
      (conn) => conn.socketId !== senderSocketId,
    );
  },

  async onDisconnect(data) {
    log.info({
      event: LOG_EVENTS.COLLAB_DISCONNECTED,
      documentName: data.documentName,
    });
  },

  // Catch any unhandled errors from hooks and report to Sentry so we get
  // alerted rather than silently swallowing failures.
  async onDestroy() {
    // no-op: required by Hocuspocus type but we have nothing to clean up
  },
});

// Global unhandled rejection handler as a safety net for errors that escape
// Hocuspocus's hook error handling.
process.on("unhandledRejection", (reason) => {
  log.error({ msg: "Unhandled rejection in collab server", reason });
  Sentry.captureException(reason);
});

server.listen();
log.info({ msg: `Hocuspocus listening on ws://localhost:${PORT}` });
