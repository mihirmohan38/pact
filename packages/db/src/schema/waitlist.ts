import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * waitlist — stores email addresses submitted on the public landing page.
 *
 * The `email` column has a unique constraint so duplicate submissions are
 * handled gracefully (we use ON CONFLICT DO NOTHING at the query level).
 */
export const waitlist = pgTable("waitlist", {
  id: uuid("id")
    .primaryKey()
    .default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .default(sql`now()`),
});
