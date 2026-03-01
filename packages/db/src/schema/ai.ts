import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
  vector,
} from "drizzle-orm/pg-core";
import { contracts } from "./contracts.js";
import { redlines } from "./redlines.js";
import type { NegotiationDecision } from "@pact/types";

export const negotiationRecords = pgTable(
  "negotiation_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id").notNull(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id),
    redlineId: uuid("redline_id").references(() => redlines.id),
    clauseType: text("clause_type").notNull(),
    contractType: text("contract_type"),
    // sha256 hashes for deduplication and lookup
    originalTextHash: text("original_text_hash").notNull(),
    proposedTextHash: text("proposed_text_hash").notNull(),
    finalText: text("final_text").notNull(),
    decision: text("decision").notNull().$type<NegotiationDecision>(),
    internalDiscussionSummary: text("internal_discussion_summary"),
    participants: jsonb("participants").$type<string[]>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("negotiation_records_org_idx").on(table.orgId),
    index("negotiation_records_clause_type_idx").on(
      table.orgId,
      table.clauseType
    ),
    // Idempotency: one record per redline
    index("negotiation_records_redline_idx").on(table.redlineId),
  ]
);

export const clauseEmbeddings = pgTable(
  "clause_embeddings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    negotiationRecordId: uuid("negotiation_record_id")
      .notNull()
      .references(() => negotiationRecords.id, { onDelete: "cascade" }),
    clauseText: text("clause_text").notNull(),
    // 1536-dim vector (Claude embeddings)
    embedding: vector("embedding", { dimensions: 1536 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // IVFFlat index created in a migration — not expressible in Drizzle schema yet
    // See migrations/add_vector_index.sql
    index("clause_embeddings_record_idx").on(table.negotiationRecordId),
  ]
);
