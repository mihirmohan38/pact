import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { contracts } from "./contracts.js";
import type { SnapshotType } from "@pact/types";

export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    // ProseMirror JSON document stored as JSONB — human-readable, diffable
    content: jsonb("content").notNull(),
    snapshotType: text("snapshot_type")
      .notNull()
      .default("manual")
      .$type<SnapshotType>(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("snapshots_contract_idx").on(table.contractId, table.createdAt),
  ]
);
