/**
 * Dashboard — Server Component.
 *
 * Fetches contracts directly from the DB (avoids an HTTP round-trip).
 * AppHeader is passed the user's email and active org ID so it can render
 * the "New contract" dialog and user avatar without a separate fetch.
 *
 * Active org resolution:
 *   better-auth stores activeOrganizationId on the session row, not the user.
 *   Every fresh sign-in creates a new session with activeOrganizationId = null,
 *   even if the user already belongs to an org from a previous session.
 *   We auto-activate their first membership so returning users are never
 *   incorrectly bounced to onboarding.
 */
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member, session as sessionTable } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { ContractList } from "./_components/ContractList";
import { AppHeader } from "@/components/layout/AppHeader";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const auth = await requireSession().catch(() => null);
  if (!auth) redirect("/login");

  // ── Resolve active org ──────────────────────────────────────────────────────
  //
  // A fresh session always starts with activeOrganizationId = null.
  // If null, look up the user's first org membership and activate it so
  // returning users land on the dashboard — not the onboarding screen.

  let activeOrgId = auth.session.activeOrganizationId;

  if (!activeOrgId) {
    const firstMembership = await db.query.member.findFirst({
      where: eq(member.userId, auth.user.id),
    });

    if (!firstMembership) {
      // Genuinely new user with no org yet → onboarding.
      redirect("/onboarding");
    }

    // Persist the activated org on the session row so subsequent renders
    // can read it directly without repeating this lookup.
    await db
      .update(sessionTable)
      .set({ activeOrganizationId: firstMembership.organizationId })
      .where(eq(sessionTable.id, auth.session.id));

    activeOrgId = firstMembership.organizationId;
  }

  // ── Membership guard ────────────────────────────────────────────────────────
  //
  // Belt-and-suspenders: confirm the active org maps to a real membership.
  // Catches stale activeOrganizationId values if a user was removed from an org.

  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, activeOrgId),
      eq(member.userId, auth.user.id)
    ),
  });
  if (!membership) redirect("/onboarding");

  // ── Contracts query ─────────────────────────────────────────────────────────

  const contractRows = await db
    .select({
      id: contracts.id,
      title: contracts.title,
      contractType: contracts.contractType,
      status: contracts.status,
      updatedAt: contracts.updatedAt,
    })
    .from(contracts)
    .where(and(eq(contracts.orgId, activeOrgId), isNull(contracts.deletedAt)))
    .orderBy(contracts.updatedAt);

  return (
    <div className="min-h-screen bg-background">
      <AppHeader email={auth.user.email} orgId={activeOrgId} />

      <main className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="mb-6 text-2xl font-semibold tracking-tight">
          All contracts
        </h1>
        <ContractList contracts={contractRows} />
      </main>
    </div>
  );
}
