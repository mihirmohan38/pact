/**
 * GET /api/share/invite/[token] — resolve a magic link invite token.
 *
 * Public route — no auth required to hit this endpoint. The token itself
 * is the credential for first access.
 *
 * Flow:
 *   1. Validate the token (unused + not expired).
 *   2. Check the linked contract_accesses row is not revoked.
 *   3. If user is already logged in: link user_id, mark token used, redirect to contract.
 *   4. If not logged in: store token in cookie, redirect to /login?redirect=/contracts/[id].
 *
 * Rate limited: 10 requests per minute per IP (see middleware.ts).
 *
 * Security:
 *   - Token is UUID v4 (122-bit entropy) — brute-force infeasible.
 *   - used_at check prevents reuse.
 *   - expires_at enforced on every request.
 *   - revoked_at enforced on every request.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, inviteTokens } from "@pact/db";
import { eq, and, isNull, gt } from "drizzle-orm";
import { requireSession } from "@/lib/auth-session";
import { resolveInviteToken } from "@/lib/resolve-invite-token";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

const log = createChildLogger({ route: "share.invite" });

type Params = { params: Promise<{ token: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const { token } = await params;
  const now = new Date();

  // Validate token: must be unused and not expired.
  const tokenRow = await db.query.inviteTokens.findFirst({
    where: and(
      eq(inviteTokens.token, token),
      isNull(inviteTokens.usedAt),
      gt(inviteTokens.expiresAt, now)
    ),
    with: { access: true },
  });

  if (!tokenRow) {
    // Token expired, already used, or doesn't exist.
    // Return a user-facing error page (410 Gone).
    return new NextResponse(
      `<!DOCTYPE html><html><head><title>Invite Link Expired</title></head><body>
        <h1>This invite link has expired or has already been used.</h1>
        <p>Ask the sender for a new invite link.</p>
      </body></html>`,
      {
        status: 410,
        headers: { "Content-Type": "text/html" },
      }
    );
  }

  // Check the linked access row is not revoked.
  if (tokenRow.access.revokedAt) {
    return new NextResponse(
      `<!DOCTYPE html><html><head><title>Access Removed</title></head><body>
        <h1>Your access to this contract has been removed.</h1>
        <p>Contact the contract owner if you believe this is an error.</p>
      </body></html>`,
      {
        status: 403,
        headers: { "Content-Type": "text/html" },
      }
    );
  }

  const contractId = tokenRow.access.contractId;
  const contractUrl = `/contracts/${contractId}`;

  log.info({ event: LOG_EVENTS.SHARE_LINK_OPENED, accessId: tokenRow.accessId });

  // Check if user is already authenticated.
  const session = await requireSession().catch(() => null);

  if (session) {
    // User is logged in — link their account and mark the token used.
    const resolved = await resolveInviteToken(
      session.user.id,
      session.user.email,
      token
    );

    if (resolved) {
      return NextResponse.redirect(new URL(contractUrl, request.url));
    }

    // Email mismatch or other validation issue — still redirect to the contract
    // page. The contract page will show a 403 if the access was not properly linked.
    return NextResponse.redirect(new URL(contractUrl, request.url));
  }

  // User is not logged in — store the token in a cookie and redirect to login.
  // The onboarding page reads this cookie after auth to complete the link.
  const loginUrl = new URL(`/login`, request.url);
  loginUrl.searchParams.set("redirect", contractUrl);

  const response = NextResponse.redirect(loginUrl);
  response.cookies.set("invite_pending_token", token, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 30, // 30 minutes
    path: "/",
  });

  return response;
}
