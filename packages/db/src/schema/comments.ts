import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { contracts } from "./contracts";
import type { CommentVisibility, RedlineParty, ThreadVisibility } from "@pact/types";

// Comment Groups allow visibility scoping to a named subset of users
// (e.g. "Legal team only"). A group is org-scoped and reusable across contracts.
export const commentGroups = pgTable("comment_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: text("org_id").notNull(), // references organization.id (not a typed FK to avoid circular imports)
  name: text("name").notNull(),    // e.g. "Legal", "Finance"
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Join table: which users belong to which comment group.
export const commentGroupMembers = pgTable("comment_group_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id")
    .notNull()
    .references(() => commentGroups.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
});

// A comment is always anchored to a specific range in the document via a
// ProseMirror mark. The mark ID (a UUID) is stored both in the Yjs CRDT doc
// (as a mark attribute) and in this table. This decouples comment position
// from comment content — if the document shifts, the mark moves, but the
// comment row stays stable.
//
// Visibility model (Phase 5 — party-scoped):
//   internal — visible only to the author's party (org-internal or counterparty-internal)
//   external — visible to both parties (shared discussion)
//   group    — only members of the named commentGroup (schema exists, UI deferred)
//
// The `party` column records which party authored the comment. The API filter
// combines visibility + party: return external comments from anyone, plus
// internal comments only from the caller's own party.
export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    // UUID stored as a ProseMirror mark attribute in the Yjs document.
    // Lets us find the comment's current position in the document even after edits.
    anchorMarkId: uuid("anchor_mark_id").notNull(),
    visibility: text("visibility")
      .notNull()
      .$type<CommentVisibility>(),
    // Only set when visibility = 'group'. Determines which group can see this comment.
    groupId: uuid("group_id").references(() => commentGroups.id),
    // Which party authored this comment. Derived server-side from
    // ContractAccessContext.party — never accepted from the client.
    // Used together with visibility for party-scoped filtering.
    party: text("party")
      .notNull()
      .default("internal")
      .$type<RedlineParty>(),
    authorId: text("author_id").notNull(),
    // Display name for the comment author. For Pact users this is populated
    // from their profile; for imported .docx comments it's the Word author name.
    authorDisplayName: text("author_display_name").notNull(),
    // True when this comment was imported from a .docx file (not created in Pact).
    // Imported comments may not have a matching Pact user account.
    isImported: boolean("is_imported").notNull().default(false),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Fast lookup of all comments for a contract (used on every page load).
    index("comments_contract_idx").on(table.contractId),
    // Fast lookup of a comment from its document mark ID.
    index("comments_anchor_idx").on(table.anchorMarkId),
  ]
);

// Replies within a comment thread. A comment can have many thread replies.
// The initial comment body is stored in a separate first commentThread row
// (or could be stored on the comment itself in future — this is the current design).
//
// Each reply has its own visibility + party — a thread can contain a mix of
// party-internal ("should we push back on this?") and shared ("we'd like to
// clarify this clause") replies. The API filters replies the same way as
// comments: return external replies from anyone + internal replies from
// the caller's own party only.
export const commentThreads = pgTable("comment_threads", {
  id: uuid("id").primaryKey().defaultRandom(),
  commentId: uuid("comment_id")
    .notNull()
    .references(() => comments.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull(),
  // Display name for the reply author. Same semantics as comments.authorDisplayName.
  authorDisplayName: text("author_display_name").notNull(),
  body: text("body").notNull(),
  // Party-scoped visibility for this individual reply.
  // Defaults to 'internal' (party-only). Can be set to 'external' (shared).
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
// Drizzle relations enable the `with: { threads }` query API on comments.

export const commentsRelations = relations(comments, ({ many }) => ({
  threads: many(commentThreads),
}));

export const commentThreadsRelations = relations(commentThreads, ({ one }) => ({
  comment: one(comments, {
    fields: [commentThreads.commentId],
    references: [comments.id],
  }),
}));
