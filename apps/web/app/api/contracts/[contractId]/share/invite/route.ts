/**
 * POST /api/contracts/[contractId]/share/invite
 *
 * Invites one or more people to a contract. Creates contract_accesses rows,
 * generates invite_tokens, and sends invitation emails.
 *
 * Auth: Internal session only (org member). External users cannot invite others.
 *
 * Body: InviteSchema — array of { email, role, isExternal, expiresAt? }
 *
 * Edge cases handled:
 *   - Re-inviting an existing email: upsert role/expiry, invalidate old token,
 *     create new token, resend email.
 *   - External invitee with editor role: rejected with 400.
 *   - Org member invited as isExternal: allowed (sharer controls party assignment).
 *
 * BACKLOG (Phase 7): Replace void sendEmail() calls with pg-boss job dispatch.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractAccesses, inviteTokens, auditLogs, organization } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { InviteSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";
import { hasFeature } from "@/lib/feature-flags";
import { sendInvitationEmail } from "@/lib/email";

type Params = { params: Promise<{ contractId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Only internal org members can invite others.
  if (context.isExternal) {
    return NextResponse.json(
      { error: "External users cannot manage contract access" },
      { status: 403 }
    );
  }

  // Feature flag guard — sharing must be enabled for this org.
  const org = await db.query.organization.findFirst({
    where: eq(organization.id, context.contract.orgId),
  });
  if (!hasFeature(org?.features, "sharing")) {
    return NextResponse.json({ error: "Sharing is not enabled for this organisation" }, { status: 403 });
  }

  const body = await request.json();
  const parsed = InviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  const invited: Array<{ email: string; role: string; accessId: string }> = [];
  const emailFailures: string[] = [];

  for (const invitee of parsed.data.invitees) {
    // External users cannot have editor role.
    if (invitee.isExternal && invitee.role === "editor") {
      return NextResponse.json(
        {
          error: "external_editor_not_allowed",
          email: invitee.email,
          message: "External collaborators cannot have Editor access",
        },
        { status: 400 }
      );
    }

    // Upsert contract_accesses row. expiresAt is not set — access persists
    // until manually revoked (expiry UI removed from ShareDialog in Phase 5).
    const [accessRow] = await db
      .insert(contractAccesses)
      .values({
        contractId,
        email: invitee.email.toLowerCase(),
        role: invitee.role,
        isExternal: invitee.isExternal,
        grantedBy: context.session.user.id,
      })
      .onConflictDoUpdate({
        target: [contractAccesses.contractId, contractAccesses.email],
        set: {
          role: invitee.role,
          isExternal: invitee.isExternal,
          revokedAt: null, // re-activating a previously revoked invite
        },
      })
      .returning();

    if (!accessRow) continue;

    // Invalidate any existing unused tokens for this access row.
    await db
      .update(inviteTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(inviteTokens.accessId, accessRow.id),
          isNull(inviteTokens.usedAt)
        )
      );

    // Create a new invite token (expires 7 days from now).
    const tokenExpiresAt = new Date();
    tokenExpiresAt.setDate(tokenExpiresAt.getDate() + 7);

    const [tokenRow] = await db
      .insert(inviteTokens)
      .values({
        accessId: accessRow.id,
        expiresAt: tokenExpiresAt,
      })
      .returning();

    if (!tokenRow) continue;

    // Audit log (non-blocking — failure doesn't fail the request).
    try {
      await db.insert(auditLogs).values({
        orgId: context.contract.orgId,
        userId: context.session.user.id,
        action: LOG_EVENTS.SHARE_ACCESS_GRANTED,
        resourceType: "contract_access",
        resourceId: accessRow.id,
        metadata: {
          contractId,
          email: invitee.email,
          role: invitee.role,
          isExternal: invitee.isExternal,
        },
      });
    } catch {
      log.error({ event: "audit.write_failed", action: LOG_EVENTS.SHARE_ACCESS_GRANTED });
    }

    // Send invitation email.
    // BACKLOG (Phase 7): Replace with pg-boss job:
    //   boss.send('send-email', { template: 'share-invitation', ... })
    const sharerName = context.session.user.name || context.session.user.email || "Someone";
    const magicLinkUrl = `${process.env.NEXT_PUBLIC_AUTH_URL}/api/share/invite/${tokenRow.token}`;

    try {
      await sendInvitationEmail({
        to: invitee.email,
        sharerName: String(sharerName),
        contractTitle: context.contract.title,
        role: invitee.role,
        magicLink: magicLinkUrl,
      });
    } catch (err: unknown) {
      // Non-fatal — access row is created even if email fails. Frontend shows
      // a warning so the sharer knows to share the link manually.
      emailFailures.push(invitee.email);
      log.error({ event: "email.send_failed", template: "share-invitation", error: String(err) });
    }

    log.info({
      event: LOG_EVENTS.SHARE_ACCESS_GRANTED,
      accessId: accessRow.id,
      email: invitee.email,
      role: invitee.role,
    });

    invited.push({ email: invitee.email, role: invitee.role, accessId: accessRow.id });
  }

  return NextResponse.json({
    invited,
    ...(emailFailures.length > 0 ? { emailFailures } : {}),
  });
}
