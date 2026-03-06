/**
 * resolveInviteToken — links an authenticated user to their pending contract invite.
 *
 * Called from two places:
 *   1. GET /api/share/invite/[token] — when the user is already logged in.
 *   2. apps/web/app/(auth)/onboarding/page.tsx — after a new user completes signup.
 *
 * The flow:
 *   1. Find the invite_token row (unused + not expired).
 *   2. Find the contract_accesses row linked to this token where email matches
 *      the authenticated user's email.
 *   3. Set contract_accesses.user_id = userId.
 *   4. Set invite_tokens.used_at = now().
 *   5. Log the magic link used event.
 *   6. Return the contractId so the caller can redirect.
 *
 * Returns null if the token is invalid, expired, used, or email doesn't match.
 * Callers should redirect to an error page or ignore gracefully if null.
 *
 * BACKLOG (Phase 7): This function could also enqueue a pg-boss job to notify
 * the contract owner that the counterparty has accessed the contract.
 */
import { db, inviteTokens, contractAccesses } from "@pact/db";
import { eq, and, isNull, gt } from "drizzle-orm";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

const log = createChildLogger({ module: "resolve-invite-token" });

export async function resolveInviteToken(
  userId: string,
  userEmail: string,
  token: string
): Promise<string | null> {
  const now = new Date();

  // Find the token (unused + not expired).
  const tokenRow = await db.query.inviteTokens.findFirst({
    where: and(
      eq(inviteTokens.token, token),
      isNull(inviteTokens.usedAt),
      gt(inviteTokens.expiresAt, now)
    ),
    with: { access: true },
  });

  if (!tokenRow) {
    log.warn({ event: "invite.token_not_found", token: token.slice(0, 8) });
    return null;
  }

  // Verify email matches the invite.
  if (tokenRow.access.email.toLowerCase() !== userEmail.toLowerCase()) {
    log.warn({
      event: "invite.email_mismatch",
      accessId: tokenRow.accessId,
    });
    return null;
  }

  // Check the access row is still active (not revoked).
  if (tokenRow.access.revokedAt) {
    log.warn({ event: "invite.access_revoked", accessId: tokenRow.accessId });
    return null;
  }

  // Atomically: link user_id + mark token used.
  await db.transaction(async (tx) => {
    await tx
      .update(contractAccesses)
      .set({ userId })
      .where(eq(contractAccesses.id, tokenRow.accessId));

    await tx
      .update(inviteTokens)
      .set({ usedAt: now })
      .where(eq(inviteTokens.id, tokenRow.id));
  });

  log.info({
    event: LOG_EVENTS.SHARE_MAGIC_LINK_USED,
    userId,
    accessId: tokenRow.accessId,
    contractId: tokenRow.access.contractId,
  });

  return tokenRow.access.contractId;
}
