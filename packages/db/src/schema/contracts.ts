import {
  boolean,
  customType,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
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
    // Document-level font family. Applied globally to the editor canvas via CSS.
    // Changing this strips all inline fontFamily marks so the whole doc is uniform.
    fontFamily: text("font_family").notNull().default("Lora"),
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
    // ─── Party Detection (v2) ──────────────────────────────────────────────────
    // Detected or user-confirmed party names. Set during .docx import (regex
    // party detection) or manually via the party confirmation dialog.
    // Used by AI prompts to frame findings from the user's perspective,
    // editor chrome to show "Wise ↔ BlackRock", and future memory engine.
    userPartyName: text("user_party_name"),
    counterpartyName: text("counterparty_name"),
    // True only after the user explicitly clicks "Confirm" in the party
    // confirmation dialog. False/null = auto-detected but not user-verified.
    // Used to decide whether to re-show the confirmation card on next visit.
    partiesConfirmed: boolean("parties_confirmed").default(false),

    // ─── Quick Scan (v2) ─────────────────────────────────────────────────────────
    // Result of the Haiku quick scan fired during .docx import (fire-and-forget).
    // Contains: parties[], contractType, overallRisk, executiveSummary[], topRedFlags[].
    // Single JSONB column — always read/written as a unit. Validated via
    // quickScanResultSchema.parse() at read time.
    // Null for contracts that pre-date v2 or where the quick scan failed/was skipped.
    quickScan: jsonb("quick_scan"),

    // ─── Delta Review Columns (v2.5a) ──────────────────────────────────────────
    // Maps detected party names → role. E.g. { "Acme Inc": "internal", "Globex Corp": "counterparty" }.
    // Set during party confirmation or .docx import. Used by delta review to
    // filter changes by party and by AI prompts for party-aware framing.
    partyMap: jsonb("party_map").$type<Record<string, "internal" | "counterparty">>(),

    // User's chosen review mode for this contract. 'full' = whole-document
    // review every time. 'delta' = incremental review of changes since last
    // baseline. Null = not yet chosen (defaults to full in the UI).
    reviewIntent: text("review_intent").$type<"full" | "delta">(),

    // Timestamp of the first full review completion. Used as the implicit
    // baseline for the first delta review when no explicit baseline exists.
    // Set once and never updated — it marks "when AI first saw this contract".
    initialBaselineDate: timestamp("initial_baseline_date", {
      withTimezone: true,
    }),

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

// Per-contract access control has been moved to contract-accesses.ts (Phase 5).
// The full table definition — including email, role, is_external, expires_at,
// revoked_at, and indexes — lives there. See schema/contract-accesses.ts.
