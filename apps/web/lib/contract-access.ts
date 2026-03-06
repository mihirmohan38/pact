/**
 * resolveContractAccess — shared auth helper for all contract API routes.
 *
 * Resolves session + contract + access level in one place. Returns a rich
 * ContractAccessContext instead of the old { session, contract } tuple.
 *
 * Access resolution order:
 *   1. Require a valid session (401 if missing).
 *   2. Fetch the contract (404 if missing or soft-deleted).
 *   3. Check if caller is an org member → party = "internal".
 *   4. If not an org member, check contract_accesses for an active invite row:
 *      - First by userId (already linked via magic link).
 *      - If not found, fall back to email match (userId IS NULL) — handles
 *        the case where the invitee logged in directly without clicking the
 *        magic link. On email match, lazily links userId so future lookups
 *        are fast.
 *      - Active = not revoked + not expired
 *      - If found → party = "counterparty", isExternal = true, role from row.
 *      - If not found → 403.
 *
 * All API routes use { context } destructuring now:
 *   const result = await resolveContractAccess(contractId)
 *   if ("error" in result) return result.error
 *   const { context } = result
 *   // context.session, context.contract, context.isExternal, context.role, context.party
 */
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member, contractAccesses } from "@pact/db";
import { eq, and, isNull, or, gt } from "drizzle-orm";
import type { ContractAccessContext } from "@pact/types";

export async function resolveContractAccess(
  contractId: string
): Promise<{ context: ContractAccessContext } | { error: NextResponse }> {
  const session = await requireSession().catch(() => null);
  if (!session) {
    return {
      error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  // Fetch the contract — treat soft-deleted rows as missing.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return {
      error: NextResponse.json({ error: "Contract not found" }, { status: 404 }),
    };
  }

  // ── Check org membership (internal party) ──────────────────────────────────
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });

  if (membership) {
    return {
      context: {
        session,
        contract,
        isExternal: false,
        role: null,           // org members have full access, no role restriction
        party: "internal",
      },
    };
  }

  // ── Check contract_accesses (counterparty / external team member) ──────────
  //
  // Two-step lookup to handle both paths:
  //   1. userId match — fast path, used after magic link has been consumed.
  //   2. Email fallback — for invitees who log in directly without clicking
  //      the magic link. Matches on email where userId is still NULL, then
  //      lazily links their userId so subsequent lookups hit the fast path.
  const now = new Date();
  const activeConditions = and(
    eq(contractAccesses.contractId, contractId),
    isNull(contractAccesses.revokedAt),
    or(isNull(contractAccesses.expiresAt), gt(contractAccesses.expiresAt, now))
  );

  let access = await db.query.contractAccesses.findFirst({
    where: and(activeConditions, eq(contractAccesses.userId, session.user.id)),
  });

  if (!access) {
    // Email fallback: invitee logged in directly without consuming magic link.
    const unlinked = await db.query.contractAccesses.findFirst({
      where: and(
        activeConditions,
        eq(contractAccesses.email, session.user.email.toLowerCase()),
        isNull(contractAccesses.userId)
      ),
    });

    if (unlinked) {
      // Lazily link their userId so future requests use the fast path.
      await db
        .update(contractAccesses)
        .set({ userId: session.user.id })
        .where(eq(contractAccesses.id, unlinked.id));
      access = { ...unlinked, userId: session.user.id };
    }
  }

  if (!access) {
    return {
      error: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }

  return {
    context: {
      session,
      contract,
      isExternal: access.isExternal,
      role: access.role,
      party: access.isExternal ? "counterparty" : "internal",
    },
  };
}
