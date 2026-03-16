import pino from "pino";
import PinoPretty from "pino-pretty";

// In production, ship INFO and above to Axiom (structured JSON, no color).
// In development, DEBUG and above with pretty colors via pino-pretty.
// DEBUG logs never reach production — enforced here so individual callers
// don't need to think about log levels.
const level = process.env.NODE_ENV === "production" ? "info" : "debug";

// pino-pretty is used as a synchronous destination stream (not a transport).
// Pino's `transport` option spawns a worker thread via thread-stream, which
// breaks under pnpm's strict symlink layout + Next.js bundling. Using the
// stream constructor avoids the worker thread entirely.
export const logger =
  process.env.NODE_ENV !== "production"
    ? pino({ level }, PinoPretty({ colorize: true }))
    : pino({ level });

// A log context is a plain object of key-value pairs that get merged into
// every log line emitted by the child logger.
export type LoggerContext = Record<string, unknown>;

// createChildLogger adds structured context to all logs from a given scope.
// Use this in API routes and background jobs to tag logs with identifiers
// that make filtering in Axiom/Datadog easy.
//
//   const log = createChildLogger({ orgId, userId })
//   log.info({ event: LOG_EVENTS.CONTRACT_CREATED, contractId })
//   // → { orgId, userId, event: "contract.created", contractId, ... }
export function createChildLogger(context: LoggerContext) {
  return logger.child(context);
}

// Centralised event name constants. Using these instead of raw strings means:
//   1. Typos are caught at compile time (TypeScript narrows to `LogEvent`).
//   2. You can grep LOG_EVENTS.X to find every place an event is emitted.
//   3. Axiom dashboards can filter on exact event strings without guessing.
export const LOG_EVENTS = {
  // Auth
  AUTH_SIGNIN: "auth.signin",
  AUTH_SIGNUP: "auth.signup",
  AUTH_SIGNOUT: "auth.signout",

  // Contracts
  CONTRACT_CREATED: "contract.created",
  CONTRACT_DELETED: "contract.deleted",
  CONTRACT_EXPORTED: "contract.exported",
  CONTRACT_IMPORTED: "contract.imported",

  // Comments
  COMMENT_CREATED: "comment.created",
  COMMENT_RESOLVED: "comment.resolved",
  COMMENT_DELETED: "comment.deleted",
  COMMENT_VISIBILITY_CHANGED: "comment.visibility_changed",
  REPLY_CREATED: "reply.created",

  // Redlines
  REDLINE_CREATED: "redline.created",
  REDLINE_ACCEPTED: "redline.accepted",
  REDLINE_REJECTED: "redline.rejected",
  REDLINE_BULK_ACCEPTED: "redline.bulk_accepted",
  REDLINE_BULK_REJECTED: "redline.bulk_rejected",
  REDLINE_REPLY_CREATED: "redline.reply_created",

  // Sharing (external links — pre-Phase 5 anonymous token access)
  LINK_CREATED: "link.created",
  LINK_ACCESSED: "link.accessed",
  LINK_REVOKED: "link.revoked",
  LINK_EXPIRED: "link.expired",

  // Sharing (Phase 5 — invite-based access control)
  SHARE_ACCESS_GRANTED:  "share.access_granted",
  SHARE_ACCESS_REVOKED:  "share.access_revoked",
  SHARE_LINK_OPENED:     "share.link_opened",
  SHARE_MAGIC_LINK_USED: "share.magic_link_used",

  // Redlines — extended status
  REDLINE_WITHDRAWN: "redline.withdrawn",

  // Collab (Hocuspocus WebSocket server)
  COLLAB_CONNECTED: "collab.connect",
  COLLAB_DISCONNECTED: "collab.disconnect",
  COLLAB_WRITE_REJECTED: "collab.write_rejected",
  // Token validated successfully — user is allowed to connect to this document.
  COLLAB_AUTH_ACCEPTED: "collab.auth_accepted",
  // Token missing, expired, tampered, or user lacks access — connection rejected.
  COLLAB_AUTH_REJECTED: "collab.auth_rejected",

  // Jobs (pg-boss background queue)
  JOB_STARTED: "job.started",
  JOB_COMPLETE: "job.complete",
  JOB_RETRY: "job.retry",
  JOB_EXHAUSTED: "job.exhausted", // all retries failed

  // Snapshots
  SNAPSHOT_CREATED: "snapshot.created",

  // AI Batch Processing
  AI_BATCH_SUBMITTED: "ai.batch.submitted",
  AI_BATCH_COMPLETED: "ai.batch.completed",
  AI_BATCH_FAILED: "ai.batch.failed",
  AI_BATCH_POLL_ERROR: "ai.batch.poll_error",
  AI_BATCH_DEDUPLICATED: "ai.batch.deduplicated",
} as const;

// Derive the union type of all event strings from the object above.
// Useful for functions that accept an arbitrary event name.
export type LogEvent = (typeof LOG_EVENTS)[keyof typeof LOG_EVENTS];
