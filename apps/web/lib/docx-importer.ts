/**
 * DocxImporter — server-only utility for importing .docx files into Pact.
 *
 * ── Architecture: direct OOXML → Tiptap JSON conversion ─────────────────────
 *
 * Single-pass: OOXML extraction and content building (via JSZip + regex parsing)
 *   - docProps/core.xml            → DocxMetadata (author, dates)
 *   - word/styles.xml              → DocDefaults (font size, line height, alignment)
 *   - word/numbering.xml           → list definitions (abstractNums, numIdMap)
 *   - word/_rels/document.xml.rels → hyperlink target URLs
 *   - word/document.xml            → Tiptap JSON built directly from OOXML elements
 *
 * The conversion walks the document body, handling top-level paragraphs and
 * tables. For each <w:p>, it extracts paragraph properties (alignment, spacing,
 * font, indentation, numbering) and inline run properties (bold, italic,
 * underline, strike, font family/size, hyperlinks). These are assembled directly
 * into Tiptap JSONContent nodes — no intermediate HTML step.
 *
 * Post-process: comment marks and tracked changes (redlines) are injected into
 * the Tiptap JSON using character-offset-based splitting for precise anchoring.
 *
 * ── Return type ──────────────────────────────────────────────────────────────
 *
 *   ImportResult {
 *     content       : JSONContent       — Tiptap JSON, ready for setContent()
 *     metadata      : DocxMetadata      — author, dates from docProps/core.xml
 *     comments      : ImportedComment[] — comments from word/comments.xml
 *     redlines      : ImportedRedline[] — tracked changes from w:ins/w:del
 *     pageSetup     : PageSetup | null  — page dimensions from sectPr
 *     docDefaultFont: string | null     — dominant font family
 *   }
 *
 * ── Paragraph index alignment ────────────────────────────────────────────────
 * Since we build Tiptap JSON directly from OOXML (no intermediary library),
 * paragraph indices are perfectly aligned between the document XML and the
 * Tiptap output. Each <w:p> produces exactly one Tiptap paragraph node.
 * Comment ranges and tracked changes reference paragraphs by the same index.
 */

import { randomUUID } from "crypto";
import type { JSONContent } from "@tiptap/react";
import JSZip from "jszip";

// ─── Public types ─────────────────────────────────────────────────────────────

/**
 * Metadata extracted from docProps/core.xml inside the .docx archive.
 * All fields are nullable — they are absent in documents created without
 * the metadata being set (common with older Word versions or CLI tools).
 */
export interface DocxMetadata {
  /** Original author (dc:creator in core.xml). */
  author: string | null;
  /** Last person to save the document (cp:lastModifiedBy). */
  lastModifiedBy: string | null;
  /** Document creation timestamp (dcterms:created). */
  createdAt: Date | null;
  /** Document last-modified timestamp (dcterms:modified). */
  modifiedAt: Date | null;
}

/**
 * A comment extracted from word/comments.xml with its anchor position.
 * Used by the import API route to insert comment rows into the database.
 */
export interface ImportedComment {
  /** UUID generated during import — used as the anchor mark ID in the Tiptap doc. */
  anchorMarkId: string;
  /** Author name from the Word comment (w:author attribute). */
  authorName: string;
  /** Author initials from Word (w:initials attribute), if present. */
  authorInitials: string | null;
  /** Comment creation date from Word (w:date attribute). */
  createdAt: Date | null;
  /** Comment body text (plain text, not rich text). */
  body: string;
  /** The Word comment ID — used to link replies to parent comments. */
  wordCommentId: string;
  /** If this comment is a reply, the Word comment ID of the parent. */
  parentWordCommentId: string | null;
}

/**
 * A tracked change (insertion or deletion) extracted from w:ins/w:del elements.
 * Used by the import API route to create rows in the `redlines` table.
 */
export interface ImportedRedline {
  /** UUID generated during import — used as the redlineId in the Tiptap mark. */
  redlineId: string;
  /** "insert" or "delete" — maps to change_type in the redlines table. */
  changeType: "insert" | "delete";
  /** Author name from w:author attribute. */
  authorName: string;
  /** Change date from w:date attribute. */
  createdAt: Date | null;
  /** The text content of the tracked change. */
  text: string;
  /** 0-based paragraph index containing this change. */
  paraIdx: number;
}

/**
 * Page setup extracted from word/document.xml sectPr.
 * Used by the editor to size pages correctly for the source document.
 * All values are in CSS pixels at 96 dpi.
 *
 * These values are informational — the editor does not yet use them to
 * resize pages (Phase 3). They are stored here for future use and debugging.
 */
export interface PageSetup {
  /** Page width in px (e.g. 816 for US Letter, 794 for A4). */
  widthPx: number;
  /** Page height in px (e.g. 1056 for US Letter, 1123 for A4). */
  heightPx: number;
  /** Left margin in px. */
  marginLeftPx: number;
  /** Right margin in px. */
  marginRightPx: number;
  /** Top margin in px. */
  marginTopPx: number;
  /** Bottom margin in px. */
  marginBottomPx: number;
}

/**
 * The full result of a .docx import. `content` is ready to pass to
 * `editor.commands.setContent(result.content)`.
 */
export interface ImportResult {
  content: JSONContent;
  metadata: DocxMetadata;
  /** Comments extracted from word/comments.xml (empty if no comments). */
  comments: ImportedComment[];
  /** Tracked changes extracted from w:ins/w:del elements (empty if no tracked changes). */
  redlines: ImportedRedline[];
  /**
   * Page dimensions and margins from the document's sectPr element.
   * Null if the document has no sectPr (rare, e.g. malformed .docx).
   */
  pageSetup: PageSetup | null;
  /**
   * The dominant font family detected in this document (e.g. "Times New Roman").
   * Null if no font is specified or the document uses only the editor default.
   * Used by the editor to inject a `<style>` override so the imported document
   * renders in its original font rather than the editor's default (Lora).
   */
  docDefaultFont: string | null;
  /** Unique author names collected from tracked changes and comments. */
  authors: string[];
}

// ─── Per-paragraph formatting extracted from OOXML ────────────────────────────

interface ParagraphFormat {
  /** CSS text-align value. null = use docDefault or editor default (left). */
  textAlign: "left" | "center" | "right" | "justify" | null;
  /** CSS line-height string, e.g. "1.15". null = use docDefault or editor default. */
  lineHeight: string | null;
  /** Spacing before paragraph in px. null = no override. */
  spacingBefore: number | null;
  /** Spacing after paragraph in px. null = no override. */
  spacingAfter: number | null;
  /** CSS font-size string, e.g. "12pt". null = use docDefault or editor default. */
  fontSize: string | null;
  /**
   * True when this paragraph's XML contains a `<w:br w:type="page"/>` element.
   * Used by the post-pass in buildTiptapContent() to set `pageBreak: 'before'`
   * on the NEXT paragraph node (the page break logically ends the current
   * paragraph and starts a new page).
   */
  hasPageBreak: boolean;
  /**
   * Left indentation in px from <w:ind w:left="..."/>.
   * Applied as CSS `padding-left`. null = no indent.
   * Combined with indentHanging for hanging-indent paragraphs (e.g. numbered clauses).
   */
  indentLeft: number | null;
  /**
   * Hanging indent depth in px from <w:ind w:hanging="..."/>.
   * Applied as CSS `text-indent: -Npx` paired with `padding-left: Mpx`.
   * The first line of the paragraph is pulled left by this amount, creating
   * the classic "number on left, text wraps to indent" layout of legal contracts.
   * null = no hanging indent.
   */
  indentHanging: number | null;
  /**
   * OOXML list numbering ID from <w:numPr><w:numId w:val="N"/>.
   * null = paragraph is not a list item.
   */
  numId: number | null;
  /**
   * OOXML list indent level from <w:numPr><w:ilvl w:val="N"/>.
   * 0-based (0 = top level, 1 = first sub-level, etc.).
   * null when numId is null.
   */
  ilvl: number | null;
  /**
   * OOXML paragraph style ID from <w:pStyle w:val="..."/>.
   * Used to detect heading styles (Heading1–Heading6) and emit Tiptap heading nodes.
   * null when the paragraph has no explicit style.
   */
  pStyleId: string | null;
  /**
   * Per-run data extracted from each <w:r> (text run) in the paragraph.
   * Includes text content, inline formatting marks, font info, and hyperlink URL.
   * Used by buildTiptapContent() to construct Tiptap text nodes with marks.
   */
  runs: Array<{
    text: string;
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    fontFamily: string | null;
    fontSize: string | null;
    /** Hyperlink URL if this run is inside a <w:hyperlink> element. */
    linkHref: string | null;
  }>;
}

// ─── Style-based formatting resolution ────────────────────────────────────────

/**
 * Map from OOXML style ID (e.g. "Heading1") to the style's run properties.
 * Used to resolve inherited formatting (bold, italic) when a run doesn't
 * specify its own <w:rPr> properties — the paragraph style's rPr applies.
 */
interface StyleRunProps {
  bold: boolean;
  italic: boolean;
}

/** Map from style ID → resolved run properties. */
type StylePropsMap = Map<string, StyleRunProps>;

/**
 * Parse styles.xml to build a map of style ID → run properties (bold, italic).
 * Only extracts properties that affect text rendering in the editor.
 */
