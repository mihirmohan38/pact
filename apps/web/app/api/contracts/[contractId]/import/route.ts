/**
 * POST /api/contracts/[contractId]/import
 *
 * Accepts a .docx file upload (multipart/form-data, field name: "file"),
 * converts it to HTML via mammoth, then converts the HTML to a Tiptap JSON
 * document via @tiptap/html's generateJSON.
 *
 * The JSON is returned to the client — the editor calls
 * `editor.commands.setContent(json)` to load it, and Hocuspocus persists
 * the resulting Yjs state automatically on the next sync.
 *
 * mammoth is server-only (Node.js Buffer API). It is never imported in
 * client components. html-docx-js-typescript is client-only (export path).
 */
import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth-session";
import { db, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import mammoth from "mammoth";
import { generateJSON } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";
import { Page } from "@/components/editor/extensions/Page";

type Params = { params: Promise<{ contractId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const session = await requireSession().catch(() => null);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { contractId } = await params;

  // Verify the contract exists and the user is a member of its org.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return NextResponse.json({ error: "Contract not found" }, { status: 404 });
  }

  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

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
  // mammoth will also fail gracefully on non-.docx content, but we surface
  // a better error message by checking the MIME type first.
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

  // mammoth converts .docx → HTML, preserving headings, paragraphs, lists,
  // bold/italic, etc. Messages contains style warnings we surface as debug logs.
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer });
    html = result.value;
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to parse .docx file" },
      { status: 422 }
    );
  }

  // generateJSON converts the mammoth-produced HTML into a Tiptap/ProseMirror
  // JSON document. We pass the same extensions used in the editor so node
  // types match exactly.
  // The Page extension is included so the schema recognises the `page` node
  // type; we then wrap all content in a single page so the editor can
  // re-paginate it into multiple pages on first render.
  const raw = generateJSON(html, [StarterKit, Page]);

  // Wrap all top-level blocks in a single page node.
  // The client-side pagination plugin will split it across pages automatically.
  const json = {
    type: "doc",
    content: [{ type: "page", content: raw.content }],
  };

  const log = createChildLogger({
    orgId: contract.orgId,
    userId: session.user.id,
  });
  log.info({ event: LOG_EVENTS.CONTRACT_IMPORTED, contractId });

  return NextResponse.json({ json });
}
