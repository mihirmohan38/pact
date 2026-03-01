import {
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { contracts } from "./contracts.js";
import type { CommentVisibility } from "@pact/types";

export const commentGroups = pgTable("comment_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: text("org_id").notNull(), // references organization.id
  name: text("name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const commentGroupMembers = pgTable("comment_group_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id")
    .notNull()
    .references(() => commentGroups.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull(),
});

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    // UUID stored as a ProseMirror mark in the Yjs doc — content lives here in Postgres
    anchorMarkId: uuid("anchor_mark_id").notNull(),
    visibility: text("visibility")
      .notNull()
      .$type<CommentVisibility>(),
    // Required when visibility = 'group'
    groupId: uuid("group_id").references(() => commentGroups.id),
    authorId: text("author_id").notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("comments_contract_idx").on(table.contractId),
    index("comments_anchor_idx").on(table.anchorMarkId),
  ]
);

export const commentThreads = pgTable("comment_threads", {
  id: uuid("id").primaryKey().defaultRandom(),
  commentId: uuid("comment_id")
    .notNull()
    .references(() => comments.id, { onDelete: "cascade" }),
  authorId: text("author_id").notNull(),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  editedAt: timestamp("edited_at", { withTimezone: true }),
});
