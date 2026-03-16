/**
 * GET /api/contracts/[contractId]/ai/active-job
 *
 * Returns the most recent pending/processing job for this contract + party,
 * or null if no active job exists.
 *
 * Used by the frontend on mount to resume polling if the user closed the tab
 * while analysis was in progress. Without this, the user would have to
 * manually re-trigger analysis even though the batch already completed.
 */

import { NextRequest, NextResponse } from "next/server";
import { db, aiJobs } from "@pact/db";
import { eq, and, inArray, desc } from "drizzle-orm";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ contractId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const { contractId } = await params;

  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const callerParty = context.party;

  // Find the most recent pending or processing job for this contract + party.
  const activeJob = await db.query.aiJobs.findFirst({
    where: and(
      eq(aiJobs.contractId, contractId),
      eq(aiJobs.party, callerParty),
      inArray(aiJobs.status, ["pending", "processing"]),
    ),
    orderBy: desc(aiJobs.createdAt),
    columns: {
      id: true,
      status: true,
      features: true,
      createdAt: true,
    },
  });

  if (!activeJob) {
    return NextResponse.json({ jobId: null });
  }

  return NextResponse.json({
    jobId: activeJob.id,
    status: activeJob.status,
    features: activeJob.features,
    createdAt: activeJob.createdAt.toISOString(),
  });
}
