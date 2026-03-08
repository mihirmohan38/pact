/**
 * GET /api/contracts/[contractId]/export
 *
 * Server-side .docx export endpoint.
 *
 * Pipeline:
 *   1. Auth via shared resolveContractAccess.
 *   2. Fetch the Yjs binary state from contractDocuments.
 *   3. Hydrate a Y.Doc from the binary state.
 *   4. Convert Y.Doc → ProseMirror JSON via yDocToProsemirrorJSON.
 *   5. Convert ProseMirror JSON → HTML via generateHTML.
 *   6. Strip page wrapper divs (the editor's pagination NodeViews).
 *   7. Convert clean HTML → .docx via html-docx-js-typescript.
 *   8. Return with Content-Disposition: attachment header.
 *
 * Edge case: contract with no contractDocuments row (never opened in
 * the editor) returns 404 "No document content".
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractDocuments } from "@pact/db";
import { eq } from "drizzle-orm";
import * as Y from "yjs";
import { yDocToProsemirrorJSON } from "@tiptap/y-tiptap";
import { generateHTML } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@/components/editor/extensions/TableCell";
import { TableHeader } from "@/components/editor/extensions/TableHeader";
import { asBlob } from "html-docx-js-typescript";
import { resolveContractAccess } from "@/lib/contract-access";
import { stripPageWrappers } from "@/lib/docx-utils";
import { Page } from "@/components/editor/extensions/Page";

type Params = { params: Promise<{ contractId: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Fetch the stored Yjs binary state.
  const docRow = await db.query.contractDocuments.findFirst({
    where: eq(contractDocuments.contractId, contractId),
  });
  if (!docRow) {
    return NextResponse.json(
      { error: "No document content" },
      { status: 404 }
    );
  }

  // Hydrate a Y.Doc from the stored binary state.
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, docRow.ydoc);

  // Convert Y.Doc → ProseMirror JSON.
  // The "default" fragment name matches what @tiptap/extension-collaboration uses.
  const pmJSON = yDocToProsemirrorJSON(ydoc, "default");
  ydoc.destroy();

  // Convert ProseMirror JSON → HTML using the same extensions as the editor.
  const rawHtml = generateHTML(pmJSON, [
    StarterKit, Table, TableRow, TableCell, TableHeader, Page,
  ]);
  const html = stripPageWrappers(rawHtml);

  // Convert HTML → .docx buffer.
  const blobOrBuffer = await asBlob(
    `<!DOCTYPE html><html><body>${html}</body></html>`,
    { orientation: "portrait" }
  );

  // In Node.js, asBlob returns a Buffer. Convert to Uint8Array for NextResponse
  // (Buffer is not assignable to BodyInit in all Node.js type definitions).
  const buf = Buffer.isBuffer(blobOrBuffer)
    ? blobOrBuffer
    : Buffer.from(await (blobOrBuffer as Blob).arrayBuffer());
  const body = new Uint8Array(buf);

  // Sanitize the title for the filename.
  const safeTitle = context.contract.title
    .replace(/[^a-zA-Z0-9_\- ]/g, "")
    .trim()
    .replace(/\s+/g, "_")
    || "contract";

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${safeTitle}.docx"`,
    },
  });
}
