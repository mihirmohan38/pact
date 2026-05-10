import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * founding_users — early-access signups from the landing-page CTA.
 *
 * The first MAX_FOUNDING_SPOTS entries get a free year + direct line to the
 * founder in exchange for 20 minutes of feedback. Once that quota is hit, the
 * landing form switches to waitlist mode (still posts here with source set
 * by the route layer; the route enforces the quota and returns full=true).
 *
 * Why a separate table from `waitlist`?
 *   - Different commitment level (these users get a paid year). We want clean
 *     cohort boundaries for follow-up emails, conversion analysis, and pricing.
 *   - We capture an extra `role` field (BD lead, founder, etc.) for persona
 *     research that the waitlist row doesn't have.
 *
 * Email is unique and stored lowercase (normalized by the route layer before
 * insert). On conflict the route returns alreadyRegistered=true so we don't
 * silently double-count a user who submits twice.
 */
export const foundingUsers = pgTable("founding_users", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  role: text("role"),
  source: text("source").notNull().default("landing"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .default(sql`now()`),
});
