/**
 * Shared auth helper for contract API routes.
 *
 * Resolves session + contract + membership in one place:
 *   1. Require a valid session.
 *   2. Fetch the contract (404 if missing or already deleted).
 *   3. Verify the caller is a member of the contract's org (403 if not).
 *
 * Returns { session, contract } on success, or a NextResponse error to return.
 */
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";

export async function resolveContractAccess(contractId: string) {
  const session = await requireSession().catch(() => null);
  if (!session) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  // Fetch the contract — treat soft-deleted rows as missing.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return { error: NextResponse.json({ error: "Contract not found" }, { status: 404 }) };
  }

  // Verify caller is a member of the contract's org.
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { session, contract };
}
