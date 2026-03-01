/**
 * apps/collab — Hocuspocus WebSocket collaboration server
 *
 * Phase 0: Minimal stub — server starts and accepts connections.
 *
 * Phase 1: Add PostgreSQL persistence adapter.
 * Phase 3: Add full auth hook (JWT validation + contract access check).
 *          Add onChange write guard (internal comment visibility enforcement).
 */
import { Server } from "@hocuspocus/server";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

const PORT = parseInt(process.env.COLLAB_PORT ?? "1234", 10);
const log = createChildLogger({ service: "collab" });

const server = Server.configure({
  port: PORT,

  async onAuthenticate(data) {
    // Phase 3: Validate JWT + contract access here.
    // For Phase 0/1, accept all connections (local dev only).
    log.info({
      event: LOG_EVENTS.COLLAB_CONNECTED,
      documentName: data.documentName,
    });
  },

  async onDisconnect(data) {
    log.info({
      event: LOG_EVENTS.COLLAB_DISCONNECTED,
      documentName: data.documentName,
    });
  },
});

server.listen();
log.info({ msg: `Hocuspocus listening on ws://localhost:${PORT}` });
