import {
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { contracts } from "./contracts.js";
import type {
  RedlineChangeType,
  RedlineParty,
  RedlineStatus,
} from "@pact/types";

export const redlines = pgTable(
  "redlines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    // UUID stored as a ProseMirror mark in the Yjs doc
    markId: uuid("mark_id").notNull(),
    changeType: text("change_type")
      .notNull()
      .$type<RedlineChangeType>(),
    authorId: text("author_id"), // null if external counterparty with no account
    party: text("party").notNull().$type<RedlineParty>(),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<RedlineStatus>(),
    originalText: text("original_text"),
    proposedText: text("proposed_text").notNull(),
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("redlines_contract_idx").on(table.contractId),
    index("redlines_status_idx").on(table.contractId, table.status),
  ]
);
