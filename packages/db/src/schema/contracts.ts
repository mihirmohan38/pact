import {
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organization } from "./auth.js";
import type { ContractStatus } from "@pact/types";

export const contracts = pgTable(
  "contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    contractType: text("contract_type"),
    status: text("status")
      .notNull()
      .default("draft")
      .$type<ContractStatus>(),
    createdBy: text("created_by").notNull(), // references user.id (text)
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    // Full-text search vector — populated via Postgres trigger
    searchVector: text("search_vector"),
  },
  (table) => [
    index("contracts_org_idx").on(table.orgId),
  ]
);

export const contractAccesses = pgTable("contract_accesses", {
  id: uuid("id").primaryKey().defaultRandom(),
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),
  userId: text("user_id"), // null for external link sessions
  role: text("role").notNull(), // 'owner' | 'editor' | 'commenter' | 'viewer'
  isExternal: text("is_external").notNull().default("false"),
  grantedBy: text("granted_by"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
