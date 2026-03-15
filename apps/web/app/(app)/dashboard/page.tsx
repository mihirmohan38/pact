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
 *
 * Guest mode (Phase 5 — Controlled Sharing):
 *   A "guest" is a user who has been invited to one or more contracts via the
 *   Share dialog but has never created their own org. They have contract_accesses
 *   rows but no member rows.
 *
 *   Instead of redirecting guests to onboarding (which would confuse them), we
 *   render a simplified guest dashboard:
 *     - "Shared with you" list of contracts they can access.
 *     - A "Create organisation" CTA card for when they want to use Pact for their
 *       own contracts (routes to /onboarding as normal).
 *
 *   Security: the guest contracts query goes through contract_accesses WHERE
 *   user_id = auth.user.id — never through org-scoped queries. Revoked rows
 *   (revokedAt IS NOT NULL) are excluded so revoked guests can't see contracts.
 */
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member, session as sessionTable, contractAccesses } from "@pact/db";
import { eq, and, isNull, inArray, or } from "drizzle-orm";
import { ContractList } from "./_components/ContractList";
import { GlobalDropZone } from "./_components/GlobalDropZone";
import { AppHeader } from "@/components/layout/AppHeader";
import Link from "next/link";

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
      // ── Guest mode check ──────────────────────────────────────────────────
      //
      // No org membership found. Before bouncing to onboarding, check whether
      // this is a guest user who has been invited to contracts via the Share
      // dialog. Guests have contract_accesses rows but no member rows.
      //
      // We check for active (non-revoked) access rows only. Expired rows are
      // included here — the contract page itself enforces expiry on every
      // request via resolveContractAccess().
      //
      // Two-step lookup mirrors resolveContractAccess():
      //   1. userId match — fast path after magic link consumed.
      //   2. Email fallback — for invitees who logged in directly. Lazily
      //      links userId on any unlinked rows found by email so future
      //      visits use the fast path.

      const guestAccesses = await db
        .select({
          id: contractAccesses.id,
          contractId: contractAccesses.contractId,
          userId: contractAccesses.userId,
        })
        .from(contractAccesses)
        .where(
          and(
            or(
              eq(contractAccesses.userId, auth.user.id),
              and(
                eq(contractAccesses.email, auth.user.email.toLowerCase()),
                isNull(contractAccesses.userId)
              )
            ),
            isNull(contractAccesses.revokedAt)
          )
        );

      // Lazily link userId on any unlinked rows found via email fallback.
      const unlinkedIds = guestAccesses
        .filter((a) => a.userId === null)
        .map((a) => a.id);
      if (unlinkedIds.length > 0) {
        await db
          .update(contractAccesses)
          .set({ userId: auth.user.id })
          .where(inArray(contractAccesses.id, unlinkedIds));
      }

      if (guestAccesses.length > 0) {
        // Guest user — fetch their accessible contracts and show guest dashboard.
        const guestContractIds = guestAccesses.map((a) => a.contractId);

        const guestContracts = await db
          .select({
            id: contracts.id,
            title: contracts.title,
            contractType: contracts.contractType,
            status: contracts.status,
            updatedAt: contracts.updatedAt,
          })
          .from(contracts)
          .where(
            and(
              inArray(contracts.id, guestContractIds),
              isNull(contracts.deletedAt)
            )
          )
          .orderBy(contracts.updatedAt);

        return <GuestDashboard email={auth.user.email} contracts={guestContracts} />;
      }

      // Genuinely new user with no org and no invites → onboarding.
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

  // ── Shared contracts (from other orgs via contract_accesses) ──────────────
  //
  // Users who belong to an org may also have been invited to contracts from
  // other orgs (e.g. as counterparty). These don't appear in the org-scoped
  // query above. Fetch them via contract_accesses using the same two-step
  // lookup as the guest path (userId match + email fallback).

  const sharedAccesses = await db
    .select({
      id: contractAccesses.id,
      contractId: contractAccesses.contractId,
      userId: contractAccesses.userId,
    })
    .from(contractAccesses)
    .where(
      and(
        or(
          eq(contractAccesses.userId, auth.user.id),
          and(
            eq(contractAccesses.email, auth.user.email.toLowerCase()),
            isNull(contractAccesses.userId)
          )
        ),
        isNull(contractAccesses.revokedAt)
      )
    );

  // Lazily link userId on any unlinked rows found via email fallback.
  const sharedUnlinkedIds = sharedAccesses
    .filter((a) => a.userId === null)
    .map((a) => a.id);
  if (sharedUnlinkedIds.length > 0) {
    await db
      .update(contractAccesses)
      .set({ userId: auth.user.id })
      .where(inArray(contractAccesses.id, sharedUnlinkedIds));
  }

  // Exclude contracts that already appear in the org query (same org).
  const orgContractIds = new Set(contractRows.map((c) => c.id));
  const sharedContractIds = sharedAccesses
    .map((a) => a.contractId)
    .filter((id) => !orgContractIds.has(id));

  let sharedContracts: typeof contractRows = [];
  if (sharedContractIds.length > 0) {
    sharedContracts = await db
      .select({
        id: contracts.id,
        title: contracts.title,
        contractType: contracts.contractType,
        status: contracts.status,
        updatedAt: contracts.updatedAt,
      })
      .from(contracts)
      .where(
        and(
          inArray(contracts.id, sharedContractIds),
          isNull(contracts.deletedAt)
        )
      )
      .orderBy(contracts.updatedAt);
  }

  return (
    <GlobalDropZone orgId={activeOrgId}>
      <div className="min-h-screen bg-background">
        <AppHeader email={auth.user.email} orgId={activeOrgId} />

        <main className="mx-auto max-w-6xl px-6 py-12">
          <h1 className="mb-6 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-[var(--text-primary)]">
            All contracts
          </h1>
          <ContractList contracts={contractRows} />

          {sharedContracts.length > 0 && (
            <>
              <h2 className="mb-6 mt-10 font-serif text-[22px] font-semibold leading-[1.25] tracking-[-0.005em] text-[var(--text-primary)]">
                Shared with you
              </h2>
              <ContractList contracts={sharedContracts} />
            </>
          )}
        </main>
      </div>
    </GlobalDropZone>
  );
}

