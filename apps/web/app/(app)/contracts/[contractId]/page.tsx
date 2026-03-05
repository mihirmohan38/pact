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
 */
import { redirect, notFound } from "next/navigation";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { createCollabToken } from "@/lib/collab-token";
import { ContractEditor } from "@/components/editor/ContractEditor";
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

  // 3. Verify the user is a member of the contract's org.
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-sm text-muted-foreground">
          You don&apos;t have access to this contract.
        </p>
      </div>
    );
  }

  // 4. Generate a short-lived HMAC collab token (server-only).
  const collabToken = createCollabToken({
    userId: session.user.id,
    orgId: contract.orgId,
    contractId: contract.id,
  });

  const collabUrl = process.env.NEXT_PUBLIC_COLLAB_URL ?? "ws://localhost:1234";

  // 5. Render the client editor with all data pre-loaded.
  return (
    <ContractEditor
      contractId={contract.id}
      collabToken={collabToken}
      collabUrl={collabUrl}
      initialTitle={contract.title}
      orgId={contract.orgId}
      userName={session.user.name || session.user.email || "Unknown"}
      userEmail={session.user.email}
    />
  );
}
