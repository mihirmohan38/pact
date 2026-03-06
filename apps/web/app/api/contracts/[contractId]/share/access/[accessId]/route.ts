/**
 * PATCH /api/contracts/[contractId]/share/access/[accessId] — update role or expiry
 * DELETE /api/contracts/[contractId]/share/access/[accessId] — revoke access
 *
 * Auth: Internal org member only. External users cannot manage access.
 *
 * PATCH body: UpdateAccessSchema — { role?, expiresAt? }
 *   - role: must still respect external/editor guard
 *   - expiresAt: null clears the expiry; omitted leaves it unchanged
 *
 * DELETE: soft-revoke (sets revoked_at = now()), sends access-revoked email.
 * The row is never hard-deleted — kept for audit trail.
 *
 * BACKLOG (Phase 7): Move email dispatch to pg-boss job.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractAccesses, auditLogs, organization } from "@pact/db";
import { eq, and } from "drizzle-orm";
import { UpdateAccessSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";
import { hasFeature } from "@/lib/feature-flags";
import { sendAccessRevokedEmail } from "@/lib/email";

type Params = { params: Promise<{ contractId: string; accessId: string }> };

/**
 * Fetch a contract_accesses row, scoped to the given contract to prevent
 * cross-contract access manipulation.
 */
async function resolveAccess(contractId: string, accessId: string) {
  return db.query.contractAccesses.findFirst({
    where: and(
      eq(contractAccesses.id, accessId),
      eq(contractAccesses.contractId, contractId)
    ),
  });
}

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: NextRequest, { params }: Params) {
  const { contractId, accessId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  if (context.isExternal) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, context.contract.orgId),
  });
  if (!hasFeature(org?.features, "sharing")) {
    return NextResponse.json({ error: "Sharing is not enabled for this organisation" }, { status: 403 });
  }

  const access = await resolveAccess(contractId, accessId);
  if (!access) {
    return NextResponse.json({ error: "Access record not found" }, { status: 404 });
  }

  const body = await request.json();
  const parsed = UpdateAccessSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Guard: external users cannot be given editor role.
  if (parsed.data.role === "editor" && access.isExternal) {
    return NextResponse.json(
      {
        error: "external_editor_not_allowed",
        message: "External collaborators cannot have Editor access",
      },
      { status: 400 }
    );
  }

  // Build the update set — only include fields that were explicitly provided.
  // exactOptionalPropertyTypes: true means we must not spread undefined values.
  const updates: Partial<typeof contractAccesses.$inferInsert> = {};
  if (parsed.data.role !== undefined) {
    updates.role = parsed.data.role;
  }
  if (parsed.data.expiresAt !== undefined) {
    // null clears the expiry; a string value sets it.
    updates.expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null;
  }

  const [updated] = await db
    .update(contractAccesses)
    .set(updates)
    .where(eq(contractAccesses.id, accessId))
    .returning();

  return NextResponse.json({ access: updated });
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { contractId, accessId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  if (context.isExternal) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const orgForDelete = await db.query.organization.findFirst({
    where: eq(organization.id, context.contract.orgId),
  });
  if (!hasFeature(orgForDelete?.features, "sharing")) {
    return NextResponse.json({ error: "Sharing is not enabled for this organisation" }, { status: 403 });
  }

  const access = await resolveAccess(contractId, accessId);
  if (!access) {
    return NextResponse.json({ error: "Access record not found" }, { status: 404 });
  }

  if (access.revokedAt) {
    return NextResponse.json({ error: "Access already revoked" }, { status: 409 });
  }

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  const [revoked] = await db
    .update(contractAccesses)
    .set({ revokedAt: new Date() })
    .where(eq(contractAccesses.id, accessId))
    .returning();

  // Audit log (non-blocking — failure doesn't fail the request).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
      action: LOG_EVENTS.SHARE_ACCESS_REVOKED,
      resourceType: "contract_access",
      resourceId: accessId,
      metadata: { contractId, email: access.email, revokedAt: new Date().toISOString() },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.SHARE_ACCESS_REVOKED });
  }

  // Send access-revoked email (fire-and-forget).
  // BACKLOG (Phase 7): Replace with pg-boss job dispatch.
  void sendAccessRevokedEmail({
    to: access.email,
    contractTitle: context.contract.title,
  }).catch((err: unknown) => {
    log.error({ event: "email.send_failed", template: "access-revoked", error: String(err) });
  });

  log.info({ event: LOG_EVENTS.SHARE_ACCESS_REVOKED, accessId, email: access.email });

  return NextResponse.json({ access: revoked });
}
