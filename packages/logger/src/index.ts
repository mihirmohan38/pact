import pino from "pino";

// DEBUG logs never reach production — enforced here, not per-app
const level = process.env.NODE_ENV === "production" ? "info" : "debug";

export const logger =
  process.env.NODE_ENV !== "production"
    ? pino({ level, transport: { target: "pino-pretty", options: { colorize: true } } })
    : pino({ level });

export type LoggerContext = Record<string, unknown>;

export function createChildLogger(context: LoggerContext) {
  return logger.child(context);
}

// All log event names are defined here to prevent typos and enable grep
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
  COMMENT_VISIBILITY_CHANGED: "comment.visibility_changed",

  // Redlines
  REDLINE_CREATED: "redline.created",
  REDLINE_ACCEPTED: "redline.accepted",
  REDLINE_REJECTED: "redline.rejected",

  // Sharing
  LINK_CREATED: "link.created",
  LINK_ACCESSED: "link.accessed",
  LINK_REVOKED: "link.revoked",
  LINK_EXPIRED: "link.expired",

  // Collab (Hocuspocus)
  COLLAB_CONNECTED: "collab.connect",
  COLLAB_DISCONNECTED: "collab.disconnect",
  COLLAB_WRITE_REJECTED: "collab.write_rejected",

  // Jobs (pg-boss)
  JOB_STARTED: "job.started",
  JOB_COMPLETE: "job.complete",
  JOB_RETRY: "job.retry",
  JOB_EXHAUSTED: "job.exhausted",

  // Snapshots
  SNAPSHOT_CREATED: "snapshot.created",
} as const;

export type LogEvent = (typeof LOG_EVENTS)[keyof typeof LOG_EVENTS];