function parseStylesRunProps(stylesXml: string): StylePropsMap {
  const map = new Map<string, StyleRunProps>();
  const styleRegex = /<w:style[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g;
  let m: RegExpExecArray | null;

  while ((m = styleRegex.exec(stylesXml)) !== null) {
    const styleId = m[1]!;
    const body = m[2]!;

    // Look for rPr inside the style (NOT inside pPr — style-level rPr)
    const rPrMatch = body.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
    if (!rPrMatch) {
      map.set(styleId, { bold: false, italic: false });
      continue;
    }
    const rPr = rPrMatch[1]!;

    // Bold: <w:b/> or <w:b w:val="1"/> (present and not false)
    const bold = /<w:b[\s/>]/.test(rPr) && !/<w:b\s+w:val="(false|0)"/.test(rPr);
    const italic = /<w:i[\s/>]/.test(rPr) && !/<w:i\s+w:val="(false|0)"/.test(rPr);

    map.set(styleId, { bold, italic });
  }

  return map;
}

/**
 * Strip <w:sdt> (structured document tag) wrapper elements from XML,
 * keeping only the inner <w:sdtContent>...</w:sdtContent> content.
 *
 * Many OOXML editors (Google Docs, Word) wrap tracked changes and other
 * structured content in <w:sdt> tags. These interfere with our regex-based
 * parsing of <w:ins>, <w:del>, and <w:r> elements because the tracked
 * change elements are nested inside <w:sdtContent> rather than being
 * direct children of <w:p>.
 *
 * This function removes the outer <w:sdt>...</w:sdtPr>...</w:sdtContent>
 * wrappers, promoting the inner content to the same level as the rest of
 * the paragraph XML. This lets our existing regex patterns match tracked
 * changes regardless of whether they were SDT-wrapped.
 */
function stripSdtWrappers(xml: string): string {
  // Replace <w:sdt>...<w:sdtContent> with just the content, and </w:sdtContent></w:sdt> with nothing.
  // We use a two-step approach:
  //   1. Remove <w:sdt>...<w:sdtContent> (the opening wrapper + properties)
  //   2. Remove </w:sdtContent></w:sdt> (the closing wrapper)
  let result = xml;
  // Step 1: Replace <w:sdt><w:sdtPr>...</w:sdtPr><w:sdtContent> with empty string
  result = result.replace(/<w:sdt>\s*<w:sdtPr>[\s\S]*?<\/w:sdtPr>\s*<w:sdtContent>/g, "");
  // Step 2: Replace </w:sdtContent></w:sdt> with empty string
  result = result.replace(/<\/w:sdtContent>\s*<\/w:sdt>/g, "");
  return result;
}

// ─── OOXML numbering types ────────────────────────────────────────────────────

/**
 * One level definition from a <w:abstractNum> list definition.
 * Captures everything needed to format a list counter at this level.
 */
interface LevelDef {
  /** Counter start value (from <w:start w:val="N"/>). Usually 1. */
  start: number;
  /**
   * Number format string from <w:numFmt w:val="..."/>.
   * Common values: "decimal", "lowerLetter", "upperLetter",
   * "lowerRoman", "upperRoman", "bullet", "none".
   */
  numFmt: string;
  /**
   * Level text template from <w:lvlText w:val="..."/>.
   * Uses %1, %2, … as placeholders for level counters.
   * Examples: "%1.", "%1.%2", "(a)", "•".
   */
  lvlText: string;
}

/**
 * Parsed numbering definitions extracted from word/numbering.xml.
 * These are the list definitions referenced by paragraphs via <w:numPr>.
 */
interface NumberingData {
  /** Map from abstractNumId → ordered array of LevelDefs (index = ilvl). */
  abstractNums: Map<number, LevelDef[]>;
  /** Map from numId → abstractNumId (the concrete instance → its definition). */
  numIdMap: Map<number, number>;
}

/**
 * Document-level defaults extracted from word/styles.xml <w:docDefaults>.
 * Applied as fallback values for paragraphs that do not have explicit formatting.
 * This ensures the editor reflects the source document's baseline typography
 * instead of the editor's own CSS defaults.
 */
interface DocDefaults {
  /** Default font-size CSS string, e.g. "12pt". */
  fontSize: string | null;
  /** Default CSS line-height string, e.g. "1.15". */
  lineHeight: string | null;
  /** Default text alignment. */
  textAlign: "left" | "center" | "right" | "justify" | null;
  /**
   * Default spacing before paragraph in px (from <w:spacing w:before="..."/>
   * inside <w:pPrDefault>). null = no doc-level default.
   */
  spacingBefore: number | null;
  /**
   * Default spacing after paragraph in px (from <w:spacing w:after="..."/>
   * inside <w:pPrDefault>). null = no doc-level default.
   */
  spacingAfter: number | null;
}

// ─── Unit conversion helpers ─────────────────────────────────────────────────

/**
 * Convert OOXML twips to CSS pixels.
 * 1 twip = 1/20 pt. At 96 dpi, 1 pt = 1.333px.
 * Rounds to nearest integer px for stable CSS.
 */
function twipsToPx(twips: number): number {
  return Math.round((twips / 20) * (96 / 72));
}

/**
 * Convert OOXML half-points to CSS pt string.
 * <w:sz w:val="24"> = 24 half-points = 12pt.
 */
function halfPointsToPt(halfPoints: number): string {
  return `${halfPoints / 2}pt`;
}

/**
 * Decode XML entities in text content.
 * OOXML text can contain standard XML entities (&amp; &lt; &gt; &quot; &apos;)
 * and numeric character references (&#xNN; &#NNN;). These must be decoded
 * to produce the correct plain-text output.
 */
function decodeXmlEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/g, "&"); // Must be last — &amp;quot; → &quot; → " if done early
}

/**
 * Convert OOXML alignment value to CSS text-align.
 * "both" is Word's "justify" alignment.
 */
function ooXmlAlignToCss(
  val: string
): "left" | "center" | "right" | "justify" | null {
  switch (val) {
    case "left":
      return "left";
    case "center":
      return "center";
    case "right":
      return "right";
    case "both":
      return "justify";
    default:
      return null;
  }
}

// ─── OOXML XML parsing helpers ────────────────────────────────────────────────

/**
 * Extract a simple text value from an XML tag using regex.
 * Works for tags like <dc:creator>John</dc:creator> or namespaced variants.
 * Safe for the small, well-structured core.xml file.
 */
function extractXmlText(xml: string, localName: string): string | null {
  // Match both namespaced (<dc:creator>) and plain (<creator>) tags.
  const pattern = new RegExp(`<[^>]*:?${localName}[^>]*>([^<]*)<`, "i");
  const match = xml.match(pattern);
  const raw = match?.[1]?.trim() || null;
  return raw ? decodeXmlEntities(raw) : null;
}

/**
 * Parse docProps/core.xml and return DocxMetadata.
 * Returns nulls for any field that is missing or unparseable.
 */
function parseCoreXml(xml: string): DocxMetadata {
  const author = extractXmlText(xml, "creator");
  const lastModifiedBy = extractXmlText(xml, "lastModifiedBy");

  const createdStr = extractXmlText(xml, "created");
  const modifiedStr = extractXmlText(xml, "modified");

  const createdAt = createdStr ? new Date(createdStr) : null;
  const modifiedAt = modifiedStr ? new Date(modifiedStr) : null;

  return {
    author: author || null,
    lastModifiedBy: lastModifiedBy || null,
    createdAt: createdAt && !isNaN(createdAt.getTime()) ? createdAt : null,
    modifiedAt: modifiedAt && !isNaN(modifiedAt.getTime()) ? modifiedAt : null,
  };
}

/**
 * Parse word/styles.xml and return document-level defaults from <w:docDefaults>.
 *
 * These defaults are the "ground floor" for every paragraph that does not
 * specify its own formatting. Word applies them before named styles and
 * per-paragraph overrides. We use them as fallback values when building
 * Tiptap nodes so paragraphs without explicit attrs still reflect the source
 * document's base typography rather than the editor's CSS defaults.
 */
function parseStylesXml(xml: string): DocDefaults {
  const docDefaultsMatch = xml.match(/<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/);
  const docDefaultsXml = docDefaultsMatch?.[1] ?? "";

  // Font size from <w:rPrDefault><w:rPr><w:sz w:val="..."/>
  const rPrDefaultMatch = docDefaultsXml.match(/<w:rPrDefault>([\s\S]*?)<\/w:rPrDefault>/);
  const rPrDefaultXml = rPrDefaultMatch?.[1] ?? "";
  const szMatch = rPrDefaultXml.match(/<w:sz[^/]*w:val="(\d+)"/);
  const halfPoints = szMatch ? parseInt(szMatch[1]!, 10) : 0;
  const fontSize = halfPoints > 0 ? halfPointsToPt(halfPoints) : null;

  // Line height and alignment from <w:pPrDefault><w:pPr>
  const pPrDefaultMatch = docDefaultsXml.match(/<w:pPrDefault>([\s\S]*?)<\/w:pPrDefault>/);
  const pPrDefaultXml = pPrDefaultMatch?.[1] ?? "";

  const spacingMatch = pPrDefaultXml.match(/<w:spacing([^/]*)\/>/);
  const spacingAttrs = spacingMatch?.[1] ?? "";
  const lineVal = spacingAttrs.match(/w:line="(\d+)"/)?.[1];
  const lineRule = spacingAttrs.match(/w:lineRule="([^"]+)"/)?.[1];

  let lineHeight: string | null = null;
  if (lineVal && lineRule === "auto") {
    lineHeight = (parseInt(lineVal, 10) / 240).toFixed(2);
  }

  const jcMatch = pPrDefaultXml.match(/<w:jc[^/]*w:val="([^"]+)"/);
  const textAlign = jcMatch?.[1] ? ooXmlAlignToCss(jcMatch[1]) : null;

  // Default paragraph spacing from <w:spacing w:before="..." w:after="..."/>
  // inside <w:pPrDefault>. These apply to all paragraphs that don't specify
  // their own spacing, ensuring the editor matches the document's baseline
  // paragraph rhythm instead of using the editor's CSS default.
  const beforeTwips = spacingAttrs.match(/w:before="(\d+)"/)?.[1];
  const afterTwips = spacingAttrs.match(/w:after="(\d+)"/)?.[1];
  const spacingBefore = beforeTwips ? twipsToPx(parseInt(beforeTwips, 10)) : null;
  const spacingAfter = afterTwips ? twipsToPx(parseInt(afterTwips, 10)) : null;

  return { fontSize, lineHeight, textAlign, spacingBefore, spacingAfter };
}

/**
 * Extract page setup (dimensions and margins) from the <w:sectPr> element
 * in word/document.xml. Returns null if no sectPr is found.
 *
 * OOXML units: all values are in twips (1/1440 inch).
 * CSS conversion: twips × (96/1440) = px at 96 dpi.
 */
function parsePageSetup(documentXml: string): PageSetup | null {
  const sectPrMatch = documentXml.match(/<w:sectPr>([\s\S]*?)<\/w:sectPr>/);
  if (!sectPrMatch) return null;
  const sectXml = sectPrMatch[1]!;

  // pgSz attributes can appear in any order (w:h before w:w is common in GDocs exports).
  // Extract width and height independently rather than relying on attribute ordering.
  const pgSzMatch = sectXml.match(/<w:pgSz([^/]*)\/>/);
  if (!pgSzMatch) return null;
  const pgSzAttrs = pgSzMatch[1]!;
  const wMatch = pgSzAttrs.match(/w:w="(\d+)"/);
  const hMatch = pgSzAttrs.match(/w:h="(\d+)"/);
  if (!wMatch || !hMatch) return null;
  const widthTwips = parseInt(wMatch[1]!, 10);
  const heightTwips = parseInt(hMatch[1]!, 10);

  const pgMarMatch = sectXml.match(/<w:pgMar([^/]*)\/>/);
  const pgMarAttrs = pgMarMatch?.[1] ?? "";

  function extractMargin(attr: string): number {
    const m = pgMarAttrs.match(new RegExp(`w:${attr}="(\\d+)"`));
    return m ? twipsToPx(parseInt(m[1]!, 10)) : 0;
  }

  return {
    widthPx: twipsToPx(widthTwips),
    heightPx: twipsToPx(heightTwips),
    marginLeftPx: extractMargin("left"),
    marginRightPx: extractMargin("right"),
    marginTopPx: extractMargin("top"),
    marginBottomPx: extractMargin("bottom"),
  };
}

/**
 * Parse word/numbering.xml and return the list definitions used by paragraphs
 * in the document. Called from import() when word/numbering.xml exists.
 *
 * OOXML numbering is a two-level indirection:
 *   <w:num w:numId="1"> → <w:abstractNumId w:val="0"/>
 *   <w:abstractNum w:abstractNumId="0"> → <w:lvl w:ilvl="0">…</w:lvl>
 *
 * A paragraph references the numbering via:
 *   <w:numPr><w:numId w:val="1"/><w:ilvl w:val="0"/></w:numPr>
 *
 * We extract abstractNums (the actual definitions) and numIdMap (the
 * indirection from numId → abstractNumId).
 */
function parseNumberingXml(xml: string): NumberingData {
  const abstractNums = new Map<number, LevelDef[]>();
  const numIdMap = new Map<number, number>();

  // ── Parse <w:abstractNum> blocks ──────────────────────────────────────────
  const abstractNumRegex = /<w:abstractNum\s+w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g;
  let absMatch: RegExpExecArray | null;

  while ((absMatch = abstractNumRegex.exec(xml)) !== null) {
    const abstractNumId = parseInt(absMatch[1]!, 10);
    const absXml = absMatch[2]!;
    const levels: LevelDef[] = [];

    const lvlRegex = /<w:lvl\s+w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g;
    let lvlMatch: RegExpExecArray | null;
    while ((lvlMatch = lvlRegex.exec(absXml)) !== null) {
      const ilvl = parseInt(lvlMatch[1]!, 10);
      const lvlXml = lvlMatch[2]!;

      const startMatch = lvlXml.match(/<w:start[^/]*w:val="(\d+)"/);
      const numFmtMatch = lvlXml.match(/<w:numFmt[^/]*w:val="([^"]+)"/);
      const lvlTextMatch = lvlXml.match(/<w:lvlText[^/]*w:val="([^"]*)"/);

      levels[ilvl] = {
        start: startMatch ? parseInt(startMatch[1]!, 10) : 1,
        numFmt: numFmtMatch?.[1] ?? "decimal",
        lvlText: lvlTextMatch?.[1] ?? "",
      };
    }

    abstractNums.set(abstractNumId, levels);
  }

  // ── Parse <w:num> instances (numId → abstractNumId) ───────────────────────
  const numRegex = /<w:num\s+w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g;
  let numMatch: RegExpExecArray | null;
  while ((numMatch = numRegex.exec(xml)) !== null) {
    const numId = parseInt(numMatch[1]!, 10);
    const numBody = numMatch[2]!;
    const abstractIdMatch = numBody.match(/<w:abstractNumId[^/]*w:val="(\d+)"/);
    if (abstractIdMatch) {
      numIdMap.set(numId, parseInt(abstractIdMatch[1]!, 10));
    }
  }

  return { abstractNums, numIdMap };
}

