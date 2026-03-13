/**
 * POST /api/contracts/[contractId]/quick-scan
 *
 * Standalone quick scan endpoint — for blank contracts (no upload) or
 * retry after a failed upload-time quick scan.
 *
 * Runs a Haiku quick scan on the contract's current content and stores
 * the result on the contracts table (quick_scan JSONB column).
 *
 * Auth: resolveContractAccess() — editors/owners only.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contracts } from "@pact/db";
import { eq } from "drizzle-orm";
import { resolveContractAccess } from "@/lib/contract-access";
import {
  extractQuickScanInput,
  quickScanThrottle,
} from "@/lib/ai/party-detection";
import { runQuickScan } from "@/lib/ai/quick-scan";

type Params = { params: Promise<{ contractId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Viewers cannot trigger quick scans
  if (context.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers cannot trigger AI analysis" },
      { status: 403 }
    );
  }

  // Rate limiting
  if (quickScanThrottle.isExceeded(context.contract.orgId)) {
    return NextResponse.json(
      { error: "Quick scan rate limit exceeded. Try again in a minute." },
      { status: 429 }
    );
  }

  // Get the text content from request body
  const body = await request.json();
  const text = body.text as string;
  if (!text || typeof text !== "string") {
    return NextResponse.json(
      { error: "Missing 'text' field" },
      { status: 400 }
    );
  }

  // Get org name for party matching
  const org = await db.query.organization.findFirst({
    where: (org, { eq }) => eq(org.id, context.contract.orgId),
    columns: { name: true },
  });
  const orgName = org?.name ?? "";

  try {
    const smartText = extractQuickScanInput(text);
    const quickScan = await runQuickScan(smartText, orgName);

    // Store on contract row — party names + contract type
    await db
      .update(contracts)
      .set({
        quickScan,
        contractType: quickScan.contractType,
        ...(quickScan.userPartyName ? { userPartyName: quickScan.userPartyName } : {}),
        ...(quickScan.counterpartyName ? { counterpartyName: quickScan.counterpartyName } : {}),
      })
      .where(eq(contracts.id, contractId));

    return NextResponse.json({ result: quickScan });
  } catch (err) {
    console.error("[quick-scan] Failed:", err);
    return NextResponse.json(
      { error: "Quick scan failed. Please try again." },
      { status: 500 }
    );
  }
}
