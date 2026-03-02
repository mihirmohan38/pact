/**
 * Dashboard — Server Component.
 *
 * Fetches contracts directly from the DB (avoids an HTTP round-trip).
 * The editor is available to all orgs — no feature flag gate.
 */
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { ContractList } from "./_components/ContractList";
import { NewContractDialog } from "./_components/NewContractDialog";
import { SignOutButton } from "./_components/sign-out-button";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const session = await requireSession().catch(() => null);
  if (!session) redirect("/login");

  // If the user has no active org, send them to onboarding.
  const activeOrgId = session.session.activeOrganizationId;
  if (!activeOrgId) redirect("/onboarding");

  // Belt-and-suspenders: confirm the session's org matches an actual membership.
  // Prevents a stale activeOrganizationId from leaking data across org switches.
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, activeOrgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) redirect("/onboarding");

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
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between">
        <span className="text-lg font-semibold text-gray-900">Pact</span>
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-500">{session.user.email}</span>
          <SignOutButton />
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-semibold text-gray-900">Contracts</h1>
          <NewContractDialog orgId={activeOrgId} />
        </div>

        <ContractList contracts={contractRows} />
      </main>
    </div>
  );
}