/**
 * Format a counter value according to an OOXML numFmt string.
 * Returns the formatted string (e.g. "1", "a", "i", "A", "I").
 */
function formatCounter(count: number, numFmt: string): string {
  switch (numFmt) {
    case "decimal":
      return String(count);

    case "lowerLetter": {
      // 1→a, 26→z, 27→aa, 28→ab, …
      let result = "";
      let n = count;
      while (n > 0) {
        n -= 1;
        result = String.fromCharCode(97 + (n % 26)) + result;
        n = Math.floor(n / 26);
      }
      return result;
    }

    case "upperLetter": {
      let result = "";
      let n = count;
      while (n > 0) {
        n -= 1;
        result = String.fromCharCode(65 + (n % 26)) + result;
        n = Math.floor(n / 26);
      }
      return result;
    }

    case "lowerRoman": {
      const ROMAN = [
        [1000, "m"], [900, "cm"], [500, "d"], [400, "cd"],
        [100, "c"], [90, "xc"], [50, "l"], [40, "xl"],
        [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
      ] as const;
      let result = "";
      let n = count;
      for (const [val, sym] of ROMAN) {
        while (n >= val) { result += sym; n -= val; }
      }
      return result;
    }

    case "upperRoman": {
      const ROMAN = [
        [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"],
        [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
        [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
      ] as const;
      let result = "";
      let n = count;
      for (const [val, sym] of ROMAN) {
        while (n >= val) { result += sym; n -= val; }
      }
      return result;
    }

    default:
      // "bullet", "none", custom — return raw count or empty
      return numFmt === "none" ? "" : String(count);
  }
}

/**
 * Render a lvlText template string by substituting %N placeholders with
 * the current counter values for each level.
 *
 * Example: lvlText="%1.%2", counters at ilvl 0=2, ilvl 1=3 → "2.3"
 *
 * @param lvlText     The template string (e.g. "%1.", "%1.%2", "(a)").
 * @param numId       The paragraph's numId (to look up abstractNum).
 * @param ilvl        The paragraph's indent level.
 * @param counters    Map from "numId:ilvl" → current count.
 * @param numbering   Full numbering data for format lookups.
 */
function renderLvlText(
  lvlText: string,
  numId: number,
  ilvl: number,
  counters: Map<string, number>,
  numbering: NumberingData
): string {
  return lvlText.replace(/%(\d+)/g, (_match, levelStr: string) => {
    const levelIdx = parseInt(levelStr, 10) - 1; // %1 → ilvl 0, %2 → ilvl 1, …
    const count = counters.get(`${numId}:${levelIdx}`) ?? 1;
    const abstractNumId = numbering.numIdMap.get(numId);
    const levelDef = abstractNumId !== undefined
      ? numbering.abstractNums.get(abstractNumId)?.[levelIdx]
      : undefined;
    return formatCounter(count, levelDef?.numFmt ?? "decimal");
  });
}

/**
 * Extract the dominant font family from the document's XML files.
 *
 * Priority order:
 *   1. <w:docDefaults> rPr <w:rFonts w:ascii="..."> in styles.xml
 *   2. Most frequently occurring w:ascii font name across all files
 *
 * Returns null if no font is detectable (falls back to editor CSS default).
 * The returned value is a CSS font-family name (e.g. "Times New Roman").
 */
function extractDominantFont(stylesXml: string, documentXml: string): string | null {
  // 1. Check docDefaults first — this is the authoritative document-level font.
  const docDefaultsMatch = stylesXml.match(/<w:docDefaults>([\s\S]*?)<\/w:docDefaults>/);
  if (docDefaultsMatch) {
    const rPrDefaultMatch = docDefaultsMatch[1]!.match(/<w:rPrDefault>([\s\S]*?)<\/w:rPrDefault>/);
    if (rPrDefaultMatch) {
      const asciiMatch = rPrDefaultMatch[1]!.match(/w:ascii="([^"]+)"/);
      if (asciiMatch?.[1]) return asciiMatch[1];
    }
  }

  // 2. Scan both files for the most common w:ascii font.
  const combined = stylesXml + documentXml;
  const fontRegex = /w:ascii="([^"]+)"/g;
  const counts = new Map<string, number>();
  let m: RegExpExecArray | null;
  while ((m = fontRegex.exec(combined)) !== null) {
    const font = m[1]!;
    // Skip theme-relative references (e.g. "+mj-lt", "+mn-lt") — these are
    // symbolic and resolve differently per theme; use literal font names only.
    if (font.startsWith("+")) continue;
    counts.set(font, (counts.get(font) ?? 0) + 1);
  }

  if (counts.size === 0) return null;

  // Return the font with the highest occurrence count.
  let bestFont: string | null = null;
  let bestCount = 0;
  for (const [font, count] of counts) {
    if (count > bestCount) { bestFont = font; bestCount = count; }
  }
  return bestFont;
}

/**
 * Parse word/_rels/document.xml.rels and return a map from relationship ID
 * to target URL. Used to resolve <w:hyperlink r:id="rId5"/> to actual URLs.
 */
function parseRels(relsXml: string): Map<string, string> {
  const map = new Map<string, string>();
  const relRegex = /<Relationship\s[^>]*\/>/g;
  let match: RegExpExecArray | null;

  while ((match = relRegex.exec(relsXml)) !== null) {
    const relXml = match[0];
    const idMatch = relXml.match(/Id="([^"]+)"/);
    const targetMatch = relXml.match(/Target="([^"]+)"/);
    if (idMatch && targetMatch) {
      map.set(idMatch[1]!, targetMatch[1]!);
    }
  }

  return map;
}

/**
 * Extract ParagraphFormat from a single <w:p>...</w:p> XML string.
 *
 * @param pXml     Raw paragraph XML (may contain <w:sdt> wrappers).
 * @param relsMap  Hyperlink relationship map (rId → URL).
 * @param styleProps  Style-based run properties map (styleId → { bold, italic }).
 */
function extractParagraphFormat(
  pXml: string,
  relsMap?: Map<string, string>,
  styleProps?: StylePropsMap
): ParagraphFormat {
  // Strip SDT wrappers so <w:ins>/<w:del> inside <w:sdtContent> are exposed
  // at the top level for our tracked-change-aware regex to match.
  const cleanXml = stripSdtWrappers(pXml);

  // Extract the paragraph properties block <w:pPr>...</w:pPr>.
  const pPrMatch = cleanXml.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/);
  const pPrXml = pPrMatch?.[1] ?? "";

  // ── Paragraph style (<w:pStyle w:val="Heading1"/>) ────────────────────
  // Used to resolve inherited formatting (bold, italic) from the style.
  const pStyleMatch = pPrXml.match(/<w:pStyle w:val="([^"]+)"/);
  const pStyleId = pStyleMatch?.[1] ?? null;
  const styleBold = pStyleId ? (styleProps?.get(pStyleId)?.bold ?? false) : false;
  const styleItalic = pStyleId ? (styleProps?.get(pStyleId)?.italic ?? false) : false;

  // ── Alignment (<w:jc w:val="center"/>) ─────────────────────────────────
  const jcMatch = pPrXml.match(/<w:jc[^/]*w:val="([^"]+)"/);
  const textAlign = jcMatch?.[1] ? ooXmlAlignToCss(jcMatch[1]) : null;

  // ── Spacing (<w:spacing w:before="240" w:after="120" w:line="276"…/>) ──
  // The entire <w:spacing ... /> element may have any subset of these attrs.
  const spacingMatch = pPrXml.match(/<w:spacing([^/]*)\/>/);
  const spacingAttrs = spacingMatch?.[1] ?? "";

  const beforeTwips = spacingAttrs.match(/w:before="(\d+)"/)?.[1];
  const afterTwips = spacingAttrs.match(/w:after="(\d+)"/)?.[1];
  const lineVal = spacingAttrs.match(/w:line="(\d+)"/)?.[1];
  const lineRule = spacingAttrs.match(/w:lineRule="([^"]+)"/)?.[1];

  const spacingBefore = beforeTwips ? twipsToPx(parseInt(beforeTwips, 10)) : null;
  const spacingAfter = afterTwips ? twipsToPx(parseInt(afterTwips, 10)) : null;

  // Line height: "auto" means it's a multiplier relative to font size (240 = 1×).
  // "exact" / "atLeast" mean it's in twips — we skip those for now (Phase 2D).
  let lineHeight: string | null = null;
  if (lineVal && lineRule === "auto") {
    lineHeight = (parseInt(lineVal, 10) / 240).toFixed(2);
  }

  // ── Font size from paragraph-level rPr (<w:pPr><w:rPr><w:sz …/>…) ─────
  // This is the paragraph's "default" run font size — applies to runs that
  // don't specify their own <w:sz>.
  const pRprMatch = pPrXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
  const pRprXml = pRprMatch?.[1] ?? "";
  const szMatch = pRprXml.match(/<w:sz[^/]*w:val="(\d+)"/);

  // If not in pPr rPr, fall back to the first run's <w:sz> in the paragraph.
  const firstRunSzMatch = !szMatch
    ? cleanXml.match(/<w:rPr>[\s\S]*?<w:sz[^/]*w:val="(\d+)"/)
    : null;

  const halfPoints = parseInt(
    szMatch?.[1] ?? firstRunSzMatch?.[1] ?? "0",
    10
  );
  const fontSize = halfPoints > 0 ? halfPointsToPt(halfPoints) : null;

  // ── Indentation (<w:ind w:left="720" w:hanging="540"/>) ─────────────────
  // w:left  = total left indent from the page margin (twips).
  //           Rendered as CSS padding-left on the paragraph element.
  // w:hanging = amount the first line is pulled back from w:left (twips).
  //           Combined with padding-left, creates the hanging indent:
  //           first-line starts at (left - hanging) px, subsequent at left px.
  //           Rendered as CSS text-indent: -(hanging)px.
  const indMatch = pPrXml.match(/<w:ind([^/]*)\/>/);
  const indAttrs = indMatch?.[1] ?? "";
  const indLeftRaw = parseInt(indAttrs.match(/w:left="(\d+)"/)?.[1] ?? "0", 10);
  const indHangingRaw = parseInt(indAttrs.match(/w:hanging="(\d+)"/)?.[1] ?? "0", 10);
  // Only set indent when non-zero — w:left="0" means no indent (same as default).
  const indLeft = indLeftRaw > 0 ? twipsToPx(indLeftRaw) : null;
  const indHanging = indHangingRaw > 0 ? twipsToPx(indHangingRaw) : null;

  // ── List numbering (<w:numPr><w:numId w:val="1"/><w:ilvl w:val="0"/>…) ──
  // Paragraphs with <w:numPr> participate in auto-numbering. We extract the
  // numId (which list) and ilvl (which indent level) so the numbering engine
  // can compute and inject the correct number prefix (e.g. "1.", "1.1.").
  const numPrMatch = pPrXml.match(/<w:numPr>([\s\S]*?)<\/w:numPr>/);
  const numPrXml = numPrMatch?.[1] ?? "";
  const numIdMatch = numPrXml.match(/<w:numId[^/]*w:val="(\d+)"/);
  const ilvlMatch = numPrXml.match(/<w:ilvl[^/]*w:val="(\d+)"/);
  const numIdRaw = numIdMatch ? parseInt(numIdMatch[1]!, 10) : null;
  const ilvlRaw = ilvlMatch ? parseInt(ilvlMatch[1]!, 10) : null;
  // numId=0 means "no numbering" in OOXML (used to override inherited numbering).
  const numId = numIdRaw !== null && numIdRaw > 0 ? numIdRaw : null;
  const ilvl = numId !== null ? (ilvlRaw ?? 0) : null;

  // ── Per-run extraction with inline marks and hyperlink support ────────────
  // Extract text, inline formatting, font, and hyperlink data from each run.
  // Handles standalone <w:r>, runs inside <w:hyperlink>, and tracked changes.
  //
  // Tracked changes: <w:ins> wraps accepted insertions (include in normal text),
  // <w:del> wraps deleted text (exclude — injectTrackedChanges() adds it later).
  const runs: ParagraphFormat["runs"] = [];

  // Match tracked change wrappers, hyperlinks, and standalone runs in document
  // order. Earlier alternations consume inner <w:r> elements so they don't
  // re-match as standalone runs.
  //   Group 1: "ins" or "del" (tracked change type)
  //   Group 2: inner XML of tracked change
  //   Group 3: hyperlink attributes
  //   Group 4: hyperlink inner XML
  //   Fallback: standalone <w:r>
  const elementRegex =
    /<w:(ins|del)\s[^>]*>([\s\S]*?)<\/w:\1>|<w:hyperlink\s([^>]*)>([\s\S]*?)<\/w:hyperlink>|<w:r[ >][\s\S]*?<\/w:r>/g;
  let elMatch: RegExpExecArray | null;

  while ((elMatch = elementRegex.exec(cleanXml)) !== null) {
    if (elMatch[1] !== undefined) {
      // Tracked change wrapper.
      if (elMatch[1] === "ins") {
        // Insertion: text is part of the accepted flow — extract runs normally.
        extractRunsFromXml(elMatch[2] ?? "", runs, null, styleBold, styleItalic);
      }
      // Deletion: skip — deleted text is NOT in the accepted flow.
      // injectTrackedChanges() will inject it later with DeletionMark.
    } else if (elMatch[3] !== undefined) {
      // Hyperlink wrapper — extract link URL, then process inner runs.
      const hlAttrs = elMatch[3];
      const hlInner = elMatch[4] ?? "";

      let linkHref: string | null = null;
      const rIdMatch = hlAttrs.match(/r:id="([^"]+)"/);
      if (rIdMatch && relsMap) {
        linkHref = relsMap.get(rIdMatch[1]!) ?? null;
      }
      if (!linkHref) {
        const anchorMatch = hlAttrs.match(/w:anchor="([^"]+)"/);
        if (anchorMatch) linkHref = `#${anchorMatch[1]}`;
      }

      extractRunsFromXml(hlInner, runs, linkHref, styleBold, styleItalic);
    } else {
      // Standalone run (not inside a tracked change or hyperlink).
      extractRunsFromXml(elMatch[0], runs, null, styleBold, styleItalic);
    }
  }

  // ── Page break detection ──────────────────────────────────────────────────
  // OOXML represents explicit page breaks as <w:br w:type="page"/> inside a
  // run (<w:r>) element. The break logically ends the current paragraph and
  // starts a new page. We detect it here on the full paragraph XML so the
  // post-pass in buildTiptapContent() can mark the NEXT paragraph with
  // `pageBreak: 'before'`.
  const hasPageBreak = /<w:br\s[^>]*w:type="page"/.test(cleanXml);

  return {
    textAlign, lineHeight, spacingBefore, spacingAfter, fontSize,
    indentLeft: indLeft, indentHanging: indHanging,
    numId, ilvl, pStyleId, runs, hasPageBreak,
  };
}

