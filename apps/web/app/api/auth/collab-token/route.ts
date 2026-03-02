/**
 * GET /api/auth/collab-token?contractId=<uuid>
 *
 * Issues a short-lived HMAC-signed collab token for the authenticated user.
 *
 * Primary use: client-side reconnects after the 5-minute token TTL expires.
 * The initial token is generated in the server component (no HTTP round-trip),
 * but if the WebSocket disconnects and the token has expired, HocuspocusProvider
 * can call this route to get a fresh one.
 *
 * Why a separate route instead of always using server-component tokens?
 * - Server components run once at page load. If the connection drops after
 *   5 minutes, the embedded token is stale.
 * - This route lets the client silently refresh without a full page reload.
 */
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { createCollabToken } from "@/lib/collab-token";

export async function GET(request: NextRequest) {
  const session = await requireSession().catch(() => null);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const contractId = request.nextUrl.searchParams.get("contractId");
  if (!contractId) {
    return NextResponse.json(
      { error: "contractId query parameter is required" },
      { status: 400 }
    );
  }

  // Verify the contract exists and the caller is a member of its org.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return NextResponse.json({ error: "Contract not found" }, { status: 404 });
  }

  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const token = createCollabToken({
    userId: session.user.id,
    orgId: contract.orgId,
    contractId,
  });

  return NextResponse.json({ token });
}
