import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { contracts } from "./contracts.js";
import type { LinkPermission } from "@pact/types";

export const externalLinks = pgTable("external_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),
  // UUID v4 token — used in the share URL, not guessable
  token: uuid("token").notNull().unique().defaultRandom(),
  permission: text("permission").notNull().$type<LinkPermission>(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdBy: text("created_by").notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
