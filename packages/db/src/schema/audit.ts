import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// Audit logs are append-only. No UPDATE or DELETE operations are permitted.
// If a write fails, it must NOT fail the primary operation — log to stderr instead.
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    userId: text("user_id"), // null for system/external actions
    // e.g. 'comment.created', 'redline.accepted', 'link.accessed'
    action: text("action").notNull(),
    // e.g. 'comment', 'redline', 'snapshot', 'external_link'
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id").notNull(),
    // Action-specific context
    metadata: jsonb("metadata"),
    ipAddress: text("ip_address"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_org_idx").on(table.orgId, table.createdAt),
    index("audit_logs_resource_idx").on(table.resourceType, table.resourceId),
  ]
);
