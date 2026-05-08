/**
 * GET   /api/contracts/[contractId]/party-map  — fetch current party map
 * PATCH /api/contracts/[contractId]/party-map  — update party classifications
 *
 * The party map is a Record<string, "internal" | "counterparty"> that maps
 * detected party names to their role in the contract. Used by delta review
 * to scope findings to a specific party's changes.
 *
 * PATCH also accepts optional `reviewIntent` ("full" | "delta") and
 * `initialBaselineDate` (ISO string) fields. These are set during the
 * post-upload onboarding flow when the user chooses their review mode.
 *
 * Auth:
 *   - GET:   any user with contract access
 *   - PATCH: owner or editor only (viewers and commenters cannot modify)
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, contracts } from "@pact/db";
import { eq } from "drizzle-orm";
import { resolveContractAccess } from "@/lib/contract-access";
import { partyMapSchema } from "@/lib/ai/schemas";

// Next.js 15: route params are a Promise in async route handlers.
type Params = { params: Promise<{ contractId: string }> };

// ─── Request body schema ──────────────────────────────────────────────────────
// All fields are optional — the caller can send any combination.

const patchBodySchema = z.object({
  partyMap: partyMapSchema.optional(),
  reviewIntent: z.enum(["full", "delta"]).optional(),
  initialBaselineDate: z.string().datetime().optional(),
});

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  return NextResponse.json({ partyMap: context.contract.partyMap ?? {} });
}

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Org members (role === null) have full access. External users need
  // editor role — viewers, commenters, and reviewers cannot modify.
  if (context.role !== null && context.role !== "editor") {
    return NextResponse.json(
      { error: "Insufficient permissions to update party map" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Build the update set — only include fields that were sent.
  const updateSet: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.partyMap !== undefined) {
    updateSet.partyMap = parsed.data.partyMap;
  }
  if (parsed.data.reviewIntent !== undefined) {
    updateSet.reviewIntent = parsed.data.reviewIntent;
  }
  if (parsed.data.initialBaselineDate !== undefined) {
    updateSet.initialBaselineDate = new Date(parsed.data.initialBaselineDate);
  }

  const [updated] = await db
    .update(contracts)
    .set(updateSet)
    .where(eq(contracts.id, contractId))
    .returning();

  if (!updated) {
    return NextResponse.json(
      { error: "Contract not found" },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    partyMap: updated.partyMap,
    reviewIntent: updated.reviewIntent,
    initialBaselineDate: updated.initialBaselineDate,
  });
}
