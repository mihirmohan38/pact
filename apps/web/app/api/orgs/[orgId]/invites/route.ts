import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";

type Params = { params: Promise<{ orgId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const session = await requireSession().catch(() => null);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { orgId } = await params;
  const body = await request.json();
  const { email, role = "member" } = body;

  if (!email || typeof email !== "string") {
    return NextResponse.json({ error: "email is required" }, { status: 400 });
  }

  // Delegate to better-auth organizations plugin
  const result = await auth.api.createInvitation({
    headers: await headers(),
    body: { organizationId: orgId, email, role },
  });

  return NextResponse.json({ invitation: result }, { status: 201 });
}
