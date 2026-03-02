import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";

type Params = { params: Promise<{ orgId: string }> };

// POST /api/orgs/[orgId]/invites
// Sends an organization membership invitation to an email address.
// The invitation email itself is handled by the sendInvitationEmail callback
// in lib/auth.ts (wired to apps/worker in Phase 5).
export async function POST(request: NextRequest, { params }: Params) {
  const session = await requireSession().catch(() => null);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { orgId } = await params;
  const body = await request.json();
  const { email, role = "member" } = body;

  if (!email || typeof email !== "string") {
    return NextResponse.json({ error: "email is required" }, { status: 400 });
  }

  // Delegate to better-auth's organizations plugin, which handles:
  //   1. Checking the caller has permission to invite (must be owner or admin).
  //   2. Creating the invitation row in the database.
  //   3. Calling sendInvitationEmail() from our auth config in lib/auth.ts.
  // We pass `headers` so better-auth can read the caller's session cookie.
  const result = await auth.api.createInvitation({
    headers: await headers(),
    body: { organizationId: orgId, email, role },
  });

  return NextResponse.json({ invitation: result }, { status: 201 });
}
