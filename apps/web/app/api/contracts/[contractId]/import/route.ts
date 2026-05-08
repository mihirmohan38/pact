/**
 * POST /api/contracts/[contractId]/import
 *
 * Accepts a .docx file upload (multipart/form-data, field name: "file") and
 * converts it to a Tiptap JSON document via DocxImporter.
 *
 * DocxImporter builds Tiptap JSON directly from OOXML (no intermediate HTML).
 * The JSON is returned to the client — the editor calls
 * `editor.commands.setContent(json)` to load it, and Hocuspocus persists
 * the resulting Yjs state automatically on the next sync.
 */
import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { db, comments, commentThreads, contracts, redlines, member, user } from "@pact/db";
import { eq } from "drizzle-orm";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";
import { DocxImporter } from "@/lib/docx-importer";
import { extractTextContent } from "@/lib/ai/hash";
import {
  detectPartiesFromPreamble,
  isGenericPartyName,
  extractQuickScanInput,
  fuzzyMatchOrgName,
  quickScanThrottle,
} from "@/lib/ai/party-detection";
import { runQuickScan } from "@/lib/ai/quick-scan";

type Params = { params: Promise<{ contractId: string }> };

const importer = new DocxImporter();

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Parse the multipart form and extract the file field.
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data" },
      { status: 400 }
    );
  }

  const file = formData.get("file");
  if (!file || !(file instanceof Blob)) {
    return NextResponse.json(
      { error: "Missing file field in form data" },
      { status: 400 }
    );
  }

  // Validate that the uploaded file is a .docx.
  // DocxImporter will also fail gracefully on non-.docx content, but we
  // surface a better error message by checking the MIME type first.
  const isDocx =
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    (file instanceof File && file.name.endsWith(".docx"));

  if (!isDocx) {
    return NextResponse.json(
      { error: "Only .docx files are supported" },
      { status: 422 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  let importResult: Awaited<ReturnType<DocxImporter["import"]>>;
  try {
    importResult = await importer.import(buffer);
  } catch (err) {
    console.error("[import] DocxImporter.import() failed:", err);
    return NextResponse.json(
      { error: "Failed to parse .docx file" },
      { status: 422 }
    );
  }

  const log = createChildLogger({
    orgId: context.contract.orgId,
    userId: context.session.user.id,
  });
  log.info({ event: LOG_EVENTS.CONTRACT_IMPORTED, contractId });

  // ── Insert imported comments into the database ────────────────────────
  if (importResult.comments.length > 0) {
    try {
      await db.transaction(async (tx) => {
        for (const imported of importResult.comments) {
          const [comment] = await tx
            .insert(comments)
            .values({
              contractId,
              anchorMarkId: imported.anchorMarkId,
              visibility: "internal",
              authorId: context.session.user.id, // imported comments are owned by the uploader
              authorDisplayName: imported.authorName,
              isImported: true,
              ...(imported.createdAt ? { createdAt: imported.createdAt } : {}),
            })
            .returning();

          await tx.insert(commentThreads).values({
            commentId: comment!.id,
            authorId: context.session.user.id,
            authorDisplayName: imported.authorName,
            body: imported.body,
            ...(imported.createdAt ? { createdAt: imported.createdAt } : {}),
          });
        }
      });
      log.info({
        event: LOG_EVENTS.COMMENT_CREATED,
        contractId,
        importedCount: importResult.comments.length,
      });
    } catch (err) {
      // Comment import failure is non-fatal — the document content still loads.
      log.error({ event: "comment.import_failed", contractId, err });
    }
  }

  // ── Insert imported redlines into the database ────────────────────────
  if (importResult.redlines.length > 0) {
    try {
      await db.transaction(async (tx) => {
        for (const imported of importResult.redlines) {
          await tx.insert(redlines).values({
            contractId,
            markId: imported.redlineId,
            changeType: imported.changeType,
            authorId: context.session.user.id,
            authorDisplayName: imported.authorName,
            party: "counterparty", // imported redlines are from the external document
            status: "pending",
            originalText: imported.changeType === "delete" ? imported.text : null,
            proposedText: imported.changeType === "insert" ? imported.text : "",
            ...(imported.createdAt ? { createdAt: imported.createdAt } : {}),
          });
        }
      });
      log.info({
        event: "redline.imported",
        contractId,
        importedCount: importResult.redlines.length,
      });
    } catch (err) {
      // Redline import failure is non-fatal — the document content still loads.
      log.error({ event: "redline.import_failed", contractId, err });
    }
  }

  // ── Party Detection (v2) ─────────────────────────────────────────────
  // Tier 1: Regex extraction from contract preamble (~0ms, synchronous).
  //   If regex finds the org name → silently set userPartyName +
  //   counterpartyName on the contract row. No user-facing prompt.
  // Tier 2: Haiku quick scan (~3-5s, fire-and-forget background).
  //   Returns proper party names, contract type, risk. Stored on the
  //   contract row. Editor shows confirmation dialog when results land.

  const plainText = extractTextContent(importResult.content);
  const orgName = context.contract.orgId
    ? (await db.query.organization.findFirst({
        where: (org, { eq }) => eq(org.id, context.contract.orgId),
        columns: { name: true },
      }))?.name ?? ""
    : "";

  // Tier 1: Regex party detection (instant, silent)
  const preambleText = plainText.slice(0, 1000);
  const detectedParties = detectPartiesFromPreamble(preambleText, orgName);

  const regexFoundRealNames =
    detectedParties !== null &&
    !isGenericPartyName(detectedParties.user) &&
    !isGenericPartyName(detectedParties.counterparty);

  // Silently set party names on the contract row if regex found real names
  if (regexFoundRealNames && detectedParties) {
    await db
      .update(contracts)
      .set({
        userPartyName: detectedParties.user,
        counterpartyName: detectedParties.counterparty,
      })
      .where(eq(contracts.id, contractId));
  }

  // Tier 2: Background quick scan (~3-5s via Haiku)
  // Always fires (unless rate-limited) — results land on contract row.
  // Uses next/server `after()` so Vercel keeps the function alive after
  // the response is sent. Without this, serverless functions terminate
  // on response and the quick scan never completes.
  const regexHint = regexFoundRealNames && detectedParties
    ? detectedParties.user
    : undefined;
  const shouldRunQuickScan = !quickScanThrottle.isExceeded(context.contract.orgId);

  if (shouldRunQuickScan) {
    after(async () => {
      try {
        await runQuickScanAndStore(contractId, plainText, orgName, regexHint, log);
      } catch (err) {
        console.error("[quick-scan] Background quick scan failed:", err);
        log.warn({ event: "quick_scan.failed", contractId, err: String(err) });
      }
    });
  }

  // ── Fetch org member names (for onboarding party classification) ────────
  const orgMemberNames: string[] = [];
  if (context.contract.orgId) {
    const members = await db
      .select({ name: user.name })
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(eq(member.organizationId, context.contract.orgId));
    for (const m of members) {
      if (m.name) orgMemberNames.push(m.name);
    }
  }

  // Build timestamped change data for the onboarding flow's round detection.
  // Includes both redlines and comments with their author + timestamp.
  const changes = [
    ...importResult.redlines.map((r) => ({
      authorName: r.authorName,
      createdAt: r.createdAt?.toISOString() ?? null,
      type: "redline" as const,
    })),
    ...importResult.comments.map((c) => ({
      authorName: c.authorName,
      createdAt: c.createdAt?.toISOString() ?? null,
      type: "comment" as const,
    })),
  ];

  return NextResponse.json({
    json: importResult.content,
    metadata: importResult.metadata,
    commentCount: importResult.comments.length,
    redlineCount: importResult.redlines.length,
    docDefaultFont: importResult.docDefaultFont,
    pageSetup: importResult.pageSetup,
    authors: importResult.authors,
    changes,
    orgMemberNames,
  });
}

// ─── Background Quick Scan ──────────────────────────────────────────────────

/**
 * Runs the Haiku quick scan in the background and stores results on the
 * contract row. Non-blocking — the import response has already been sent.
 *
 * The quick scan returns userPartyName/counterpartyName directly. If these
 * differ from what regex set, they overwrite — Haiku is more reliable.
 */
async function runQuickScanAndStore(
  contractId: string,
  plainText: string,
  orgName: string,
  regexHint: string | undefined,
  log: ReturnType<typeof createChildLogger>
) {
  const smartText = extractQuickScanInput(plainText);
  const quickScan = await runQuickScan(smartText, orgName, regexHint);

  // Store quick scan JSONB + update party names and contract type
  await db
    .update(contracts)
    .set({
      quickScan,
      contractType: quickScan.contractType,
      // Haiku-identified party names — overwrites regex if different
      ...(quickScan.userPartyName ? { userPartyName: quickScan.userPartyName } : {}),
      ...(quickScan.counterpartyName ? { counterpartyName: quickScan.counterpartyName } : {}),
    })
    .where(eq(contracts.id, contractId));

  log.info({
    event: "quick_scan.completed",
    contractId,
    contractType: quickScan.contractType,
    userPartyName: quickScan.userPartyName,
    counterpartyName: quickScan.counterpartyName,
    riskLevel: quickScan.overallRisk,
  });
}
