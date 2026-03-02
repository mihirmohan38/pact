import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// The audit log records every significant action taken in the system.
// It is the compliance and forensics trail — critical for regulated customers.
//
// RULES:
//   1. Append-only: never UPDATE or DELETE rows in this table.
//   2. Non-blocking: if writing the audit log fails, it must NOT fail the
//      primary operation. Catch errors and log to stderr instead.
//   3. Write after the primary operation succeeds, not before.
//
// The audit log is separate from application logs (Pino/Axiom). Application logs
// are transient and operational; the audit log is a permanent record of user actions.
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    // null for system-initiated actions (e.g. background jobs) or
    // external counterparty actions where no user account exists.
    userId: text("user_id"),
    // Structured action name — always matches a LOG_EVENTS constant from @pact/logger.
    // e.g. 'comment.created', 'redline.accepted', 'link.accessed'
    action: text("action").notNull(),
    // The type of thing being acted on — used to reconstruct context.
    // e.g. 'comment', 'redline', 'snapshot', 'external_link'
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    // Action-specific context. Schema varies by action type.
    // e.g. for redline.accepted: { contractId, clauseType, party }
    metadata: jsonb("metadata"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // "Show audit log for org, newest first" — the primary access pattern.
    index("audit_logs_org_idx").on(table.orgId, table.createdAt),
    // "Show history for a specific comment/redline/link" — used in detail views.
    index("audit_logs_resource_idx").on(table.resourceType, table.resourceId),
  ]
);
