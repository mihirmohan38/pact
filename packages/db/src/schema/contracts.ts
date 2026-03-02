import {
  boolean,
  customType,
  index,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { organization } from "./auth";
import type { ContractStatus } from "@pact/types";

// Postgres bytea column — used to store raw binary data (Yjs document state).
// customType gives us TypeScript-level Uint8Array typing while Drizzle
// uses the underlying 'bytea' Postgres type.
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
  fromDriver(value: Buffer): Uint8Array {
    return new Uint8Array(value);
  },
  toDriver(value: Uint8Array): Buffer {
    return Buffer.from(value);
  },
});

// A contract is the top-level document entity in Pact.
// Every other table (comments, redlines, snapshots, accesses) hangs off a contract.
export const contracts = pgTable(
  "contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orgId: text("org_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    // Free-form label for the contract type (e.g. "MSA", "NDA", "SOW").
    // Used by the AI layer to group negotiation memory by contract category.
    contractType: text("contract_type"),
    // Lifecycle state — see ContractStatus in @pact/types for allowed values.
    // Stored as text so Drizzle can enforce the TypeScript union without a Postgres ENUM
    // (Postgres ENUMs are hard to migrate; text + .$type<> gives the same compile-time safety).
    status: text("status")
      .notNull()
      .default("draft")
      .$type<ContractStatus>(),
    // The user who created the contract. Intentionally a plain text FK rather
    // than a typed reference so it survives user deletion gracefully.
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Soft delete: set deletedAt instead of actually removing the row.
    // Queries filter isNull(contracts.deletedAt). This preserves audit trail
    // and makes accidental deletion recoverable.
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    // Postgres tsvector column for full-text search.
    // NOT populated by the application — a Postgres trigger on INSERT/UPDATE
    // automatically recomputes this from title + contractType.
    // Queried with: sql`${contracts.searchVector} @@ plainto_tsquery('english', ${q})`
    searchVector: text("search_vector"),
  },
  (table) => [
    // Covers the very common "list contracts for org" query.
    index("contracts_org_idx").on(table.orgId),
  ]
);

// Stores the raw Yjs binary document state for each contract.
// Written on every Hocuspocus `onStoreDocument` event; read on reconnect
// to restore the collaborative document. Keyed by contractId (1:1 with contracts).
//
// Why bytea? Yjs encodes its CRDT update log as a compact binary format
// (Uint8Array). Storing it as bytea is more efficient than base64 text and
// avoids any encoding/decoding overhead in the persistence layer.
export const contractDocuments = pgTable("contract_documents", {
  // Primary key mirrors contracts.id — one document state per contract.
  contractId: uuid("contract_id")
    .primaryKey()
    .references(() => contracts.id, { onDelete: "cascade" }),
  // The raw Yjs binary state, updated on every collaborative edit session.
  ydoc: bytea("ydoc").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Per-contract access control. Determines who can view, edit, or comment
// on a specific contract beyond the default org-wide membership.
export const contractAccesses = pgTable("contract_accesses", {
  id: uuid("id").primaryKey().defaultRandom(),
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),
  // null for external link sessions (counterparties without a Pact account).
  userId: text("user_id"),
  // Fine-grained role within this contract: 'owner' | 'editor' | 'commenter' | 'viewer'
  role: text("role").notNull(),
  // Whether this access was granted via an external share link (not org membership).
  isExternal: boolean("is_external").notNull().default(false),
  grantedBy: text("granted_by"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
