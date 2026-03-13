/**
 * PATCH /api/contracts/[contractId]/ai/findings
 *
 * Update finding actions for a specific analysis row.
 * Called by the frontend when a user dismisses, applies, or accepts
 * risk on a finding — debounced to batch rapid clicks into a single request.
 *
 * Request body (v2 — composite keys + object values):
 *   {
 *     analysisId: string,
 *     actions: Record<string, { action: "dismissed" | "applied" | "accepted_risk"; note?: string }>
 *   }
 *
 * Security: validates that the analysisId belongs to the given contractId
 * before updating. Requires editor/owner role (viewers cannot modify).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveContractAccess } from "@/lib/contract-access";
import { updateFindingActions } from "@/lib/ai/cache";

type Params = { params: Promise<{ contractId: string }> };

const findingActionSchema = z.object({
  action: z.enum(["dismissed", "applied", "accepted_risk"]),
  note: z.string().optional(),
});

const patchSchema = z.object({
  analysisId: z.string().uuid(),
  actions: z.record(z.string(), findingActionSchema),
});

export async function PATCH(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  if (context.role === "viewer") {
    return NextResponse.json(
      { error: "Insufficient permissions" },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { analysisId, actions } = parsed.data;

  const updated = await updateFindingActions(analysisId, contractId, actions as Record<string, import("@/lib/ai/walkthrough").FindingAction>);
  if (!updated) {
    return NextResponse.json(
      { error: "Analysis not found for this contract" },
      { status: 404 },
    );
  }

  return NextResponse.json({ ok: true });
}