/**
 * Extract runs from an XML fragment and push them to the `runs` array.
 * Handles <w:r> elements with inline formatting marks (bold, italic,
 * underline, strike), per-run font size, font family, and tab characters.
 *
 * @param xml          XML string containing <w:r> elements.
 * @param runs         Target array to push extracted runs to.
 * @param linkHref     Hyperlink URL if runs are inside a <w:hyperlink>, null otherwise.
 * @param styleBold    Whether the paragraph's style has bold (inherited default).
 * @param styleItalic  Whether the paragraph's style has italic (inherited default).
 */
function extractRunsFromXml(
  xml: string,
  runs: ParagraphFormat["runs"],
  linkHref: string | null,
  styleBold: boolean = false,
  styleItalic: boolean = false
): void {
  const runRegex = /<w:r[ >][\s\S]*?<\/w:r>/g;
  let runMatch: RegExpExecArray | null;

  while ((runMatch = runRegex.exec(xml)) !== null) {
    const runXml = runMatch[0];

    // Extract <w:t>, <w:tab/>, and <w:br/> elements in document order.
    // Processing them sequentially (rather than each type separately) ensures
    // tabs and line breaks appear at the correct position relative to text.
    const textParts: string[] = [];
    const inlineRegex = /<w:t[^>]*>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:br(\s[^/]*)?\/?>/g;
    let inlineMatch: RegExpExecArray | null;
    while ((inlineMatch = inlineRegex.exec(runXml)) !== null) {
      const fullMatch = inlineMatch[0];
      // Check <w:tab before <w:t — both start with "<w:t" so order matters.
      if (fullMatch.startsWith("<w:tab")) {
        // Tab element — emit a sentinel character (U+FFFE) that will be
        // converted to a `{ type: "tab" }` inline node by buildParagraphNode().
        // We use a sentinel instead of \t because HTML collapses whitespace,
        // making literal tabs visually indistinguishable from a single space.
        textParts.push("\uFFFE");
      } else if (fullMatch.startsWith("<w:t")) {
        // Text element.
        textParts.push(decodeXmlEntities(inlineMatch[1] ?? ""));
      } else if (fullMatch.startsWith("<w:br")) {
        // Break element — line break (not page break) becomes newline.
        // Page breaks are detected separately by extractParagraphFormat().
        if (!/<w:br\s[^>]*w:type="page"/.test(fullMatch)) {
          textParts.push("\n");
        }
      }
    }

    const text = textParts.join("");
    if (!text) continue;

    // Extract run properties from <w:rPr>.
    const rPrMatch = runXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
    const rPrXml = rPrMatch?.[1] ?? "";

    // Inline marks: <w:b/>, <w:i/>, <w:u/>, <w:strike/>.
    // Each can be present as a self-closing tag (enabled) or with w:val="false"/"0" (disabled).
    // When not specified in the run, inherit from the paragraph style.
    // When explicitly set to val="0" or val="false", override the style (NOT bold/italic).
    const bPresent = /<w:b[\s/>]/.test(rPrXml);
    const bExplicitOff = /<w:b\s+w:val="(false|0)"/.test(rPrXml);
    const bold = bPresent ? !bExplicitOff : styleBold;

    const iPresent = /<w:i[\s/>]/.test(rPrXml);
    const iExplicitOff = /<w:i\s+w:val="(false|0)"/.test(rPrXml);
    const italic = iPresent ? !iExplicitOff : styleItalic;
    const underline = /<w:u\s/.test(rPrXml) && !/<w:u\s+w:val="none"/.test(rPrXml);
    const strike = /<w:strike[\s/>]/.test(rPrXml) && !/<w:strike\s+w:val="(false|0)"/.test(rPrXml);

    // Per-run font size from <w:sz w:val="24"/> (half-points → pt).
    const runSzMatch = rPrXml.match(/<w:sz[^/]*w:val="(\d+)"/);
    const runFontSize = runSzMatch ? halfPointsToPt(parseInt(runSzMatch[1]!, 10)) : null;

    // Font family from <w:rFonts w:ascii="Times New Roman"/>.
    const fontMatch = rPrXml.match(/w:ascii="([^"]+)"/);
    let fontFamily: string | null = fontMatch?.[1] ?? null;
    if (fontFamily?.startsWith("+")) fontFamily = null;

    runs.push({ text, bold, italic, underline, strike, fontFamily, fontSize: runFontSize, linkHref });
  }
}

// ─── Tiptap JSON post-processor ───────────────────────────────────────────────

/**
 * Walk a Tiptap JSONContent tree and collect all paragraph/heading nodes
 * in document order (depth-first). Returns them by reference so we can
 * mutate attrs directly.
 */
function collectBlockNodes(node: JSONContent): JSONContent[] {
  const results: JSONContent[] = [];

  if (node.type === "paragraph" || node.type === "heading") {
    results.push(node);
  }

  if (node.content) {
    for (const child of node.content) {
      results.push(...collectBlockNodes(child));
    }
  }

  return results;
}

// ─── Numbering state for buildTiptapContent ──────────────────────────────────

/** Mutable state threaded through paragraph building for list numbering. */
interface NumberingState {
  /** Counter state: key "numId:ilvl" → current counter value. */
  counters: Map<string, number>;
  /** Track the deepest ilvl seen per numId so we know when to reset sub-levels. */
  lastIlvl: Map<number, number>;
  /** Context indent level for continuation paragraphs (non-numbered between numbered). */
  contextIndentLeft: number | null;
}

/** Pixels per indent level for numbered paragraphs. */
const INDENT_STEP = 36;

// ─── Direct OOXML → Tiptap JSON builder ──────────────────────────────────────

/**
 * Build Tiptap JSONContent directly from OOXML document.xml.
 *
 * Walks the document body, processing top-level paragraphs and tables.
 * For each <w:p>, extracts formatting and runs via extractParagraphFormat(),
 * then builds a Tiptap paragraph node with proper attributes and text nodes.
 *
 * Tables (<w:tbl>) are handled recursively: rows → cells → paragraphs.
 *
 * Returns the complete document wrapped in a single page node, ready for
 * the pagination extension to split into multiple pages on first render.
 */
/**
 * Normalize indentation for numbered paragraphs.
 *
 * Google Docs (and some Word editors) introduce tiny per-paragraph indent
 * overrides that differ by 1-2px from the majority at the same numbering
 * level. This creates a visible "slant" in the left margin.
 *
 * Strategy: for each `numId:ilvl` pair, find the most common (mode)
 * indentLeft and indentHanging values, then apply them uniformly.
 */
function normalizeIndents(formats: ParagraphFormat[]): void {
  // Collect all indent values per numId:ilvl key.
  const leftCounts = new Map<string, Map<number, number>>();
  const hangCounts = new Map<string, Map<number, number>>();

  for (const fmt of formats) {
    if (fmt.numId === null || fmt.ilvl === null) continue;
    const key = `${fmt.numId}:${fmt.ilvl}`;

    if (fmt.indentLeft !== null) {
      const counts = leftCounts.get(key) ?? new Map<number, number>();
      counts.set(fmt.indentLeft, (counts.get(fmt.indentLeft) ?? 0) + 1);
      leftCounts.set(key, counts);
    }
    if (fmt.indentHanging !== null) {
      const counts = hangCounts.get(key) ?? new Map<number, number>();
      counts.set(fmt.indentHanging, (counts.get(fmt.indentHanging) ?? 0) + 1);
      hangCounts.set(key, counts);
    }
  }

  // Find mode (most common value) for each key.
  function mode(counts: Map<number, number>): number | null {
    let best: number | null = null;
    let bestCount = 0;
    for (const [val, count] of counts) {
      if (count > bestCount) { best = val; bestCount = count; }
    }
    return best;
  }

  const modeLeft = new Map<string, number>();
  const modeHang = new Map<string, number>();
  for (const [key, counts] of leftCounts) {
    const m = mode(counts);
    if (m !== null) modeLeft.set(key, m);
  }
  for (const [key, counts] of hangCounts) {
    const m = mode(counts);
    if (m !== null) modeHang.set(key, m);
  }

  // Apply normalized values — only when the original is "close" to the mode.
  // A tolerance of 10px catches the 1-2px drift from Google Docs rounding
  // while preserving intentional outliers (e.g. paragraph 8.8 at 96px vs mode 43px).
  const TOLERANCE = 10;
  for (const fmt of formats) {
    if (fmt.numId === null || fmt.ilvl === null) continue;
    const key = `${fmt.numId}:${fmt.ilvl}`;
    const normalLeft = modeLeft.get(key);
    if (normalLeft !== undefined && fmt.indentLeft !== null && Math.abs(fmt.indentLeft - normalLeft) <= TOLERANCE) {
      fmt.indentLeft = normalLeft;
    }
    const normalHang = modeHang.get(key);
    if (normalHang !== undefined && fmt.indentHanging !== null && Math.abs(fmt.indentHanging - normalHang) <= TOLERANCE) {
      fmt.indentHanging = normalHang;
    }
  }

  // ── Phase 2: Align number start positions across levels ──────────────
  // In legal contracts, section numbers (6., 7.) and sub-clause numbers
  // (6.1, 6.2) should start at the same left position. OOXML often has
  // different indent values per level, causing a visible "slant" where
  // sub-clause numbers are shifted right relative to section numbers.
  //
  // For each numId, find the minimum "numStart" position (indentLeft -
  // indentHanging) across all levels, then adjust indentHanging so all
  // levels' numbers start at that position.
  const numStartByNumId = new Map<number, number>();
  for (const fmt of formats) {
    if (fmt.numId === null || fmt.ilvl === null) continue;
    if (fmt.indentLeft === null || fmt.indentHanging === null) continue;
    const numStart = fmt.indentLeft - fmt.indentHanging;
    const existing = numStartByNumId.get(fmt.numId);
    if (existing === undefined || numStart < existing) {
      numStartByNumId.set(fmt.numId, numStart);
    }
  }

  for (const fmt of formats) {
    if (fmt.numId === null || fmt.ilvl === null) continue;
    if (fmt.indentLeft === null || fmt.indentHanging === null) continue;
    const targetStart = numStartByNumId.get(fmt.numId);
    if (targetStart === undefined) continue;
    const currentStart = fmt.indentLeft - fmt.indentHanging;
    if (currentStart !== targetStart) {
      // Increase hanging indent to push the number start position left.
      fmt.indentHanging = fmt.indentLeft - targetStart;
    }
  }
}

