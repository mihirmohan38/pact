/**
 * GET    /api/contracts/[contractId]  — fetch contract metadata
 * PATCH  /api/contracts/[contractId]  — update title / contractType / status
 * DELETE /api/contracts/[contractId]  — soft-delete (set deletedAt)
 *
 * Auth pattern for all three handlers:
 *   1. Require a valid session.
 *   2. Fetch the contract (404 if missing or already deleted).
 *   3. Verify the caller is a member of the contract's org (403 if not).
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contracts } from "@pact/db";
import { eq } from "drizzle-orm";
import { UpdateContractSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

// Next.js 15: route params are a Promise in async route handlers.
type Params = { params: Promise<{ contractId: string }> };

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  return NextResponse.json({ contract: context.contract });
}

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const body = await request.json();
  const parsed = UpdateContractSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Only update fields that were explicitly provided.
  // updatedAt is refreshed on every write so the contract list sorts correctly.
  const updates: Partial<typeof contracts.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.data.title !== undefined) updates.title = parsed.data.title;
  if (parsed.data.contractType !== undefined) updates.contractType = parsed.data.contractType;
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.fontFamily !== undefined) updates.fontFamily = parsed.data.fontFamily;
  if (parsed.data.userPartyName !== undefined) updates.userPartyName = parsed.data.userPartyName;
  if (parsed.data.counterpartyName !== undefined) updates.counterpartyName = parsed.data.counterpartyName;
  if (parsed.data.partiesConfirmed !== undefined) updates.partiesConfirmed = parsed.data.partiesConfirmed;

  const [updated] = await db
    .update(contracts)
    .set(updates)
    .where(eq(contracts.id, contractId))
    .returning();

  return NextResponse.json({ contract: updated });
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const log = createChildLogger({
    orgId: context.contract.orgId,
    userId: context.session.user.id,
  });

  // Soft delete — sets deletedAt so the row is excluded from all queries.
  // The row (and its cascaded child rows) remain for audit/recovery purposes.
  await db
    .update(contracts)
    .set({ deletedAt: new Date() })
    .where(eq(contracts.id, contractId));

  log.info({ event: LOG_EVENTS.CONTRACT_DELETED, contractId });

  return new NextResponse(null, { status: 204 });
}
