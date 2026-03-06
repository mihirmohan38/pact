/**
 * invite_tokens — one-time magic links for first-access authentication.
 *
 * When a counterparty is invited via the Share dialog, they receive a
 * personalised email containing a magic link. This table stores those tokens.
 *
 * The magic link route (GET /api/share/invite/[token]):
 *   1. Validates the token (unused + not expired).
 *   2. If the user is already logged in: links contract_accesses.user_id
 *      and redirects to the contract.
 *   3. If not logged in: stores the token in a cookie and redirects to /login.
 *      After auth, the onboarding page resolves the invite via resolve-invite-token.ts.
 *
 * After first use, used_at is set. The token cannot be used again.
 * Subsequent access uses the canonical /contracts/[id] URL + normal auth.
 *
 * Security notes:
 *   - Token is UUID v4 — 122 bits of entropy, brute-force infeasible.
 *   - Expires 7 days after creation even if unused.
 *   - Route is rate-limited to 10 req/min per IP (see middleware.ts).
 *   - Token consumption is atomic: used_at is set in the same transaction
 *     as the user_id link to prevent race conditions.
 */
import { index, pgTable, timestamp, uuid } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { contractAccesses } from "./contract-accesses";

export const inviteTokens = pgTable(
  "invite_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Which contract_accesses row this token grants access to.
    accessId: uuid("access_id")
      .notNull()
      .references(() => contractAccesses.id, { onDelete: "cascade" }),
    // The unguessable token sent in the invitation email.
    token: uuid("token").notNull().unique().defaultRandom(),
    // Set when the token is consumed. Prevents reuse.
    usedAt: timestamp("used_at", { withTimezone: true }),
    // Hard expiry — 7 days after creation. Checked on every resolution attempt.
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Optimised for the magic link lookup: unused tokens by token UUID.
    index("invite_tokens_token_idx").on(table.token),
  ]
);

// ─── Relations ────────────────────────────────────────────────────────────────

export const inviteTokensRelations = relations(inviteTokens, ({ one }) => ({
  access: one(contractAccesses, {
    fields: [inviteTokens.accessId],
    references: [contractAccesses.id],
  }),
}));