function buildTiptapContent(
  documentXml: string,
  docDefaults: DocDefaults,
  numbering: NumberingData,
  relsMap: Map<string, string>,
  styleProps?: StylePropsMap
): JSONContent {
  // Match <w:body> with or without attributes (e.g. mc:Ignorable="w14 w15").
  const bodyMatch = documentXml.match(/<w:body[^>]*>([\s\S]*)<\/w:body>/);
  const bodyXml = bodyMatch?.[1] ?? documentXml;

  // ── Single-pass: collect top-level elements (tables and paragraphs) ─────
  //
  // Tables are emitted as proper table nodes; paragraphs go through the
  // existing extractParagraphFormat → normalizeIndents → buildParagraphNode
  // pipeline. We use placeholder slots so that indent normalization runs
  // only on top-level paragraphs (table cells rarely have numbered lists).
  const topLevelRegex = /<w:tbl[\s\S]*?<\/w:tbl>|<w:p[ >][\s\S]*?<\/w:p>/g;
  let match: RegExpExecArray | null;

  const blocks: JSONContent[] = [];
  const topLevelFormats: ParagraphFormat[] = [];
  const topLevelIndices: number[] = []; // block index for each top-level paragraph

  const state: NumberingState = {
    counters: new Map(),
    lastIlvl: new Map(),
    contextIndentLeft: null,
  };

  while ((match = topLevelRegex.exec(bodyXml)) !== null) {
    const xml = match[0];
    if (xml.startsWith("<w:tbl")) {
      blocks.push(buildTableNode(xml, docDefaults, numbering, relsMap, styleProps, state));
    } else {
      const fmt = extractParagraphFormat(xml, relsMap, styleProps);
      topLevelFormats.push(fmt);
      topLevelIndices.push(blocks.length);
      blocks.push(null as unknown as JSONContent); // placeholder — filled below
    }
  }

  // ── Normalize indents only for top-level paragraphs ───────────────────────
  normalizeIndents(topLevelFormats);

  // ── Build paragraph nodes and fill in placeholders ────────────────────────
  for (let i = 0; i < topLevelFormats.length; i++) {
    blocks[topLevelIndices[i]!] = buildParagraphNode(
      topLevelFormats[i]!,
      docDefaults,
      numbering,
      state
    );
  }

  // ── Post-pass: propagate page breaks to the NEXT block ────────────────────
  // OOXML `<w:br w:type="page"/>` appears inside the paragraph that PRECEDES
  // the page break. In Tiptap, the convention is to mark the paragraph that
  // FOLLOWS the break with `pageBreak: 'before'`. This post-pass scans
  // top-level paragraphs for hasPageBreak and sets the attr on the next block.
  for (let i = 0; i < topLevelFormats.length; i++) {
    if (!topLevelFormats[i]!.hasPageBreak) continue;

    // Find the next block in the document (could be a paragraph or table).
    const currentBlockIdx = topLevelIndices[i]!;
    const nextBlockIdx = currentBlockIdx + 1;
    if (nextBlockIdx < blocks.length) {
      const nextBlock = blocks[nextBlockIdx]!;
      nextBlock.attrs = nextBlock.attrs ?? {};
      nextBlock.attrs.pageBreak = "before";
    }
  }

  return {
    type: "doc",
    content: [{ type: "page", content: blocks }],
  };
}

/**
 * Build a Tiptap paragraph node from a ParagraphFormat.
 *
 * Handles:
 *   - Text content from runs (with bold/italic/underline/strike/link/font marks)
 *   - Paragraph attributes (textAlign, lineHeight, fontSize, spacing, indent)
 *   - List numbering (counter state machine, number prepending)
 *   - Continuation paragraph indentation
 *   - Duplicate number detection
 */
function buildParagraphNode(
  fmt: ParagraphFormat,
  docDefaults: DocDefaults,
  numbering: NumberingData,
  state: NumberingState
): JSONContent {
  // ── Build text content from runs ──────────────────────────────────────────
  const content: JSONContent[] = [];

  for (const run of fmt.runs) {
    const marks: Array<{ type: string; attrs?: Record<string, unknown> }> = [];
    if (run.bold) marks.push({ type: "bold" });
    if (run.italic) marks.push({ type: "italic" });
    if (run.underline) marks.push({ type: "underline" });
    if (run.strike) marks.push({ type: "strike" });
    if (run.linkHref) marks.push({ type: "link", attrs: { href: run.linkHref, target: "_blank" } });

    // Font marks go on a textStyle mark (fontFamily and/or fontSize).
    const textStyleAttrs: Record<string, string> = {};
    if (run.fontFamily) textStyleAttrs.fontFamily = run.fontFamily;
    if (run.fontSize) textStyleAttrs.fontSize = run.fontSize;
    if (Object.keys(textStyleAttrs).length > 0) {
      marks.push({ type: "textStyle", attrs: textStyleAttrs });
    }

    // Split on tab sentinels (U+FFFE) and interleave text nodes with tab nodes.
    // This converts the sentinel characters injected by extractRunsFromXml()
    // into proper inline `{ type: "tab" }` leaf nodes in the Tiptap JSON.
    const segments = run.text.split("\uFFFE");
    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      // Insert a tab node before each segment except the first.
      if (segIdx > 0) {
        content.push({ type: "tab" });
      }
      const seg = segments[segIdx]!;
      if (seg) {
        const node: JSONContent = { type: "text", text: seg };
        if (marks.length > 0) node.marks = marks;
        content.push(node);
      }
    }
  }

  // ── Build paragraph attributes ────────────────────────────────────────────
  const attrs: Record<string, unknown> = {};

  // Text align: explicit → docDefault → null (CSS wins).
  const textAlign = fmt.textAlign ?? docDefaults.textAlign ?? null;
  if (textAlign) attrs.textAlign = textAlign;

  // Line height with minimum floor (1.3) so imported docs aren't cramped.
  const rawLineHeight = fmt.lineHeight ?? docDefaults.lineHeight ?? null;
  if (rawLineHeight !== null) {
    const numericLh = parseFloat(rawLineHeight);
    attrs.lineHeight = isNaN(numericLh) ? rawLineHeight : String(Math.max(numericLh, 1.3));
  }

  // Font size: explicit → docDefault → null.
  const fontSize = fmt.fontSize ?? docDefaults.fontSize ?? null;
  if (fontSize) attrs.fontSize = fontSize;

  // Spacing: explicit paragraph value → document default → null (CSS wins).
  // This ensures paragraphs without explicit spacing still reflect the
  // document's baseline paragraph rhythm from <w:docDefaults>.
  const spacingBefore = fmt.spacingBefore ?? docDefaults.spacingBefore ?? null;
  if (spacingBefore != null) {
    attrs.spacingBefore = Math.max(spacingBefore, 2);
  }
  const spacingAfter = fmt.spacingAfter ?? docDefaults.spacingAfter ?? null;
  if (spacingAfter != null) {
    attrs.spacingAfter = Math.max(spacingAfter, 4);
  }

  // ── Indentation and numbering ─────────────────────────────────────────────
  const { numId, ilvl } = fmt;

  if (numId !== null && ilvl !== null) {
    // Numbered paragraph: use actual OOXML indent values from <w:ind>.
    // Falls back to level-based computed indent if OOXML values are absent.
    const fallbackIndent = (ilvl + 1) * INDENT_STEP;
    attrs.indentLeft = fmt.indentLeft ?? fallbackIndent;
    if (fmt.indentHanging != null) {
      attrs.indentHanging = fmt.indentHanging;
    } else {
      attrs.indentHanging = fallbackIndent;
    }
    state.contextIndentLeft = attrs.indentLeft as number;

    // ── List numbering (counter state machine) ──────────────────────────────
    const abstractNumId = numbering.numIdMap.get(numId);
    if (abstractNumId !== undefined) {
      const levels = numbering.abstractNums.get(abstractNumId);
      const levelDef = levels?.[ilvl];

      if (levelDef && levelDef.numFmt !== "none" && levelDef.lvlText !== "") {
        // Reset sub-levels when returning to a shallower ilvl.
        const prevIlvl = state.lastIlvl.get(numId) ?? -1;
        if (ilvl <= prevIlvl) {
          for (let deeper = ilvl + 1; deeper <= prevIlvl; deeper++) {
            state.counters.delete(`${numId}:${deeper}`);
          }
        }
        state.lastIlvl.set(numId, ilvl);

        // Increment or initialise this level's counter.
        const counterKey = `${numId}:${ilvl}`;
        const prev = state.counters.get(counterKey);
        const next = prev !== undefined ? prev + 1 : levelDef.start;
        state.counters.set(counterKey, next);

        // Render the level text template (e.g. "%1." → "2.", "%1.%2" → "1.3").
        const label = renderLvlText(levelDef.lvlText, numId, ilvl, state.counters, numbering);

        if (label) {
          // Check for duplicate number text baked into the paragraph runs.
          const existingText = content
            .filter(c => c.type === "text" && c.text)
            .map(c => c.text!)
            .join("")
            .trimStart();
          const hasExistingNumber = /^[\d]+[\.\)]\s|^\([a-z]+\)\s|^[ivxlcdm]+\.\s|^\d+\.\d+\s/i.test(existingText);

          if (!hasExistingNumber) {
            content.unshift({ type: "text", text: `${label} ` });
          }
        }
      }
    }
  } else {
    // Non-numbered paragraph.
    if (fmt.indentLeft != null) {
      attrs.indentLeft = fmt.indentLeft;
      if (fmt.indentHanging != null) attrs.indentHanging = fmt.indentHanging;
    } else if (state.contextIndentLeft !== null) {
      // Continuation paragraph: inherit context indent from surrounding numbered
      // clauses (e.g. body text between 4.1 and 4.2).
      const plainText = content
        .filter(c => c.type === "text" && c.text)
        .map(c => c.text!)
        .join("")
        .trim();
      if (plainText.length > 0) {
        attrs.indentLeft = state.contextIndentLeft;
      }
    }
  }

  // Note: OOXML "Heading1"–"Heading6" styles are NOT converted to Tiptap heading
  // nodes. In legal contracts, heading styles are used for numbered clause
  // formatting (bold, font size), not for visual heading hierarchy. Converting
  // them to <h1>–<h6> would give them browser/editor heading sizes (24px, 20px,
  // etc.) when they should be the same size as body text. The bold/italic
  // inheritance from parseStylesRunProps() already handles the formatting.

  return {
    type: "paragraph",
    attrs,
    ...(content.length > 0 ? { content } : {}),
  };
}

