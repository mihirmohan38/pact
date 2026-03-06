/**
 * contract_accesses — tracks per-person invitations to a contract.
 *
 * Access control for Phase 5 (Controlled Sharing). Each row represents one
 * person who has been explicitly invited to a contract with a specific role.
 *
 * Key design decisions:
 *   - user_id is null until the invitee authenticates via the magic link flow.
 *     After auth, resolve-invite-token.ts links user_id by email match.
 *   - email is the source of truth for "who was invited".
 *   - is_external = true means counterparty party; false means internal team.
 *     The sharer sets this explicitly — it is NOT auto-derived from org membership.
 *   - expires_at is optional and manual (sharer sets it if they want a deadline).
 *     There is NO automatic expiry or cron job in Phase 5.
 *   - revoked_at is set by the sharer to remove access immediately.
 *     The row is kept for audit purposes — it is never hard-deleted.
 *   - UNIQUE (contract_id, email) prevents duplicate invites.
 *     Re-inviting the same address updates role/expiry (upsert on conflict).
 *
 * BACKLOG (Phase 7): When apps/worker is deployed, revocation and access events
 * should also trigger pg-boss jobs for email notification dispatch.
 */
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { contracts } from "./contracts";
import type { ContractShareRole } from "@pact/types";

export const contractAccesses = pgTable(
  "contract_accesses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    // Null until the invitee authenticates. Set by resolve-invite-token.ts
    // after the invitee clicks their magic link and completes auth.
    userId: text("user_id"),
    // The email address the invitation was sent to. Always set at invite time.
    email: text("email").notNull(),
    // Role determines what the invitee can do: view / comment / redline / edit.
    // Editor is blocked for is_external = true rows — enforced at API layer.
    role: text("role").notNull().$type<ContractShareRole>(),
    // Sharer-controlled: true = counterparty (opposite party in negotiations),
    // false = internal team member (same party as the contract owner).
    isExternal: boolean("is_external").notNull().default(false),
    // user_id of the org member who created this invite row.
    grantedBy: text("granted_by").notNull(),
    // Optional deadline — null means access persists until manually revoked.
    // Set by the sharer in the Share dialog expiry date picker.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    // Set by an org member to immediately remove access. Row is kept for audit.
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Fast lookup of all active access rows for a contract (e.g. Share dialog).
    index("contract_accesses_contract_idx").on(table.contractId),
    // Fast lookup of all contracts a user has been invited to (guest dashboard).
    index("contract_accesses_user_idx").on(table.userId),
    // Prevents duplicate invites to the same email on the same contract.
    // Re-inviting = upsert (role/expiry updated, new token created).
    uniqueIndex("contract_accesses_contract_email_uidx").on(
      table.contractId,
      table.email
    ),
  ]
);
