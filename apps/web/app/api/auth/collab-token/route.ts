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
 * Uses resolveContractAccess() to support both org members and guests with
 * active contract_accesses rows. The token payload includes isExternal and
 * party so the collab server can enforce the write guard.
 */
import { NextRequest, NextResponse } from "next/server";
import { resolveContractAccess } from "@/lib/contract-access";
import { createCollabToken } from "@/lib/collab-token";

export async function GET(request: NextRequest) {
  if (!process.env.COLLAB_AUTH_SECRET) {
    return NextResponse.json(
      { error: "Collaboration server is not configured" },
      { status: 503 },
    );
  }

  const contractId = request.nextUrl.searchParams.get("contractId");
  if (!contractId) {
    return NextResponse.json(
      { error: "contractId query parameter is required" },
      { status: 400 },
    );
  }

  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const token = createCollabToken({
    userId: context.session.user.id,
    orgId: context.contract.orgId,
    contractId,
    isExternal: context.isExternal,
    party: context.party,
    role: context.role,
    displayName: context.session.user.name || context.session.user.email || "Unknown",
  });

  return NextResponse.json({ token });
}
