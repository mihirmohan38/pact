/**
 * Contract editor page — Server Component.
 *
 * Runs entirely on the server:
 *   1. Requires a valid session (redirects to /login if not).
 *   2. Fetches the contract from the DB (404 if missing or soft-deleted).
 *   3. Verifies the user is a member of the contract's org (403 if not).
 *   4. Generates a short-lived HMAC collab token (no HTTP round-trip).
 *   5. Renders the client-side ContractEditor with all props baked in.
 *
 * The editor is available to all orgs — no feature flag gate.
 * The collab token is created server-side so COLLAB_AUTH_SECRET never
 * reaches the browser. The client refreshes it via GET /api/auth/collab-token
 * when it expires (5-minute TTL).
 *
 * Mobile read-only view:
 *   On viewports narrower than 768px, ContractReadOnly is shown instead of
 *   the full editor. This uses a CSS-only approach (Tailwind md: breakpoint)
 *   since this is a Server Component and cannot use useMediaQuery hooks.
 *   Both components are rendered in the DOM simultaneously; Tailwind's
 *   responsive utilities control visibility via CSS.
 *
 *   ContractReadOnly renders ProseMirror JSON as static HTML using
 *   @tiptap/html's generateHTML — no WebSocket, no Hocuspocus on mobile.
 */
import { redirect, notFound } from "next/navigation";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member, contractAccesses, organization } from "@pact/db";
import { eq, and, isNull, or, gt } from "drizzle-orm";
import { createCollabToken } from "@/lib/collab-token";
import { ContractEditor } from "@/components/editor/ContractEditor";
import { ContractReadOnly } from "@/components/editor/ContractReadOnly";
import type { Metadata } from "next";

type PageProps = {
  params: Promise<{ contractId: string }>;
};

// ─── Metadata ─────────────────────────────────────────────────────────────────

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { contractId } = await params;
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, contractId), isNull(contracts.deletedAt)),
  });
  return { title: contract?.title ?? "Contract" };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function ContractPage({ params }: PageProps) {
  const { contractId } = await params;

  // 1. Require session — redirect to /login if unauthenticated.
  const session = await requireSession().catch(() => null);
  if (!session) redirect("/login");

  // Note: we intentionally do NOT check activeOrganizationId here.
  // That field is null on every fresh sign-in (it's session-scoped, not
  // user-scoped). The membership check below is the authoritative access
  // control — if the user belongs to this contract's org, they can open it
  // regardless of which org happens to be "active" in their session.

  // 2. Fetch the contract. Treat soft-deleted rows as not found.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) notFound();

  // 3. Verify access — org member (internal) or contract_accesses row (guest).
  //
  // Two-step guest lookup mirrors resolveContractAccess():
  //   Step A: userId match  — fast path after magic link consumed.
  //   Step B: Email fallback — handles guests who log in directly without
  //           clicking the magic link. Lazily links userId so future requests
  //           use the fast path.
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });

  let isExternal = false;
  let guestRole: string | null = null;
  let orgName = "";

  if (!membership) {
    const now = new Date();
    const activeConditions = and(
      eq(contractAccesses.contractId, contractId),
      isNull(contractAccesses.revokedAt),
      or(isNull(contractAccesses.expiresAt), gt(contractAccesses.expiresAt, now))
    );

    let guestAccess = await db.query.contractAccesses.findFirst({
      where: and(activeConditions, eq(contractAccesses.userId, session.user.id)),
    });

    if (!guestAccess) {
      const unlinked = await db.query.contractAccesses.findFirst({
        where: and(
          activeConditions,
          eq(contractAccesses.email, session.user.email.toLowerCase()),
          isNull(contractAccesses.userId)
        ),
      });
      if (unlinked) {
        await db
          .update(contractAccesses)
          .set({ userId: session.user.id })
          .where(eq(contractAccesses.id, unlinked.id));
        guestAccess = { ...unlinked, userId: session.user.id };
      }
    }

    if (!guestAccess) {
      return (
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-sm text-muted-foreground">
            You don&apos;t have access to this contract.
          </p>
        </div>
      );
    }

    isExternal = guestAccess.isExternal;
    guestRole = guestAccess.role;

    // Fetch org name for the ExternalNoticeBanner shown to counterparty users.
    const org = await db.query.organization.findFirst({
      where: eq(organization.id, contract.orgId),
    });
    orgName = org?.name ?? "";
  }

  // 4. Generate a short-lived HMAC collab token (server-only).
  //    If COLLAB_AUTH_SECRET is not set, skip collab entirely — the editor
  //    will run in local-only mode with no real-time sync.
  const collabConfigured =
    !!process.env.COLLAB_AUTH_SECRET && !!process.env.NEXT_PUBLIC_COLLAB_URL;

  let collabToken = "";
  let collabUrl = "";

  const displayName = session.user.name || session.user.email || "Unknown";

  if (collabConfigured) {
    const party = isExternal ? "counterparty" : "internal";
    collabToken = createCollabToken({
      userId: session.user.id,
      orgId: contract.orgId,
      contractId: contract.id,
      isExternal,
      party,
      role: guestRole,
      displayName,
    });
    collabUrl = process.env.NEXT_PUBLIC_COLLAB_URL!;
  }

  // 5. Render the client editor with all data pre-loaded.
  //
  // Mobile/desktop split — CSS-only approach:
  //   - Below md (< 768px): ContractReadOnly (static prompt to open on desktop)
  //   - At md and above:    ContractEditor   (full Tiptap + Hocuspocus)
  //
  // Both components are in the DOM; Tailwind responsive utilities control
  // visibility. This avoids any client-side JS for the breakpoint check,
  // keeping this component as a pure Server Component.
  //
  // Note on contract content: the document is stored as Yjs binary (bytea)
  // and served via the Hocuspocus WebSocket. There is no pre-baked ProseMirror
  // JSON in the contracts table. ContractReadOnly therefore renders a
  // mobile-appropriate notice rather than the full document content.
  // Full document rendering on mobile (via Hocuspocus connect + generateHTML)
  // is tracked as a future improvement.

  return (
    <>
      {/* Mobile: read-only notice directing users to a larger screen.
       *  The full Hocuspocus-backed editor cannot be used on mobile.
       */}
      <div className="block md:hidden">
        <ContractReadOnly contractTitle={contract.title} />
      </div>

      {/* Desktop: full collaborative editor */}
      <div className="hidden md:block">
        <ContractEditor
          contractId={contract.id}
          collabToken={collabToken}
          collabUrl={collabUrl}
          initialTitle={contract.title}
          orgId={contract.orgId}
          fontFamily={contract.fontFamily}
          userId={session.user.id}
          userName={displayName}
          userEmail={session.user.email}
          isExternal={isExternal}
          orgName={orgName}
        />
      </div>
    </>
  );
}
