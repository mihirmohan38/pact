import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { CreateContractSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

type Params = { params: Promise<{ orgId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const session = await requireSession().catch(() => null);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { orgId } = await params;

  // Verify membership
  const membership = await db.query.member.findFirst({
    where: and(eq(member.organizationId, orgId), eq(member.userId, session.user.id)),
  });
  if (!membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const searchQuery = request.nextUrl.searchParams.get("q");

  const rows = await db
    .select()
    .from(contracts)
    .where(
      and(
        eq(contracts.orgId, orgId),
        isNull(contracts.deletedAt),
        searchQuery
          ? sql`${contracts.searchVector} @@ plainto_tsquery('english', ${searchQuery})`
          : undefined
      )
    )
    .orderBy(contracts.updatedAt);

  return NextResponse.json({ contracts: rows });
}

export async function POST(request: NextRequest, { params }: Params) {
  const session = await requireSession().catch(() => null);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { orgId } = await params;

  const membership = await db.query.member.findFirst({
    where: and(eq(member.organizationId, orgId), eq(member.userId, session.user.id)),
  });
  if (!membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const parsed = CreateContractSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", issues: parsed.error.issues }, { status: 400 });
  }

  const log = createChildLogger({ orgId, userId: session.user.id });

  const [contract] = await db
    .insert(contracts)
    .values({
      orgId,
      title: parsed.data.title,
      contractType: parsed.data.contractType,
      createdBy: session.user.id,
    })
    .returning();

  log.info({ event: LOG_EVENTS.CONTRACT_CREATED, contractId: contract!.id });

  return NextResponse.json({ contract }, { status: 201 });
}