/**
 * Build a Tiptap table node from a <w:tbl>...</w:tbl> XML string.
 *
 * Parses rows (<w:tr>), cells (<w:tc>), and cell paragraphs (<w:p>).
 * Handles:
 *   - Column widths from <w:tblGrid>
 *   - Colspan from <w:gridSpan>
 *   - Rowspan from <w:vMerge> (restart / continuation)
 *   - Cell shading from <w:shd>
 *   - Cell borders from <w:tcBorders>
 *   - Header row detection from <w:tblHeader>
 */
function buildTableNode(
  tblXml: string,
  docDefaults: DocDefaults,
  numbering: NumberingData,
  relsMap: Map<string, string>,
  styleProps: StylePropsMap | undefined,
  state: NumberingState
): JSONContent {
  // ── Extract column widths from <w:tblGrid> ──────────────────────────────
  const gridMatch = tblXml.match(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/);
  const colWidths: number[] = [];
  if (gridMatch) {
    const colRegex = /<w:gridCol\s+w:w="(\d+)"/g;
    let colMatch: RegExpExecArray | null;
    while ((colMatch = colRegex.exec(gridMatch[1]!)) !== null) {
      colWidths.push(Math.round(parseInt(colMatch[1]!, 10) / 15)); // twips → px
    }
  }

  // ── Pre-scan rows and cells for vMerge (rowspan) mapping ────────────────
  //
  // OOXML encodes vertical merges with two markers:
  //   <w:vMerge w:val="restart"/> → starts a new vertical merge group
  //   <w:vMerge/>                 → continuation cell (merged into the starter)
  //
  // We pre-scan to build a map: mergeStarters[col] → { startRow, rowspan }.
  // During node construction, starter cells get the computed rowspan and
  // continuation cells are skipped entirely.
  interface VMergeInfo {
    startRow: number;
    rowspan: number;
  }

  // Collect raw row/cell XML for two-pass processing.
  const rowXmls: string[] = [];
  const trRegex = /<w:tr[ >][\s\S]*?<\/w:tr>/g;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(tblXml)) !== null) {
    rowXmls.push(trMatch[0]);
  }

  // mergeMap: key "rowIdx:gridCol" → VMergeInfo for the starter cell.
  // activeMerge: key gridCol → starter key in mergeMap (tracks the current active merge per column).
  const mergeMap = new Map<string, VMergeInfo>();
  const activeMerge = new Map<number, string>();

  for (let rowIdx = 0; rowIdx < rowXmls.length; rowIdx++) {
    const trXml = rowXmls[rowIdx]!;
    const tcRegex = /<w:tc[ >][\s\S]*?<\/w:tc>/g;
    let tcMatch: RegExpExecArray | null;
    let gridCol = 0;

    while ((tcMatch = tcRegex.exec(trXml)) !== null) {
      const tcPrMatch = tcMatch[0].match(/<w:tcPr>([\s\S]*?)<\/w:tcPr>/);
      const tcPrXml = tcPrMatch?.[1] ?? "";

      // Determine how many grid columns this cell spans.
      const gridSpanMatch = tcPrXml.match(/<w:gridSpan\s+w:val="(\d+)"/);
      const span = gridSpanMatch ? parseInt(gridSpanMatch[1]!, 10) : 1;

      const vMergeMatch = tcPrXml.match(/<w:vMerge(?:\s+w:val="([^"]*)")?/);
      if (vMergeMatch) {
        const val = vMergeMatch[1]; // "restart" or undefined (continuation)
        if (val === "restart") {
          // Start a new vertical merge group.
          const key = `${rowIdx}:${gridCol}`;
          mergeMap.set(key, { startRow: rowIdx, rowspan: 1 });
          activeMerge.set(gridCol, key);
        } else {
          // Continuation cell — increment rowspan on the starter.
          const starterKey = activeMerge.get(gridCol);
          if (starterKey) {
            const info = mergeMap.get(starterKey)!;
            info.rowspan++;
          }
        }
      } else {
        // No vMerge — end any active merge on this column.
        activeMerge.delete(gridCol);
      }

      gridCol += span;
    }
  }

  // ── Build table rows ────────────────────────────────────────────────────
  const rows: JSONContent[] = [];

  for (let rowIdx = 0; rowIdx < rowXmls.length; rowIdx++) {
    const trXml = rowXmls[rowIdx]!;

    // Detect header row from <w:tblHeader> in row properties.
    const trPrMatch = trXml.match(/<w:trPr>([\s\S]*?)<\/w:trPr>/);
    const isHeader = trPrMatch ? /<w:tblHeader/.test(trPrMatch[1] ?? "") : false;

    const cells: JSONContent[] = [];
    const tcRegex = /<w:tc[ >][\s\S]*?<\/w:tc>/g;
    let tcMatch: RegExpExecArray | null;
    let gridCol = 0;

    while ((tcMatch = tcRegex.exec(trXml)) !== null) {
      const tcXml = tcMatch[0];
      const tcPrMatch = tcXml.match(/<w:tcPr>([\s\S]*?)<\/w:tcPr>/);
      const tcPrXml = tcPrMatch?.[1] ?? "";

      // Colspan from <w:gridSpan>.
      const gridSpanMatch = tcPrXml.match(/<w:gridSpan\s+w:val="(\d+)"/);
      const colSpan = gridSpanMatch ? parseInt(gridSpanMatch[1]!, 10) : 1;

      // Check vMerge — skip continuation cells.
      const vMergeMatch = tcPrXml.match(/<w:vMerge(?:\s+w:val="([^"]*)")?/);
      const isContinuation = vMergeMatch && vMergeMatch[1] !== "restart";

      if (isContinuation) {
        gridCol += colSpan;
        continue; // skip — rowspan is set on the starter cell
      }

      // ── Build cell content (paragraphs) ──────────────────────────────
      const cellContent: JSONContent[] = [];
      const pRegex = /<w:p[ >][\s\S]*?<\/w:p>/g;
      let pMatch: RegExpExecArray | null;

      while ((pMatch = pRegex.exec(tcXml)) !== null) {
        const fmt = extractParagraphFormat(pMatch[0], relsMap, styleProps);
        const paraNode = buildParagraphNode(fmt, docDefaults, numbering, state);
        cellContent.push(paraNode);
      }

      // Tiptap schema requires at least one paragraph in every cell.
      if (cellContent.length === 0) {
        cellContent.push({ type: "paragraph" });
      }

      // ── Cell attributes ──────────────────────────────────────────────
      const cellAttrs: Record<string, unknown> = {};

      // Colspan.
      if (colSpan > 1) cellAttrs.colspan = colSpan;

      // Rowspan from pre-scanned merge map.
      const mergeKey = `${rowIdx}:${gridCol}`;
      const mergeInfo = mergeMap.get(mergeKey);
      if (mergeInfo && mergeInfo.rowspan > 1) {
        cellAttrs.rowspan = mergeInfo.rowspan;
      }

      // Column widths: build array of px widths for each grid column this cell spans.
      if (colWidths.length > 0) {
        const widths: number[] = [];
        for (let c = gridCol; c < gridCol + colSpan && c < colWidths.length; c++) {
          widths.push(colWidths[c]!);
        }
        if (widths.length > 0) cellAttrs.colwidth = widths;
      }

      // Cell shading (background color) from <w:shd>.
      const shdMatch = tcPrXml.match(/<w:shd[^>]+w:fill="([0-9A-Fa-f]{6})"/);
      if (shdMatch && shdMatch[1] !== "auto") {
        cellAttrs.background = `#${shdMatch[1]}`;
      }

      // Cell borders from <w:tcBorders>.
      const bordersMatch = tcPrXml.match(/<w:tcBorders>([\s\S]*?)<\/w:tcBorders>/);
      if (bordersMatch) {
        const borderData: Record<string, { style: string; width: number; color: string }> = {};
        const sides = ["top", "bottom", "left", "right"] as const;
        for (const side of sides) {
          const sideMatch = bordersMatch[1]!.match(
            new RegExp(`<w:${side}\\s([^>]*?)/>`)
          );
          if (sideMatch) {
            const attrs = sideMatch[1]!;
            const valMatch = attrs.match(/w:val="([^"]+)"/);
            const szMatch = attrs.match(/w:sz="(\d+)"/);
            const colorMatch = attrs.match(/w:color="([^"]+)"/);
            if (valMatch) {
              borderData[side] = {
                style: valMatch[1]!,
                width: szMatch ? parseInt(szMatch[1]!, 10) / 8 : 1, // 1/8pt → pt
                color: colorMatch?.[1] ?? "000000",
              };
            }
          }
        }
        if (Object.keys(borderData).length > 0) {
          cellAttrs.borderData = JSON.stringify(borderData);
        }
      }

      // ── Assemble cell node ───────────────────────────────────────────
      const cellNode: JSONContent = {
        type: isHeader ? "tableHeader" : "tableCell",
        content: cellContent,
        ...(Object.keys(cellAttrs).length > 0 ? { attrs: cellAttrs } : {}),
      };

      cells.push(cellNode);
      gridCol += colSpan;
    }

    if (cells.length > 0) {
      rows.push({ type: "tableRow", content: cells });
    }
  }

  return { type: "table", content: rows };
}

// ─── Comment parsing from OOXML ──────────────────────────────────────────────

/**
 * Parsed Word comment from word/comments.xml.
 * Internal type — gets enriched with anchor position data from document.xml.
 */
interface WordComment {
  id: string;      // w:id
  author: string;  // w:author
  initials: string | null; // w:initials
  date: Date | null; // w:date
  body: string;    // plain text from w:p/w:r/w:t elements
}

/**
 * Parse word/comments.xml and return a map from Word comment ID to comment data.
 */
function parseCommentsXml(xml: string): Map<string, WordComment> {
  const map = new Map<string, WordComment>();
  const commentRegex = /<w:comment\s[^>]*>[\s\S]*?<\/w:comment>/g;
  let match: RegExpExecArray | null;

  while ((match = commentRegex.exec(xml)) !== null) {
    const commentXml = match[0];

    const idMatch = commentXml.match(/w:id="([^"]+)"/);
    const authorMatch = commentXml.match(/w:author="([^"]+)"/);
    const initialsMatch = commentXml.match(/w:initials="([^"]+)"/);
    const dateMatch = commentXml.match(/w:date="([^"]+)"/);

    if (!idMatch || !authorMatch) continue;

    // Extract body text from all <w:t> elements inside the comment.
    const textParts: string[] = [];
    const textRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    let textMatch: RegExpExecArray | null;
    while ((textMatch = textRegex.exec(commentXml)) !== null) {
      textParts.push(decodeXmlEntities(textMatch[1] ?? ""));
    }

    const dateStr = dateMatch?.[1];
    const date = dateStr ? new Date(dateStr) : null;

    map.set(idMatch[1]!, {
      id: idMatch[1]!,
      author: authorMatch[1]!,
      initials: initialsMatch?.[1] ?? null,
      date: date && !isNaN(date.getTime()) ? date : null,
      body: textParts.join(""),
    });
  }

  return map;
}

/**
 * Parse word/commentsExtended.xml to find parent-child relationships.
 * Returns a map from paraId to paraIdParent (for threading).
 */
function parseCommentsExtendedXml(xml: string): Map<string, string> {
  const map = new Map<string, string>();
  const regex = /w15:paraId="([^"]+)"[^>]*w15:paraIdParent="([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    map.set(match[1]!, match[2]!);
  }
  return map;
}

/**
 * Anchor position for a single Word comment, using character offsets.
 *
 * Character offsets are computed within the paragraph's text content (the
 * concatenation of all <w:t> elements in the paragraph). This allows precise
 * mark placement by splitting Tiptap text nodes at the exact character positions,
 * regardless of how runs are segmented in the OOXML.
 */
interface CommentAnchor {
  /** 0-based index of the paragraph that contains the commentRangeStart element. */
  paraIdx: number;
  /** Character offset (0-based) within the paragraph text where the anchor starts. */
  charStart: number;
  /** Character offset (0-based) within the paragraph text where the anchor ends. */
  charEnd: number;
  /** The exact text anchored by this comment (for debugging / fallback). */
  anchoredText: string | null;
}

