/**
 * POST /api/contracts/[contractId]/import
 *
 * Accepts a .docx file upload (multipart/form-data, field name: "file") and
 * converts it to a Tiptap JSON document via DocxImporter.
 *
 * DocxImporter runs a two-pass conversion:
 *   Pass 1 — OOXML extraction: reads docProps/core.xml (metadata) and
 *             word/document.xml (per-paragraph formatting) directly from the
 *             .docx ZIP archive.
 *   Pass 2 — mammoth: converts the document body to semantic HTML, then
 *             generateJSON converts that to Tiptap JSON.
 *   Post    — formatting attrs (textAlign, lineHeight, spacingBefore,
 *             spacingAfter, fontSize) are injected into the JSON by paragraph
 *             index, matching OOXML paragraphs to Tiptap nodes.
 *
 * The JSON is returned to the client — the editor calls
 * `editor.commands.setContent(json)` to load it, and Hocuspocus persists
 * the resulting Yjs state automatically on the next sync.
 *
 * mammoth is server-only (Node.js Buffer API). It is never imported in
 * client components. html-docx-js-typescript is client-only (export path).
 *
 * Future phases: this route will be extended to return comments[] and
 * trackChanges[] from DocxImporter once Phase 2 ingestion is built.
 * See tdd.md § Docx Ingestion for the full roadmap.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, commentThreads, redlines } from "@pact/db";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";
import { DocxImporter } from "@/lib/docx-importer";

type Params = { params: Promise<{ contractId: string }> };

const importer = new DocxImporter();

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { session, contract } = result;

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
  } catch {
    return NextResponse.json(
      { error: "Failed to parse .docx file" },
      { status: 422 }
    );
  }

  const log = createChildLogger({
    orgId: contract.orgId,
    userId: session.user.id,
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
              authorId: session.user.id, // imported comments are owned by the uploader
              authorDisplayName: imported.authorName,
              isImported: true,
              ...(imported.createdAt ? { createdAt: imported.createdAt } : {}),
            })
            .returning();

          await tx.insert(commentThreads).values({
            commentId: comment!.id,
            authorId: session.user.id,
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
            authorId: session.user.id,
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

  // Return both the Tiptap JSON (used by the editor immediately) and the
  // metadata (stored by the client / surfaced in contract details — Phase 2).
  return NextResponse.json({
    json: importResult.content,
    metadata: importResult.metadata,
    commentCount: importResult.comments.length,
    redlineCount: importResult.redlines.length,
    docDefaultFont: importResult.docDefaultFont,
    pageSetup: importResult.pageSetup,
  });
}
