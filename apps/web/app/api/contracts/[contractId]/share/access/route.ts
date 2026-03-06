/**
 * GET /api/contracts/[contractId]/share/access
 *
 * Returns the full access list for a contract — all contract_accesses rows
 * (including revoked, for audit display). Internal org members only.
 *
 * External users are never allowed to see who else has access.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractAccesses, organization } from "@pact/db";
import { eq, desc } from "drizzle-orm";
import { resolveContractAccess } from "@/lib/contract-access";
import { hasFeature } from "@/lib/feature-flags";

type Params = { params: Promise<{ contractId: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  if (context.isExternal) {
    return NextResponse.json(
      { error: "External users cannot view the access list" },
      { status: 403 }
    );
  }

  const org = await db.query.organization.findFirst({
    where: eq(organization.id, context.contract.orgId),
  });
  if (!hasFeature(org?.features, "sharing")) {
    return NextResponse.json({ error: "Sharing is not enabled for this organisation" }, { status: 403 });
  }

  const accesses = await db.query.contractAccesses.findMany({
    where: eq(contractAccesses.contractId, contractId),
    orderBy: [desc(contractAccesses.createdAt)],
  });

  return NextResponse.json({ accesses });
}
