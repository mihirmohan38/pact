import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contracts } from "./contracts";
import type { LinkPermission } from "@pact/types";

// An external share link grants a counterparty (or anyone with the URL)
// access to a specific contract without requiring a Pact account.
//
// The permission model is additive and scoped per link:
//   view     — read-only access to non-internal content
//   comment  — view + post external-visibility comments
//   redline  — comment + propose tracked changes
//
// The visibility filter (internal comments hidden, etc.) is applied at the
// API layer whenever a request comes in with an external link token.
export const externalLinks = pgTable("external_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),
  // Random UUID v4 used as the unguessable share token.
  // Share URL format: /share/{token}
  // We use a UUID rather than a short code to make brute-force infeasible.
  token: uuid("token").notNull().unique().defaultRandom(),
  permission: text("permission").notNull().$type<LinkPermission>(),
  // Optional hard expiry. null = link is valid until manually revoked.
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdBy: text("created_by").notNull(),
  // Set when the link is explicitly revoked by an org member.
  // Revoked links return 403. We keep the row for audit purposes.
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  // Optional display name for this link — shown in the Share dialog so
  // org members can tell links apart (e.g. "Shared with Acme Corp").
  // null = no label set (link was created before this column was added).
  label: text("label"),
});
