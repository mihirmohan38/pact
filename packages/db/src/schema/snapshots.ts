import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { contracts } from "./contracts";
import type { SnapshotType } from "@pact/types";

// A snapshot is an immutable point-in-time copy of a contract's document content.
// Snapshots are NOT file copies — the full ProseMirror JSON document is stored
// directly in Postgres as JSONB. This keeps everything in one system and makes
// diffing between snapshots possible with pure SQL/application logic.
//
// Snapshot types:
//   manual           — user clicked "Save snapshot"
//   pre_share        — automatically created before generating an external link
//   post_negotiation — automatically created when a negotiation round closes
//   auto             — periodic auto-save (e.g. every N edits)
//
// Snapshots are the basis for the "compare versions" feature (Phase 6).
export const snapshots = pgTable(
  "snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    name: text("name").notNull(), // human-readable label, e.g. "Before counterparty review"
    // The complete ProseMirror document as JSON.
    // JSONB lets Postgres store and index it efficiently, and we can query
    // specific nodes if needed without pulling the whole document into JS.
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
    // Covers "list snapshots for contract, newest first".
    index("snapshots_contract_idx").on(table.contractId, table.createdAt),
  ]
);
