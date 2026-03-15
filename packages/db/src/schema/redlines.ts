import {
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { contracts } from "./contracts";
import type {
  RedlineChangeType,
  RedlineParty,
  RedlineSource,
  RedlineStatus,
  ThreadVisibility,
} from "@pact/types";

// A redline tracks a proposed change to specific text in the document.
// Like comments, redlines are anchored to a ProseMirror mark in the Yjs
// document via markId — the mark moves with the text as the document is edited.
//
// Lifecycle: pending → accepted | rejected
//   When a redline is accepted or rejected, the application:
//   1. Updates status + resolvedBy + resolvedAt here.
//   2. Enqueues a pg-boss job to extract a NegotiationRecord (see ai.ts).
//      This feeds the AI memory engine — it's the core data collection pipeline.
export const redlines = pgTable(
  "redlines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    // UUID of the ProseMirror mark in the Yjs document that highlights
    // the redlined text range. Stored as a mark attribute in the CRDT.
    markId: uuid("mark_id").notNull(),
    // Optional group ID linking related redlines. A "replace" is modeled as
    // a delete + insert pair sharing the same groupId. Standalone inserts or
    // deletes have groupId = null.
    groupId: uuid("group_id"),
    // Type of edit: 'insert' (new text added), 'delete' (text removed),
    // 'modify' (existing text replaced with new text).
    changeType: text("change_type")
      .notNull()
      .$type<RedlineChangeType>(),
    // null if the redline was made by an external counterparty without a Pact account
    // (i.e., via an external share link with redline permission).
    authorId: text("author_id"),
    // Display name for UI — same pattern as comments.authorDisplayName.
    authorDisplayName: text("author_display_name").notNull(),
    // 'internal' — our side proposed this change
    // 'counterparty' — the other party proposed this change
    // This distinction is what lets the AI learn "what do counterparties
    // typically push back on?" separately from "what do we propose?"
    party: text("party").notNull().$type<RedlineParty>(),
    // Current state of this redline: 'pending' | 'accepted' | 'rejected'
    status: text("status")
      .notNull()
      .default("pending")
      .$type<RedlineStatus>(),
    // How the redline was created: 'manual' (user typed) or 'ai' (applied from AI review).
    source: text("source").notNull().default("manual").$type<RedlineSource>(),
    originalText: text("original_text"), // null for pure insertions
    proposedText: text("proposed_text").notNull(),
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("redlines_contract_idx").on(table.contractId),
    // Covers the common "show me all pending redlines on this contract" query.
    index("redlines_status_idx").on(table.contractId, table.status),
    index("redlines_group_idx").on(table.groupId),
  ]
);

// Replies on a redline card. Same pattern as commentThreads but for redlines.
// This lets users discuss a proposed change before accepting/rejecting it.
//
// Each reply has its own visibility + party — a redline thread can mix
// party-internal discussion ("should we accept this?") with shared replies
// ("we need clarification on scope").
export const redlineThreads = pgTable("redline_threads", {
  id: uuid("id").primaryKey().defaultRandom(),
  redlineId: uuid("redline_id")
    .notNull()
    .references(() => redlines.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull(),
  authorDisplayName: text("author_display_name").notNull(),
  body: text("body").notNull(),
  // Party-scoped visibility for this individual reply.
  visibility: text("visibility")
    .notNull()
    .default("internal")
    .$type<ThreadVisibility>(),
  // Which party authored this reply. Derived server-side.
  party: text("party")
    .notNull()
    .default("internal")
    .$type<RedlineParty>(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  editedAt: timestamp("edited_at", { withTimezone: true }),
});

// ─── Relations ────────────────────────────────────────────────────────────────

export const redlinesRelations = relations(redlines, ({ many }) => ({
  threads: many(redlineThreads),
}));

export const redlineThreadsRelations = relations(redlineThreads, ({ one }) => ({
  redline: one(redlines, {
    fields: [redlineThreads.redlineId],
    references: [redlines.id],
  }),
}));
