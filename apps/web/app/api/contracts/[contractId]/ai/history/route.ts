/**
 * GET /api/contracts/[contractId]/ai/history
 *
 * Returns all AI analyses for a contract, newest first. Used by the
 * delta review UI to display analysis history and let users compare
 * or revisit previous review runs.
 *
 * Response shape:
 *   {
 *     analyses: Array<{
 *       id: string;
 *       analysisType: 'full' | 'delta';
 *       baselineDate: string | null;
 *       partyFilter: 'counterparty' | 'internal' | null;
 *       createdAt: string;
 *       feature: string;
 *       findingCount: number;
 *       changeSummary: object | null;
 *       findingActions: object;
 *     }>
 *   }
 *
 * Authorization: any user with contract access can view history (read-only).
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractAiAnalyses } from "@pact/db";
import { eq, and, desc } from "drizzle-orm";
import { resolveContractAccess } from "@/lib/contract-access";
import { normalizeFindingActions } from "@/lib/ai/walkthrough";

type Params = { params: Promise<{ contractId: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;

  const rows = await db
    .select()
    .from(contractAiAnalyses)
    .where(
      and(
        eq(contractAiAnalyses.contractId, contractId),
        eq(contractAiAnalyses.feature, "review"),
      )
    )
    .orderBy(desc(contractAiAnalyses.createdAt));

  const analyses = rows.map((row) => {
    // Derive findingCount from the result JSONB — safer than SQL jsonb_array_length
    // because it handles missing/malformed data gracefully.
    let findingCount = 0;
    if (
      row.result &&
      typeof row.result === "object" &&
      "findings" in row.result &&
      Array.isArray((row.result as Record<string, unknown>).findings)
    ) {
      findingCount = ((row.result as Record<string, unknown>).findings as unknown[]).length;
    }

    // Normalize finding actions from v1 (string values, bare keys) to v2
    // (object values, composite keys). Defensive — handles unmigrated rows.
    const rawActions = row.findingActions as Record<string, unknown> | null;
    const findingActions =
      rawActions && Object.keys(rawActions).length > 0
        ? normalizeFindingActions(rawActions)
        : {};

    return {
      id: row.id,
      analysisType: row.analysisType,
      baselineDate: row.baselineDate?.toISOString() ?? null,
      partyFilter: row.partyFilter ?? null,
      createdAt: row.createdAt?.toISOString() ?? null,
      feature: row.feature,
      findingCount,
      changeSummary: row.changeSummary ?? null,
      findingActions,
    };
  });

  return NextResponse.json({ analyses });
}