/**
 * Find comment range anchors in document.xml using character-offset positioning.
 *
 * Strategy:
 *   1. Parse all paragraphs and build a per-paragraph text map: for each paragraph,
 *      record the character offset of every <w:t> element relative to the paragraph start.
 *   2. For each commentRangeStart/End pair, find which paragraph contains the start,
 *      then compute the character offset within that paragraph's text where the
 *      anchor begins and ends.
 *
 * This is deterministic and handles all run segmentation patterns.
 */
function parseCommentRanges(documentXml: string): Map<string, CommentAnchor> {
  const map = new Map<string, CommentAnchor>();

  // ── Step 1: Build per-paragraph data ────────────────────────────────────
  // For each paragraph, record its XML range and all <w:t> elements with
  // their XML positions and text content.
  interface ParaInfo {
    xmlStart: number;
    xmlEnd: number;
    /** Each text segment with its XML position and cumulative char offset. */
    texts: Array<{ xmlPos: number; text: string; charStart: number }>;
    totalChars: number;
  }
  const paragraphs: ParaInfo[] = [];

  const paragraphRegex = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = paragraphRegex.exec(documentXml)) !== null) {
    const pXmlStart = pMatch.index;
    const pXmlEnd = pMatch.index + pMatch[0].length;
    const pXml = pMatch[0];

    const texts: ParaInfo["texts"] = [];
    let charOffset = 0;
    const tRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(pXml)) !== null) {
      const decoded = decodeXmlEntities(tMatch[1] ?? "");
      texts.push({
        xmlPos: pXmlStart + tMatch.index,
        text: decoded,
        charStart: charOffset,
      });
      charOffset += decoded.length;
    }

    paragraphs.push({ xmlStart: pXmlStart, xmlEnd: pXmlEnd, texts, totalChars: charOffset });
  }

  // ── Step 2: Locate comment ranges ───────────────────────────────────────
  const startRegex = /<w:commentRangeStart[^/]*w:id="([^"]+)"[^/]*\/>/g;
  const startPositions = new Map<string, number>();
  let startMatch: RegExpExecArray | null;
  while ((startMatch = startRegex.exec(documentXml)) !== null) {
    // Store the XML position of the END of the start tag (text begins after it).
    startPositions.set(startMatch[1]!, startMatch.index + startMatch[0].length);
  }

  const endRegex = /<w:commentRangeEnd[^/]*w:id="([^"]+)"[^/]*\/>/g;
  let endMatch: RegExpExecArray | null;
  while ((endMatch = endRegex.exec(documentXml)) !== null) {
    const commentId = endMatch[1]!;
    const rangeEndXml = endMatch.index;
    const rangeStartXml = startPositions.get(commentId);
    if (rangeStartXml === undefined) continue;

    // Find which paragraph contains the start marker.
    let paraIdx = -1;
    for (let i = paragraphs.length - 1; i >= 0; i--) {
      if (paragraphs[i]!.xmlStart <= rangeStartXml && rangeStartXml < paragraphs[i]!.xmlEnd) {
        paraIdx = i;
        break;
      }
    }
    if (paraIdx === -1) continue;

    const para = paragraphs[paraIdx]!;

    // Compute charStart: character offset of the first <w:t> that falls at or after
    // the commentRangeStart XML position.
    let charStart = 0;
    let charEnd = para.totalChars; // default: end of paragraph

    for (const t of para.texts) {
      if (t.xmlPos >= rangeStartXml) {
        charStart = t.charStart;
        break;
      }
      // If the text straddles the start marker, compute offset within it.
      const tXmlEnd = t.xmlPos + t.text.length + 30; // rough: tag overhead
      if (t.xmlPos < rangeStartXml && tXmlEnd > rangeStartXml) {
        charStart = t.charStart;
        break;
      }
    }

    // Compute charEnd: character offset of the last <w:t> that falls before
    // the commentRangeEnd XML position.
    for (const t of para.texts) {
      if (t.xmlPos >= rangeEndXml) {
        charEnd = t.charStart;
        break;
      }
      charEnd = t.charStart + t.text.length;
    }

    // Ensure charEnd > charStart.
    if (charEnd <= charStart) charEnd = para.totalChars;

    // Extract anchored text for debugging.
    const anchoredParts: string[] = [];
    for (const t of para.texts) {
      const tEnd = t.charStart + t.text.length;
      if (tEnd > charStart && t.charStart < charEnd) {
        const sliceStart = Math.max(0, charStart - t.charStart);
        const sliceEnd = Math.min(t.text.length, charEnd - t.charStart);
        anchoredParts.push(t.text.slice(sliceStart, sliceEnd));
      }
    }
    const anchoredText = anchoredParts.join("") || null;

    map.set(commentId, { paraIdx, charStart, charEnd, anchoredText });
  }

  return map;
}

/**
 * Inject comment marks into the Tiptap JSON content using character-offset
 * based splitting for precise anchoring.
 *
 * Strategy:
 *   1. For each comment anchor, find the paragraph's text nodes in the Tiptap JSON.
 *   2. Walk text nodes counting characters. When the character range [charStart, charEnd)
 *      overlaps a text node, split the node at the boundary and apply the commentMark
 *      to only the overlapping portion.
 *   3. This is deterministic and handles all cases: multi-word anchors, anchors that
 *      span formatting boundaries, partial-run anchors, etc.
 *
 * If charStart/charEnd are both 0 (fallback), mark the entire paragraph.
 */
function injectCommentMarks(
  json: JSONContent,
  commentRanges: Map<string, CommentAnchor>,
  wordComments: Map<string, WordComment>
): Map<string, string> {
  const markIdMap = new Map<string, string>();
  const blocks = collectBlockNodes(json);

  for (const [wordCommentId, anchor] of commentRanges) {
    const comment = wordComments.get(wordCommentId);
    if (!comment) continue;

    const block = blocks[anchor.paraIdx];
    if (!block?.content) continue;

    const anchorMarkId = randomUUID();
    markIdMap.set(wordCommentId, anchorMarkId);

    const mark = { type: "commentMark", attrs: { commentId: anchorMarkId } };

    // If charStart === charEnd (degenerate range), mark entire paragraph.
    if (anchor.charStart >= anchor.charEnd) {
      for (const inline of block.content) {
        if (inline.type === "text") {
          inline.marks = inline.marks ?? [];
          inline.marks.push(mark);
        }
      }
      continue;
    }

    // Walk text nodes and split at character boundaries.
    const newContent: JSONContent[] = [];
    let charPos = 0;

    for (const inline of block.content) {
      if (inline.type !== "text" || !inline.text) {
        newContent.push(inline);
        continue;
      }

      const nodeStart = charPos;
      const nodeEnd = charPos + inline.text.length;

      // No overlap with comment range — keep node as-is.
      if (nodeEnd <= anchor.charStart || nodeStart >= anchor.charEnd) {
        newContent.push(inline);
        charPos = nodeEnd;
        continue;
      }

      // Split into up to 3 parts: before, overlap, after.
      const overlapStart = Math.max(0, anchor.charStart - nodeStart);
      const overlapEnd = Math.min(inline.text.length, anchor.charEnd - nodeStart);

      // Part 1: text before the comment range.
      if (overlapStart > 0) {
        newContent.push({
          type: "text",
          text: inline.text.slice(0, overlapStart),
          ...(inline.marks ? { marks: [...inline.marks] } : {}),
        });
      }

      // Part 2: text within the comment range — add the comment mark.
      const markedText = inline.text.slice(overlapStart, overlapEnd);
      if (markedText) {
        const existingMarks = inline.marks ? [...inline.marks] : [];
        newContent.push({
          type: "text",
          text: markedText,
          marks: [...existingMarks, mark],
        });
      }

      // Part 3: text after the comment range.
      if (overlapEnd < inline.text.length) {
        newContent.push({
          type: "text",
          text: inline.text.slice(overlapEnd),
          ...(inline.marks ? { marks: [...inline.marks] } : {}),
        });
      }

      charPos = nodeEnd;
    }

    block.content = newContent;
  }

  return markIdMap;
}

// ─── Tracked changes parsing ─────────────────────────────────────────────────

/**
 * A tracked change extracted from OOXML w:ins or w:del elements.
 * Internal type — converted to ImportedRedline after UUID assignment.
 */
interface TrackedChange {
  type: "insert" | "delete";
  author: string;
  date: Date | null;
  text: string;
  /** 0-based paragraph index. */
  paraIdx: number;
  /** Character offset within the paragraph's text where this change starts. */
  charStart: number;
  /** Character offset within the paragraph's text where this change ends. */
  charEnd: number;
}

/**
 * Parse tracked changes (w:ins and w:del) from document.xml.
 *
 * Strategy: for each paragraph, scan for w:ins and w:del elements. These wrap
 * one or more w:r (text run) elements. We extract the text, author, and date
 * from each, and compute character offsets within the paragraph for precise
 * mark placement.
 *
 * For tracked changes, we compute character offsets in the "accepted" text
 * (insertions included as normal text, deletions excluded). This matches
 * how buildTiptapContent() renders the document: insertions are normal text
 * (to be marked), deletions are absent (to be injected).
 *
 *   - Insertions: text IS in the Tiptap output (just unmarked). We find it
 *     and apply InsertionMark.
 *   - Deletions: text is NOT in the Tiptap output. We inject it as new text
 *     nodes with DeletionMark applied.
 */
function parseTrackedChanges(documentXml: string): TrackedChange[] {
  const changes: TrackedChange[] = [];
  const paragraphRegex = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let pMatch: RegExpExecArray | null;
  let paraIdx = 0;

  while ((pMatch = paragraphRegex.exec(documentXml)) !== null) {
    // Strip SDT wrappers so <w:ins>/<w:del> inside <w:sdtContent> are exposed.
    const pXml = stripSdtWrappers(pMatch[0]);

    // Walk through the paragraph content sequentially, tracking character position
    // in the "accepted" text (insertions are normal text, deletions invisible).
    let acceptedCharPos = 0;

    // Find all w:ins, w:del, and plain w:r elements in order.
    // Use a combined regex that matches either change wrappers or plain runs.
    const elementRegex = /<w:(ins|del)\s([^>]*)>([\s\S]*?)<\/w:\1>|<w:r[ >][\s\S]*?<\/w:r>/g;
    let elMatch: RegExpExecArray | null;

    while ((elMatch = elementRegex.exec(pXml)) !== null) {
      if (elMatch[1] === "ins" || elMatch[1] === "del") {
        const changeType = elMatch[1] as "ins" | "del";
        const attrs = elMatch[2] ?? "";
        const innerXml = elMatch[3] ?? "";

        // Extract author and date.
        const authorMatch = attrs.match(/w:author="([^"]+)"/);
        const dateMatch = attrs.match(/w:date="([^"]+)"/);
        const author = authorMatch?.[1] ?? "Unknown";
        const dateStr = dateMatch?.[1];
        const date = dateStr ? new Date(dateStr) : null;

        // Extract text from runs inside the change element.
        // Insertions use <w:t>, deletions use <w:delText>.
        const textParts: string[] = [];
        const tRegex = /<w:(?:t|delText)[^>]*>([^<]*)<\/w:(?:t|delText)>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(innerXml)) !== null) {
          textParts.push(decodeXmlEntities(tMatch[1] ?? ""));
        }
        const text = textParts.join("");
        if (!text) continue;

        if (changeType === "ins") {
          // Insertion: text is in the accepted flow at the current position.
          changes.push({
            type: "insert",
            author,
            date: date && !isNaN(date.getTime()) ? date : null,
            text,
            paraIdx,
            charStart: acceptedCharPos,
            charEnd: acceptedCharPos + text.length,
          });
          // Insertion text IS in the accepted flow.
          acceptedCharPos += text.length;
        } else {
          // Deletion: text is NOT in the accepted flow. Record the position
          // where it should be injected.
          changes.push({
            type: "delete",
            author,
            date: date && !isNaN(date.getTime()) ? date : null,
            text,
            paraIdx,
            charStart: acceptedCharPos,
            charEnd: acceptedCharPos, // zero-width in the accepted flow
          });
          // Deletion text is NOT in the accepted flow — don't advance.
        }
      } else {
        // Plain run — extract text and advance the accepted position.
        const textParts: string[] = [];
        const tRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(elMatch[0])) !== null) {
          textParts.push(decodeXmlEntities(tMatch[1] ?? ""));
        }
        acceptedCharPos += textParts.join("").length;
      }
    }

    paraIdx++;
  }

  return changes;
}

