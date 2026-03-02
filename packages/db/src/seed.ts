/**
 * Seed script: create default orgs for users who have none.
 *
 * Run with:
 *   pnpm --filter @pact/db seed
 *
 * What it does:
 *   1. Finds every user with no org membership.
 *   2. Creates an org named "<user's name>'s org" (or "<email>'s org" if the
 *      user's name field is empty).
 *   3. Adds the user as org owner.
 *   4. Updates all of the user's existing sessions to set activeOrganizationId
 *      so they land on the dashboard instead of onboarding on next page load.
 *
 * Safe to re-run: it skips users who already have at least one membership.
 */
import { generateId } from "better-auth";
import { db, user, member, organization, session } from "./index";
import { eq, isNull } from "drizzle-orm";

async function seed() {
  // Find users who have no entry in the member table.
  // LEFT JOIN member ON member.user_id = user.id WHERE member.id IS NULL
  // is the standard SQL "anti-join" pattern — equivalent to NOT EXISTS but
  // works correctly with Drizzle's query builder (no correlated-subquery issues).
  const usersWithoutOrg = await db
    .select({ id: user.id, name: user.name, email: user.email })
    .from(user)
    .leftJoin(member, eq(member.userId, user.id))
    .where(isNull(member.id));

  if (usersWithoutOrg.length === 0) {
    console.log("All users already have an organization. Nothing to do.");
    return;
  }

  console.log(`Creating orgs for ${usersWithoutOrg.length} user(s)…`);

  for (const u of usersWithoutOrg) {
    // Derive a human-readable org name. Fall back to email prefix if name is blank.
    const displayName = u.name?.trim() || (u.email.split("@")[0] ?? "User");
    const orgName = `${displayName}'s org`;

    const orgId = generateId();
    const memberId = generateId();
    const now = new Date();

    // Create the org row. Slug is left null — unique constraint allows multiple nulls.
    await db.insert(organization).values({
      id: orgId,
      name: orgName,
      createdAt: now,
    });

    // Add the user as owner of their new org.
    await db.insert(member).values({
      id: memberId,
      organizationId: orgId,
      userId: u.id,
      role: "owner",
      createdAt: now,
    });

    // Update all existing sessions for this user so activeOrganizationId is set.
    // Without this, the user would hit the onboarding page on their next visit
    // even though they now have an org — until their session is refreshed.
    await db
      .update(session)
      .set({ activeOrganizationId: orgId })
      .where(eq(session.userId, u.id));

    console.log(`  ✓ Created "${orgName}" for ${u.email}`);
  }

  console.log("Done.");
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
