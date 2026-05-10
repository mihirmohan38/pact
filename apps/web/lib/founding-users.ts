/**
 * Founding-users helpers — env-driven quota + remaining-spots query.
 *
 * Used by:
 *   - POST /api/founding-users        (gates inserts past the quota)
 *   - GET  /api/founding-users/spots  (public count, cached for 60s)
 *
 * The quota lives in MAX_FOUNDING_SPOTS so it can be tuned without a deploy.
 * Default is 50 — keep this in sync with the landing-page copy if you change
 * the launch number.
 */

import { db, foundingUsers } from "@pact/db";
import { sql } from "drizzle-orm";

const DEFAULT_MAX_FOUNDING_SPOTS = 20;

/**
 * Soft-start offset: pretend N seats are already taken on day 1 so the
 * landing-page eyebrow reads "17 spots left" instead of "20 spots left",
 * which signals scarcity and matches the social proof of an active launch.
 *
 * The offset is honest: it counts against effective capacity. With MAX=20
 * and offset=3, the route's full-quota check fires after 17 real signups —
 * the eyebrow saying "0 left" means the form really is closed.
 *
 * Set to 0 once you have enough real signups that the phantom number
 * becomes silly (or a few days into the launch, whichever comes first).
 */
const LAUNCH_PHANTOM_OFFSET = 3;

/**
 * Resolve the founding-spot ceiling from env. Falls back to the default if
 * the env var is missing, non-numeric, or non-positive.
 */
export function getMaxFoundingSpots(): number {
  const raw = process.env.MAX_FOUNDING_SPOTS;
  if (!raw) return DEFAULT_MAX_FOUNDING_SPOTS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_MAX_FOUNDING_SPOTS;
  }
  return parsed;
}

/**
 * How many founding spots are still open?
 * Returns 0 (never negative) once the quota is met or exceeded.
 *
 * Includes LAUNCH_PHANTOM_OFFSET in the used count so the displayed number
 * starts a few seats below the cap on launch day.
 *
 * Note: there's a thin race window between count and insert in the POST
 * route. We accept that — for a 20-spot launch promo, 1-2 over-quota signups
 * is acceptable and simpler than a full transaction. See route.ts for the
 * insert-time logic.
 */
export async function getSpotsRemaining(): Promise<number> {
  const max = getMaxFoundingSpots();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(foundingUsers);
  const used = row?.count ?? 0;
  return Math.max(0, max - used - LAUNCH_PHANTOM_OFFSET);
}
