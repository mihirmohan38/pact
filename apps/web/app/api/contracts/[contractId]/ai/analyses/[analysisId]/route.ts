/**
 * GET /api/contracts/[contractId]/ai/analyses/[analysisId]
 *
 * Returns a specific historical analysis by ID. Response shape matches
 * the cached analysis response from GET /ai/cached, plus delta review
 * fields (analysisType, baselineDate, partyFilter, changeSummary).
 *
 * Used when a user clicks on a historical analysis in the delta review
 * timeline to load its full results.
 *
 * Authorization: any user with contract access can view (read-only).
 * Security: validates that the analysis belongs to the given contractId
 * to prevent cross-contract data leakage via guessed analysisIds.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractAiAnalyses } from "@pact/db";
import { eq, and } from "drizzle-orm";
import { resolveContractAccess } from "@/lib/contract-access";
import { migrateReviewResult } from "@/lib/ai/schemas";
import { normalizeFindingActions } from "@/lib/ai/walkthrough";

type Params = { params: Promise<{ contractId: string; analysisId: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId, analysisId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;

  const row = await db.query.contractAiAnalyses.findFirst({
    where: and(
      eq(contractAiAnalyses.id, analysisId),
      eq(contractAiAnalyses.contractId, contractId),
    ),
  });

  if (!row) {
    return NextResponse.json(
      { error: "Analysis not found" },
      { status: 404 },
    );
  }

  // v2 migration: strip preSigningAlerts from v1 cached review results.
  let analysisResult = row.result;
  if (row.feature === "review") {
    analysisResult = migrateReviewResult(analysisResult);
  }

  // Normalize finding actions from v1 to v2 format.
  const rawActions = row.findingActions as Record<string, unknown> | null;
  const findingActions =
    rawActions && Object.keys(rawActions).length > 0
      ? normalizeFindingActions(rawActions)
      : null;

  return NextResponse.json({
    feature: row.feature,
    analysisId: row.id,
    result: analysisResult,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    durationMs: row.durationMs,
    cached: true,
    stale: false,
    createdAt: row.createdAt?.toISOString() ?? null,
    findingActions,
    // Delta review fields
    analysisType: row.analysisType,
    baselineDate: row.baselineDate?.toISOString() ?? null,
    partyFilter: row.partyFilter ?? null,
    changeSummary: row.changeSummary ?? null,
  });
}
