/**
 * PATCH /api/contracts/[contractId]/ai/findings
 *
 * Update finding actions (dismissed/applied) for a specific analysis row.
 * Called by the frontend when a user dismisses or applies a finding —
 * debounced to batch rapid clicks into a single request.
 *
 * Request body:
 *   { analysisId: string, actions: Record<string, "dismissed" | "applied"> }
 *
 * Security: validates that the analysisId belongs to the given contractId
 * before updating. Requires editor/owner role (viewers cannot modify).
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveContractAccess } from "@/lib/contract-access";
import { updateFindingActions } from "@/lib/ai/cache";

type Params = { params: Promise<{ contractId: string }> };

const patchSchema = z.object({
  analysisId: z.string().uuid(),
  actions: z.record(z.string(), z.enum(["dismissed", "applied"])),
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

  const updated = await updateFindingActions(analysisId, contractId, actions);
  if (!updated) {
    return NextResponse.json(
      { error: "Analysis not found for this contract" },
      { status: 404 },
    );
  }

  return NextResponse.json({ ok: true });
}