// ─── Guest Dashboard ──────────────────────────────────────────────────────────
//
// Shown to users who have been invited to contracts but have no org of their own.
//
// Design (per DESIGN.md):
//   - bg-background (warm paper) as the page background.
//   - Simple header without AppHeader (no org switcher, no "New contract" button).
//   - "Create organisation" CTA uses a white card (bg-white border border-border
//     shadow-sm rounded-xl) — appropriate here because the card genuinely needs
//     a visual boundary to separate it from the contract list below.
//   - "Create organisation" button uses primary (dark green) — it is a heavy CTA
//     that must dominate the section. Primary is allowed for exactly this use.
//   - ContractList is reused as-is; it renders the guest's contracts with the
//     same table UI as the org dashboard.

type GuestContractRow = {
  id: string;
  title: string;
  contractType: string | null;
  status: import("@pact/types").ContractStatus;
  updatedAt: Date;
};

async function GuestDashboard({
  email,
  contracts: guestContracts,
}: {
  email: string;
  contracts: GuestContractRow[];
}) {
  return (
    <div className="min-h-screen bg-background">
      {/* Simple header — no org switcher (guest has no org) */}
      <header className="border-b border-[var(--border-default)] bg-white px-6 py-4 shadow-[0_1px_3px_rgba(120,100,80,0.08)]">
        <div className="mx-auto flex max-w-6xl items-center justify-between">
          <span className="font-serif text-lg font-semibold text-primary">Pact</span>
          <span className="text-sm text-[var(--text-secondary)]">{email}</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-12">
        {/* "Create your organisation" CTA card.
         *  White card on warm-paper background — appropriate because it's a
         *  distinct call-to-action that needs to stand out from the contract list.
         *  Warm shadow + rounded-xl per DESIGN.md card rules.
         */}
        <div className="mb-8 rounded-xl border border-[var(--border-default)] bg-white p-6 shadow-[var(--shadow-warm-sm)]">
          <h2 className="mb-2 font-serif text-[22px] font-semibold leading-[1.25] tracking-[-0.005em] text-[var(--text-primary)]">
            Use Pact for your own contracts
          </h2>
          <p className="mb-5 text-sm leading-relaxed text-[var(--text-secondary)]">
            You&apos;re currently accessing contracts shared with you. Create your
            organisation to manage your own contracts, invite your team, and track
            negotiations.
          </p>
          <Link
            href="/onboarding"
            className="inline-flex items-center rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-[var(--shadow-warm-sm)] transition-all duration-150 hover:bg-[#15372a] hover:shadow-[var(--shadow-warm-md)] hover:scale-[1.01] active:scale-[0.98]"
          >
            Create organisation
          </Link>
        </div>

        {/* Shared contracts list */}
        <h1 className="mb-6 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-[var(--text-primary)]">
          Shared with you
        </h1>
        <ContractList contracts={guestContracts} />
      </main>
    </div>
  );
}
