import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull, sql } from "drizzle-orm";
import { CreateContractSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

// Next.js 15 passes route params as a Promise in async route handlers.
type Params = { params: Promise<{ orgId: string }> };

// GET /api/orgs/[orgId]/contracts
// Returns all non-deleted contracts for the org. Supports optional full-text search.
export async function GET(request: NextRequest, { params }: Params) {
  // Validate session — returns null instead of throwing so we can return a proper 401.
  const session = await requireSession().catch(() => null);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { orgId } = await params;

  // Authorization: verify the caller is actually a member of this org.
  // We check this on every request — never trust orgId from the URL alone,
  // because a logged-in user from org A could otherwise read org B's contracts.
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
        // Soft delete: only return rows where deletedAt is NULL.
        isNull(contracts.deletedAt),
        // Full-text search using Postgres's built-in tsvector.
        // plainto_tsquery() converts a plain string (e.g. "payment terms") into
        // a tsquery ("payment" & "terms") — no special syntax needed from the caller.
        // The @@ operator checks whether the document's search_vector matches the query.
        // search_vector is populated automatically by a Postgres trigger on insert/update.
        searchQuery
          ? sql`${contracts.searchVector} @@ plainto_tsquery('english', ${searchQuery})`
          : undefined
      )
    )
    .orderBy(contracts.updatedAt);

  return NextResponse.json({ contracts: rows });
}

// POST /api/orgs/[orgId]/contracts
// Creates a new contract in draft state.
export async function POST(request: NextRequest, { params }: Params) {
  const session = await requireSession().catch(() => null);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { orgId } = await params;

  // Same membership check as GET — must be an org member to create contracts.
  const membership = await db.query.member.findFirst({
    where: and(eq(member.organizationId, orgId), eq(member.userId, session.user.id)),
  });
  if (!membership) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  // safeParse validates the shape of the request body against the Zod schema.
  // Returns { success: true, data } or { success: false, error }.
  const parsed = CreateContractSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input", issues: parsed.error.issues }, { status: 400 });
  }

  // Child logger tags every log line from this operation with orgId + userId.
  // Makes it easy to filter logs in Axiom: `orgId: "abc" event: "contract.created"`
  const log = createChildLogger({ orgId, userId: session.user.id });

  // ── Title deduplication ─────────────────────────────────────────────────────
  // Default to "Untitled" when no title is provided (blank contract flow).
  // If the title already exists in this org, append (1), (2), etc.
  const baseTitle = parsed.data.title?.trim() || "Untitled";

  // Fetch all non-deleted contract titles for this org that start with baseTitle.
  // We do a prefix match so we can find "Acme Corp MSA", "Acme Corp MSA (1)", etc.
  const existingRows = await db
    .select({ title: contracts.title })
    .from(contracts)
    .where(
      and(
        eq(contracts.orgId, orgId),
        isNull(contracts.deletedAt),
        sql`${contracts.title} LIKE ${baseTitle + "%"}`
      )
    );

  const existingTitles = new Set(existingRows.map((r) => r.title));
  let finalTitle = baseTitle;
  if (existingTitles.has(baseTitle)) {
    let n = 1;
    while (existingTitles.has(`${baseTitle} (${n})`)) n++;
    finalTitle = `${baseTitle} (${n})`;
  }

  // `.returning()` tells Postgres to return the newly-inserted row.
  // We destructure the single-element array Drizzle returns.
  const [contract] = await db
    .insert(contracts)
    .values({
      orgId,
      title: finalTitle,
      contractType: parsed.data.contractType,
      createdBy: session.user.id,
    })
    .returning();

  log.info({ event: LOG_EVENTS.CONTRACT_CREATED, contractId: contract!.id });

  return NextResponse.json({ contract }, { status: 201 });
}