/**
 * Inject tracked change marks (InsertionMark / DeletionMark) into Tiptap JSON.
 *
 * Insertions: find the text at [charStart, charEnd) in the paragraph and wrap
 * it with an insertionMark.
 *
 * Deletions: inject new text nodes with deletionMark at the specified position.
 * These text nodes contain the deleted text (absent from the accepted flow).
 *
 * Returns the ImportedRedline[] array for database insertion.
 */
function injectTrackedChanges(
  json: JSONContent,
  changes: TrackedChange[]
): ImportedRedline[] {
  const blocks = collectBlockNodes(json);
  const redlines: ImportedRedline[] = [];

  // Group changes by paragraph index, process in reverse character order
  // so that earlier insertions don't shift the offsets of later ones.
  const byPara = new Map<number, TrackedChange[]>();
  for (const change of changes) {
    const list = byPara.get(change.paraIdx) ?? [];
    list.push(change);
    byPara.set(change.paraIdx, list);
  }

  for (const [paraIdx, paraChanges] of byPara) {
    const block = blocks[paraIdx];
    if (!block?.content) continue;

    // Compute the offset introduced by the numbering prefix (e.g. "8.7 ").
    // buildParagraphNode() prepends a text node like "8.7 " for numbered
    // paragraphs, but parseTrackedChanges() computes character offsets from
    // the OOXML text which doesn't include this prefix. We need to shift
    // all charStart/charEnd values by the prefix length.
    let labelOffset = 0;
    if (block.content.length > 0) {
      const firstNode = block.content[0]!;
      if (firstNode.type === "text" && firstNode.text) {
        const match = firstNode.text.match(/^[\d]+[\.\)]+\s|^\([a-z]+\)\s|^[ivxlcdm]+\.\s|^\d+\.\d+[\.\s]/i);
        if (match) {
          labelOffset = match[0].length;
        }
      }
    }

    // Sort changes by charStart descending so we process from end to start.
    // This ensures offset stability when we split/inject nodes.
    const sorted = [...paraChanges].sort((a, b) => b.charStart - a.charStart).map(c => ({
      ...c,
      charStart: c.charStart + labelOffset,
      charEnd: c.charEnd + labelOffset,
    }));

    for (const change of sorted) {
      const redlineId = randomUUID();
      redlines.push({
        redlineId,
        changeType: change.type,
        authorName: change.author,
        createdAt: change.date,
        text: change.text,
        paraIdx: change.paraIdx,
      });

      if (change.type === "insert") {
        // Wrap existing text at [charStart, charEnd) with insertionMark.
        const markAttrs = { redlineId, authorName: change.author };
        const mark = { type: "insertionMark", attrs: markAttrs };

        const newContent: JSONContent[] = [];
        let charPos = 0;

        for (const inline of block.content) {
          if (inline.type !== "text" || !inline.text) {
            newContent.push(inline);
            continue;
          }

          const nodeStart = charPos;
          const nodeEnd = charPos + inline.text.length;

          if (nodeEnd <= change.charStart || nodeStart >= change.charEnd) {
            newContent.push(inline);
            charPos = nodeEnd;
            continue;
          }

          const overlapStart = Math.max(0, change.charStart - nodeStart);
          const overlapEnd = Math.min(inline.text.length, change.charEnd - nodeStart);

          if (overlapStart > 0) {
            newContent.push({
              type: "text",
              text: inline.text.slice(0, overlapStart),
              ...(inline.marks ? { marks: [...inline.marks] } : {}),
            });
          }

          const markedText = inline.text.slice(overlapStart, overlapEnd);
          if (markedText) {
            const existingMarks = inline.marks ? [...inline.marks] : [];
            newContent.push({
              type: "text",
              text: markedText,
              marks: [...existingMarks, mark],
            });
          }

          if (overlapEnd < inline.text.length) {
            newContent.push({
              type: "text",
              text: inline.text.slice(overlapEnd),
              ...(inline.marks ? { marks: [...inline.marks] } : {}),
            });
          }

          charPos = nodeEnd;
        }
        block.content = newContent;
      } else {
        // Deletion: inject new text node at charStart with deletionMark.
        const markAttrs = { redlineId, authorName: change.author };
        const mark = { type: "deletionMark", attrs: markAttrs };
        const deletedNode: JSONContent = {
          type: "text",
          text: change.text,
          marks: [mark],
        };

        // Find the position in the content array to insert at.
        const newContent: JSONContent[] = [];
        let charPos = 0;
        let inserted = false;

        for (const inline of block.content) {
          if (inline.type !== "text" || !inline.text) {
            newContent.push(inline);
            continue;
          }

          const nodeStart = charPos;
          const nodeEnd = charPos + inline.text.length;

          // Insert the deletion node at the correct character position.
          if (!inserted && change.charStart >= nodeStart && change.charStart <= nodeEnd) {
            const splitAt = change.charStart - nodeStart;

            if (splitAt > 0) {
              newContent.push({
                type: "text",
                text: inline.text.slice(0, splitAt),
                ...(inline.marks ? { marks: [...inline.marks] } : {}),
              });
            }

            newContent.push(deletedNode);
            inserted = true;

            if (splitAt < inline.text.length) {
              newContent.push({
                type: "text",
                text: inline.text.slice(splitAt),
                ...(inline.marks ? { marks: [...inline.marks] } : {}),
              });
            }

            charPos = nodeEnd;
            continue;
          }

          newContent.push(inline);
          charPos = nodeEnd;
        }

        // If not inserted yet (e.g., deletion at end of paragraph), append.
        if (!inserted) {
          newContent.push(deletedNode);
        }

        block.content = newContent;
      }
    }
  }

  return redlines;
}

// ─── DocxImporter ─────────────────────────────────────────────────────────────

export class DocxImporter {
  /**
   * Import a .docx file from a Node.js Buffer and return a Tiptap JSON
   * document and extracted metadata.
   *
   * @param buffer - Raw .docx file bytes (received from multipart upload).
   * @returns ImportResult with content (Tiptap JSON) and metadata.
   * @throws Error if the file cannot be parsed as a .docx.
   */
  async import(buffer: Buffer): Promise<ImportResult> {
    // ── Extract OOXML files from the ZIP archive ────────────────────────────
    let coreXml: string | null = null;
    let documentXml: string | null = null;
    let stylesXml: string | null = null;
    let commentsXml: string | null = null;
    let commentsExtXml: string | null = null;
    let relsXml: string | null = null;
    let numberingXml: string | null = null;

    try {
      const zip = await JSZip.loadAsync(buffer);

      const coreFile = zip.file("docProps/core.xml");
      if (coreFile) coreXml = await coreFile.async("string");

      const documentFile = zip.file("word/document.xml");
      if (documentFile) documentXml = await documentFile.async("string");

      const stylesFile = zip.file("word/styles.xml");
      if (stylesFile) stylesXml = await stylesFile.async("string");

      const commentsFile = zip.file("word/comments.xml");
      if (commentsFile) commentsXml = await commentsFile.async("string");

      const commentsExtFile = zip.file("word/commentsExtended.xml");
      if (commentsExtFile) commentsExtXml = await commentsExtFile.async("string");

      const relsFile = zip.file("word/_rels/document.xml.rels");
      if (relsFile) relsXml = await relsFile.async("string");

      const numberingFile = zip.file("word/numbering.xml");
      if (numberingFile) numberingXml = await numberingFile.async("string");
    } catch {
      // Zip extraction failed — the buffer may not be a valid .docx.
    }

    // ── Parse OOXML data ────────────────────────────────────────────────────
    const metadata = coreXml ? parseCoreXml(coreXml) : emptyMetadata();
    const docDefaults = stylesXml ? parseStylesXml(stylesXml) : emptyDocDefaults();
    const pageSetup = documentXml ? parsePageSetup(documentXml) : null;
    const numbering = numberingXml
      ? parseNumberingXml(numberingXml)
      : { abstractNums: new Map<number, LevelDef[]>(), numIdMap: new Map<number, number>() };
    const relsMap = relsXml ? parseRels(relsXml) : new Map<string, string>();

    // ── Extract dominant font ────────────────────────────────────────────────
    const docDefaultFont =
      stylesXml && documentXml
        ? extractDominantFont(stylesXml, documentXml)
        : null;

    // ── Extract body XML for paragraph-index-sensitive operations ──────────
    // parseCommentRanges() and parseTrackedChanges() compute paragraph indices
    // by matching <w:p> elements. These indices must align with
    // collectBlockNodes(), which only sees paragraphs produced by
    // buildTiptapContent() (body-only). Using the full documentXml would
    // include header/footer paragraphs and shift all indices.
    let bodyXml: string | null = null;
    if (documentXml) {
      const bodyMatch = documentXml.match(/<w:body[^>]*>([\s\S]*)<\/w:body>/);
      bodyXml = bodyMatch?.[1] ?? documentXml;
    }

    // ── Parse comments ──────────────────────────────────────────────────────
    const wordComments = commentsXml
      ? parseCommentsXml(commentsXml)
      : new Map<string, WordComment>();
    const commentRanges = bodyXml
      ? parseCommentRanges(bodyXml)
      : new Map<string, CommentAnchor>();
    const commentParenting = commentsExtXml
      ? parseCommentsExtendedXml(commentsExtXml)
      : new Map<string, string>();

    // ── Parse style run properties (bold, italic from named styles) ────────
    const styleProps = stylesXml ? parseStylesRunProps(stylesXml) : new Map();

    // ── Build Tiptap JSON directly from OOXML ───────────────────────────────
    const content = documentXml
      ? buildTiptapContent(documentXml, docDefaults, numbering, relsMap, styleProps)
      : { type: "doc" as const, content: [{ type: "page" as const, content: [] as JSONContent[] }] };

    // ── Post-process: inject comment marks ──────────────────────────────────
    const markIdMap = injectCommentMarks(content, commentRanges, wordComments);

    // ── Post-process: inject tracked changes (redlines) ─────────────────────
    const trackedChanges = bodyXml ? parseTrackedChanges(bodyXml) : [];
    const importedRedlines = injectTrackedChanges(content, trackedChanges);

    // ── Build ImportedComment array ─────────────────────────────────────────
    const importedComments: ImportedComment[] = [];
    for (const [wordId, comment] of wordComments) {
      const anchorMarkId = markIdMap.get(wordId);
      if (!anchorMarkId) continue;

      let parentWordCommentId: string | null = null;
      for (const [paraId, parentParaId] of commentParenting) {
        void paraId;
        void parentParaId;
      }

      importedComments.push({
        anchorMarkId,
        authorName: comment.author,
        authorInitials: comment.initials,
        createdAt: comment.date,
        body: comment.body,
        wordCommentId: wordId,
        parentWordCommentId,
      });
    }

    const uniqueAuthors = new Set<string>();
    for (const redline of importedRedlines) {
      if (redline.authorName?.trim()) uniqueAuthors.add(redline.authorName.trim());
    }
    for (const comment of importedComments) {
      if (comment.authorName?.trim()) uniqueAuthors.add(comment.authorName.trim());
    }

    return {
      content,
      metadata,
      comments: importedComments,
      redlines: importedRedlines,
      pageSetup,
      docDefaultFont,
      authors: Array.from(uniqueAuthors),
    };
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function emptyMetadata(): DocxMetadata {
  return {
    author: null,
    lastModifiedBy: null,
    createdAt: null,
    modifiedAt: null,
  };
}

function emptyDocDefaults(): DocDefaults {
  return { fontSize: null, lineHeight: null, textAlign: null, spacingBefore: null, spacingAfter: null };
}
