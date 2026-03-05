/**
 * DocxImporter — server-only utility for importing .docx files into Pact.
 *
 * ── Architecture: two-pass conversion ────────────────────────────────────────
 *
 * Pass 1: OOXML extraction (via JSZip + lightweight regex parsing)
 *   - docProps/core.xml  → DocxMetadata (author, dates)
 *   - word/document.xml  → per-paragraph formatting map
 *                          (alignment, font size, line height, spacing)
 *
 * Pass 2: Content conversion (via mammoth)
 *   - word/document.xml  → semantic HTML (headings, paragraphs, lists,
 *                          bold, italic, underline via custom styleMap)
 *   → generateJSON       → Tiptap JSON document node
 *
 * Post-process: walk Tiptap JSON paragraph/heading nodes in order and inject
 *   OOXML formatting attrs (textAlign, lineHeight, spacingBefore, spacingAfter,
 *   fontSize) by positional index. The index approach works because mammoth
 *   preserves paragraph order exactly.
 *
 * ── Return type ──────────────────────────────────────────────────────────────
 *
 *   ImportResult {
 *     content  : JSONContent    — Tiptap JSON, ready for editor.commands.setContent()
 *     metadata : DocxMetadata   — author, dates extracted from docProps/core.xml
 *   }
 *
 * ── Future phases (Phase 2) ───────────────────────────────────────────────────
 * This file is the extension point for richer OOXML ingestion:
 *
 *   Phase 2A — Comment ingestion (word/comments.xml):
 *     Extract comment threads with authors, creation dates, and resolved state.
 *     Map comment references in document.xml (w:commentReference) to text anchors.
 *     Return CommentThread[] in ImportResult for insertion into the `comments` table.
 *     Wire with existing comment anchor mark system (Phase 2 editor feature).
 *
 *   Phase 2B — Track changes (word/document.xml revisions):
 *     Parse <w:ins> (insertions) and <w:del> (deletions) elements inline in
 *     the document body. Each carries w:author and w:date attributes.
 *     Map to @manuscripts/track-changes-plugin marks in the Tiptap document.
 *     Return TrackChange[] in ImportResult for the `redlines` table.
 *
 *   Phase 2C — Revision history:
 *     Parse word/revisions/ or docProps/app.xml for version metadata.
 *     Create Pact snapshots for each revision point.
 *
 *   Phase 2D — Per-run font sizes and font families:
 *     Currently this file extracts paragraph-level font size (dominant size).
 *     Phase 2D will extract per-run <w:sz> and <w:rFonts> for inline
 *     FontSize and FontFamily marks on text runs within paragraphs.
 *
 * ── Paragraph index matching ──────────────────────────────────────────────────
 * mammoth preserves the order of <w:p> elements exactly. Our OOXML parser
 * also iterates <w:p> elements in order. So paragraph[i] in OOXML corresponds
 * to paragraph[i] in the Tiptap JSON output. We apply formatting by index.
 *
 * Edge cases where the index can drift:
 *   - Tables: <w:tc> cells contain <w:p> elements. mammoth typically renders
 *     table cells as separate paragraphs too, so the index stays aligned.
 *     We guard with `if (fmtMap.size > 0)` before injecting.
 *   - Textboxes (w:txbxContent): mammoth skips these; our regex also skips
 *     them because we only match top-level <w:p> patterns. Index stays aligned.
 *   - Empty paragraphs: both mammoth and our regex count them. No drift.
 *
 * If counts diverge (e.g. complex tables), we silently apply formatting only
 * to paragraphs where we have a match and skip the rest — no crash.
 */

import { randomUUID } from "crypto";
import mammoth from "mammoth";
import { generateJSON } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import type { JSONContent } from "@tiptap/react";
import JSZip from "jszip";
import { Page } from "@/components/editor/extensions/Page";
import { ParagraphFormatting } from "@/components/editor/extensions/ParagraphFormatting";
import { FontSize } from "@/components/editor/extensions/FontSize";
import { FontFamily } from "@/components/editor/extensions/FontFamily";
import { CommentMark } from "@/components/editor/extensions/CommentMark";
import { InsertionMark } from "@/components/editor/extensions/InsertionMark";
import { DeletionMark } from "@/components/editor/extensions/DeletionMark";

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
   * Per-run font data extracted from <w:rFonts w:ascii="..."/> in each <w:r>.
   * Each entry is { text, fontFamily } where text is from <w:t> and fontFamily
   * from the run's rPr. null fontFamily means use paragraph/document default.
   */
  runs: Array<{ text: string; fontFamily: string | null }>;
  /**
   * Plain text content of the paragraph — concatenated text from all <w:t> elements.
   * Used for text-fingerprint matching between OOXML paragraphs and Tiptap blocks
   * (since mammoth may drop paragraphs, causing index drift).
   */
  plainText: string;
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
 * instead of the editor's own CSS defaults (16px, 1.75 line-height, left-align).
 */
interface DocDefaults {
  /** Default font-size CSS string, e.g. "12pt". */
  fontSize: string | null;
  /** Default CSS line-height string, e.g. "1.15". */
  lineHeight: string | null;
  /** Default text alignment. */
  textAlign: "left" | "center" | "right" | "justify" | null;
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
  return match?.[1]?.trim() || null;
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
 * per-paragraph overrides. We use them as fallback values in injectFormatting
 * so that paragraphs without explicit attrs still reflect the source document's
 * base typography (e.g. 12pt Times New Roman at 1.15 line-height) rather than
 * the editor's CSS defaults (16px Lora at 1.75 line-height).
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

  return { fontSize, lineHeight, textAlign };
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
 * Parse word/document.xml and return a Map from paragraph index (0-based)
 * to its ParagraphFormat.
 *
 * Parsing strategy: split on </w:p> to extract individual paragraph XML
 * strings, then use regex to extract the pPr (paragraph properties) block
 * from each. This avoids a full DOM parser dependency while being accurate
 * enough for the specific OOXML patterns we care about.
 *
 * We use a non-greedy regex `<w:p[ >][\s\S]*?</w:p>` to match paragraphs.
 * This includes paragraphs inside table cells (w:tc), which is correct —
 * mammoth renders table cell paragraphs in the output too, so the index
 * mapping stays aligned.
 */
function parseDocumentXml(xml: string): Map<number, ParagraphFormat> {
  const map = new Map<number, ParagraphFormat>();

  // Match individual paragraph elements in document order.
  // The pattern handles self-closing attributes and multi-line content.
  const paragraphRegex = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = paragraphRegex.exec(xml)) !== null) {
    const pXml = match[0];
    const fmt = extractParagraphFormat(pXml);
    map.set(idx, fmt);
    idx++;
  }

  return map;
}

/**
 * Extract ParagraphFormat from a single <w:p>...</w:p> XML string.
 */
function extractParagraphFormat(pXml: string): ParagraphFormat {
  // Extract the paragraph properties block <w:pPr>...</w:pPr>.
  const pPrMatch = pXml.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/);
  const pPrXml = pPrMatch?.[1] ?? "";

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
    ? pXml.match(/<w:rPr>[\s\S]*?<w:sz[^/]*w:val="(\d+)"/)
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

  // ── Per-run font extraction ──────────────────────────────────────────────
  // Extract text and font-family from each <w:r> (text run) in the paragraph.
  // This enables per-run font fidelity on import.
  const runs: Array<{ text: string; fontFamily: string | null }> = [];
  const runRegex = /<w:r[ >][\s\S]*?<\/w:r>/g;
  let runMatch: RegExpExecArray | null;
  while ((runMatch = runRegex.exec(pXml)) !== null) {
    const runXml = runMatch[0];
    // Extract text from all <w:t> elements in this run.
    const textParts: string[] = [];
    const tRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(runXml)) !== null) {
      textParts.push(tMatch[1] ?? "");
    }
    const text = textParts.join("");
    if (!text) continue;

    // Extract font family from run properties <w:rPr><w:rFonts w:ascii="..."/>
    const rPrMatch = runXml.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
    const rPrXml = rPrMatch?.[1] ?? "";
    const fontMatch = rPrXml.match(/w:ascii="([^"]+)"/);
    let fontFamily: string | null = fontMatch?.[1] ?? null;
    // Skip theme-relative references ("+mj-lt", "+mn-lt").
    if (fontFamily?.startsWith("+")) fontFamily = null;

    runs.push({ text, fontFamily });
  }

  // ── Plain text (for text-fingerprint matching) ────────────────────────────
  const plainText = runs.map((r) => r.text).join("");

  return {
    textAlign, lineHeight, spacingBefore, spacingAfter, fontSize,
    indentLeft: indLeft, indentHanging: indHanging,
    numId, ilvl, runs, plainText,
  };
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

/**
 * Inject OOXML paragraph formatting and list numbers into the Tiptap JSON.
 * Mutates the JSON in place. Processes block nodes in document order so the
 * list counter state machine can track and increment correctly.
 *
 * ── Text-fingerprint matching ────────────────────────────────────────────
 * mammoth may drop paragraphs (empty ones, textbox content, etc.), causing
 * the OOXML paragraph index to drift from the Tiptap block index. A pure
 * index-based approach (block[i] ← ooxml[i]) produces wrong formatting.
 *
 * Instead, we match by text: for each Tiptap block, scan forward through
 * the OOXML paragraph list to find the first paragraph whose plainText
 * matches the block's text content. This tolerates dropped paragraphs.
 *
 * Formatting priority (highest wins):
 *   1. Explicit per-paragraph OOXML value (fmt.xxx !== null)
 *   2. Document default from styles.xml docDefaults (docDefaults.xxx !== null)
 *   3. Editor CSS baseline (not set here — handled by globals.css)
 *
 * ── Continuation paragraphs ──────────────────────────────────────────────
 * Non-numbered paragraphs between numbered paragraphs at the same indent
 * level inherit the context indent. This handles "body text under clause 4.2"
 * patterns common in legal contracts.
 *
 * ── Duplicate number detection ───────────────────────────────────────────
 * Some documents have number text baked into the paragraph runs (not auto-
 * generated by numbering.xml). mammoth outputs this text, and our engine
 * would prepend another number on top. We detect this by checking if the
 * block's existing text already starts with a number-like pattern and skip
 * prepending when it does.
 *
 * List numbering:
 *   Paragraphs with a numId/ilvl pair get a computed number text prepended
 *   as the first child text node (e.g. "1. ", "1.1 ", "(a) "). Counter state
 *   is maintained per (numId, ilvl); deeper levels are reset when a shallower
 *   level is encountered (e.g. "1.1" resets when we next encounter "2.").
 */
function injectFormatting(
  json: JSONContent,
  fmtMap: Map<number, ParagraphFormat>,
  docDefaults: DocDefaults,
  numbering: NumberingData
): void {
  const blocks = collectBlockNodes(json);

  // ── Build text-fingerprint matching ────────────────────────────────────
  // Create ordered list of OOXML paragraphs with their text fingerprints.
  const ooxmlEntries = [...fmtMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([oIdx, fmt]) => ({ oIdx, fmt, text: fmt.plainText.trim() }));

  // Match each Tiptap block to an OOXML paragraph by forward-scanning text.
  // This handles paragraph count drift (mammoth drops/merges paragraphs).
  const blockFmts: Array<ParagraphFormat | null> = [];
  let scanPos = 0;

  for (const block of blocks) {
    const blockText = extractBlockText(block).trim();

    if (!blockText) {
      blockFmts.push(null);
      continue;
    }

    // Use first 40 chars as fingerprint for matching.
    const fingerprint = blockText.slice(0, 40);
    let matched: ParagraphFormat | null = null;

    // Scan forward from current position (handles order preservation).
    for (let j = scanPos; j < ooxmlEntries.length; j++) {
      const entry = ooxmlEntries[j]!;
      if (!entry.text) continue;
      const oFingerprint = entry.text.slice(0, 40);

      if (fingerprint === oFingerprint || fingerprint.startsWith(oFingerprint) || oFingerprint.startsWith(fingerprint)) {
        matched = entry.fmt;
        scanPos = j + 1;
        break;
      }
    }

    blockFmts.push(matched);
  }

  // Counter state: key "numId:ilvl" → current counter value.
  // Initialised lazily per numId/ilvl pair on first encounter.
  const counters = new Map<string, number>();
  // Track the deepest ilvl seen per numId so we know when to reset sub-levels.
  const lastIlvl = new Map<number, number>();

  // Track the "context" indent level for continuation paragraphs.
  // When a non-numbered paragraph sits between numbered ones, it should
  // inherit the surrounding indent level.
  let contextIndentLeft: number | null = null;

  blocks.forEach((block, idx) => {
    const fmt = blockFmts[idx] ?? null;

    block.attrs = block.attrs ?? {};

    // Per-paragraph explicit value → docDefault fallback → leave null (CSS wins).
    block.attrs.textAlign =
      fmt?.textAlign ?? docDefaults.textAlign ?? block.attrs.textAlign ?? null;

    // Line height: apply a minimum floor so imported docs never look cramped.
    // OOXML 1.15 (common in legal docs) is too tight in browser rendering.
    // Floor of 1.3 preserves relative differences while ensuring readability.
    const rawLineHeight =
      fmt?.lineHeight ?? docDefaults.lineHeight ?? block.attrs.lineHeight ?? null;
    if (rawLineHeight !== null) {
      const numericLh = parseFloat(rawLineHeight);
      block.attrs.lineHeight = isNaN(numericLh)
        ? rawLineHeight
        : String(Math.max(numericLh, 1.3));
    }

    block.attrs.fontSize =
      fmt?.fontSize ?? docDefaults.fontSize ?? block.attrs.fontSize ?? null;

    // Spacing: apply smart minimum floors so paragraphs always have breathing room.
    // OOXML spacingAfter=0 (common in legal docs) produces wall-of-text rendering.
    // Floor of 4px ensures minimal visual separation between paragraphs.
    if (fmt?.spacingBefore != null) {
      block.attrs.spacingBefore = Math.max(fmt.spacingBefore, 2);
    }
    if (fmt?.spacingAfter != null) {
      block.attrs.spacingAfter = Math.max(fmt.spacingAfter, 4);
    }

    // ── List numbering data (needed by indentation below) ──────────────────
    const { numId, ilvl } = fmt ?? { numId: null, ilvl: null };

    // Indentation: use level-based indentation for numbered paragraphs.
    // Raw OOXML twips produce nearly identical pixel values across indent levels
    // (e.g., ilvl=0 → 48px, ilvl=1 → 43px — only 5px difference). Instead, we
    // compute indent as (ilvl + 1) × INDENT_STEP to guarantee visual hierarchy.
    // Non-numbered paragraphs keep their OOXML indent if explicit.
    const INDENT_STEP = 36; // px per indent level
    if (numId !== null && ilvl !== null) {
      // Numbered paragraph: level-based indent with hanging indent for the label.
      // ilvl=0 → 36px, ilvl=1 → 72px, ilvl=2 → 108px, etc.
      block.attrs.indentLeft = (ilvl + 1) * INDENT_STEP;
      // Hanging indent: the full indent step creates the standard legal document
      // layout where the number sits at the left margin and body text wraps at
      // the indent position. This avoids the jarring "sudden indent on line 2".
      block.attrs.indentHanging = (ilvl + 1) * INDENT_STEP;

      // Update context indent for continuation paragraphs.
      contextIndentLeft = (ilvl + 1) * INDENT_STEP;
    } else {
      // Non-numbered paragraph: use OOXML indent if explicit.
      if (fmt?.indentLeft != null) {
        block.attrs.indentLeft = fmt.indentLeft;
        if (fmt.indentHanging != null) block.attrs.indentHanging = fmt.indentHanging;
      } else if (contextIndentLeft !== null) {
        // Continuation paragraph: no explicit indent, but sits within a numbered
        // context. Apply the context indent so it aligns with the body text of
        // surrounding numbered clauses (e.g. body text between 4.1 and 4.2).
        // Only apply if the block has actual text content (skip empty paragraphs).
        const blockText = extractBlockText(block).trim();
        if (blockText.length > 0) {
          block.attrs.indentLeft = contextIndentLeft;
        }
      }
    }

    // Reset context indent when we hit a non-indented numbered paragraph at ilvl=0
    // or a paragraph that's clearly a new top-level section.
    if (numId !== null && ilvl === 0) {
      contextIndentLeft = INDENT_STEP; // ilvl=0 context
    }

    // ── List numbering ───────────────────────────────────────────────────────
    let didPrependNumber = false;
    if (numId !== null && ilvl !== null) {
      const abstractNumId = numbering.numIdMap.get(numId);
      if (abstractNumId !== undefined) {
        const levels = numbering.abstractNums.get(abstractNumId);
        const levelDef = levels?.[ilvl];

        if (levelDef && levelDef.numFmt !== "none" && levelDef.lvlText !== "") {
          // Reset sub-levels when returning to a shallower ilvl.
          const prevIlvl = lastIlvl.get(numId) ?? -1;
          if (ilvl <= prevIlvl) {
            // Clear all counters for deeper levels on this numId.
            for (let deeper = ilvl + 1; deeper <= prevIlvl; deeper++) {
              counters.delete(`${numId}:${deeper}`);
            }
          }
          lastIlvl.set(numId, ilvl);

          // Increment or initialise this level's counter.
          const counterKey = `${numId}:${ilvl}`;
          const prev = counters.get(counterKey);
          const next = prev !== undefined ? prev + 1 : levelDef.start;
          counters.set(counterKey, next);

          // Render the level text template (e.g. "%1." → "2.", "%1.%2" → "1.3").
          const label = renderLvlText(
            levelDef.lvlText, numId, ilvl, counters, numbering
          );

          if (label) {
            // Check if mammoth already included a number prefix in the text.
            // If the existing text starts with a number pattern (e.g. "5.21 ",
            // "2.2 ", "(a) "), skip prepending to avoid duplicates like "1. 5.21".
            const existingText = extractBlockText(block).trimStart();
            const hasExistingNumber = /^[\d]+[\.\)]\s|^\([a-z]+\)\s|^[ivxlcdm]+\.\s|^\d+\.\d+\s/i.test(existingText);

            if (!hasExistingNumber) {
              // Prepend the number as a plain text node at the start of the paragraph.
              // A trailing space separates the number from the clause body text.
              const numberNode: JSONContent = { type: "text", text: `${label} ` };
              block.content = [numberNode, ...(block.content ?? [])];
              didPrependNumber = true;
            }
          }
        }
      }
    }

    // ── Per-run font injection ────────────────────────────────────────────────
    // Apply fontFamily marks from OOXML per-run data. We walk the Tiptap text
    // nodes and the OOXML runs in parallel using character offsets. When a run
    // has a fontFamily that differs from the document default, we add a textStyle
    // mark with fontFamily to the corresponding text node(s).
    if (fmt?.runs && fmt.runs.length > 0 && block.content) {
      // Build a character→font map from the OOXML runs.
      const charFonts: Array<{ start: number; end: number; fontFamily: string }> = [];
      let charOffset = 0;
      for (const run of fmt.runs) {
        if (run.fontFamily) {
          charFonts.push({
            start: charOffset,
            end: charOffset + run.text.length,
            fontFamily: run.fontFamily,
          });
        }
        charOffset += run.text.length;
      }

      // Apply font marks to Tiptap text nodes using character offsets.
      if (charFonts.length > 0) {
        let tiptapOffset = 0;
        // Skip the prepended number node if we added one.
        const startIdx = didPrependNumber ? 1 : 0;
        for (let i = startIdx; i < block.content.length; i++) {
          const inline = block.content[i]!;
          if (inline.type !== "text" || !inline.text) continue;

          const nodeStart = tiptapOffset;
          const nodeEnd = tiptapOffset + inline.text.length;

          // Find the dominant font for this text node's character range.
          const overlapping = charFonts.filter(
            (cf) => cf.start < nodeEnd && cf.end > nodeStart
          );
          if (overlapping.length > 0) {
            // Use the font that covers the most characters in this node.
            const best = overlapping.reduce((a, b) => {
              const aOverlap = Math.min(a.end, nodeEnd) - Math.max(a.start, nodeStart);
              const bOverlap = Math.min(b.end, nodeEnd) - Math.max(b.start, nodeStart);
              return bOverlap > aOverlap ? b : a;
            });
            inline.marks = inline.marks ?? [];
            // Check if there's already a textStyle mark to extend.
            const existingTextStyle = inline.marks.find(
              (m: JSONContent) => m.type === "textStyle"
            );
            if (existingTextStyle) {
              existingTextStyle.attrs = existingTextStyle.attrs ?? {};
              existingTextStyle.attrs.fontFamily = best.fontFamily;
            } else {
              inline.marks.push({
                type: "textStyle",
                attrs: { fontFamily: best.fontFamily },
              });
            }
          }
          tiptapOffset = nodeEnd;
        }
      }
    }
  });
}

/**
 * Extract plain text from a Tiptap block node by concatenating all text children.
 * Used for text-fingerprint matching between OOXML and Tiptap paragraphs.
 */
function extractBlockText(block: JSONContent): string {
  if (!block.content) return "";
  return block.content
    .filter((c) => c.type === "text" && c.text)
    .map((c) => c.text!)
    .join("");
}

// ─── mammoth configuration ────────────────────────────────────────────────────

/**
 * mammoth style map entries that extend the default conversion.
 *
 * "u => u"     — preserve Word underline as <u>. mammoth strips underline by
 *                default (HTML underline is often confused with links). For
 *                contracts, underline is semantic: it marks defined terms.
 *
 * "strike => s" — preserve strikethrough as <s>.
 *
 * "b => strong" — already the mammoth default; listed explicitly for clarity.
 * "i => em"     — already the mammoth default.
 *
 * Color handling: mammoth preserves <span style="color:..."> when it encounters
 * Word colour runs. No custom style map entry needed for this.
 *
 * Note: font sizes and alignments are NOT handled through mammoth style maps.
 * We extract those directly from the OOXML XML in Pass 1 and inject them
 * via injectFormatting() after generateJSON().
 */
const MAMMOTH_STYLE_MAP = [
  "u => u",
  "strike => s",
  // ── Heading style demotion ────────────────────────────────────────────────
  // Legal contracts frequently apply Word "Heading" named styles to numbered
  // list paragraphs (e.g. all of "Section 1.", "1.1 This agreement…" using
  // Heading1 style). mammoth's default maps heading styles to <h1>–<h6>, which
  // the editor renders at 24px/20px/18px — far too large for contract body text.
  //
  // We demote all heading styles to <p>:
  //   - Visual hierarchy is preserved through bold run properties (mammoth keeps
  //     <strong>) and OOXML indentation injected in injectFormatting().
  //   - Documents with genuine headings (specifications, proposals) will also
  //     produce <p> elements, which is acceptable — Pact is a contract editor
  //     where the numbered-clause structure is the primary document model.
  //
  // Future: if users need semantic heading structure, we can detect non-numbered
  // Heading paragraphs (no <w:numPr>) and restore them in a later pass.
  "p[style-name='heading 1'] => p:fresh",
  "p[style-name='heading 2'] => p:fresh",
  "p[style-name='heading 3'] => p:fresh",
  "p[style-name='heading 4'] => p:fresh",
  "p[style-name='heading 5'] => p:fresh",
  "p[style-name='heading 6'] => p:fresh",
];

// ─── Extensions for generateJSON ─────────────────────────────────────────────

/**
 * The same Tiptap extensions used in ContractEditor, minus collaboration-only
 * extensions (Collaboration, Placeholder) which don't affect HTML→JSON parsing.
 *
 * IMPORTANT: this list must stay in sync with ContractEditor's extensions array.
 * When an extension is added to the editor, add it here too. Otherwise imported
 * documents will have marks/attrs that the server-side schema doesn't recognise,
 * causing silent data loss during import.
 *
 * `paragraph: false` in StarterKit disables the stock paragraph node.
 * ParagraphFormatting replaces it with our extended version that accepts
 * lineHeight, spacingBefore, spacingAfter, and fontSize attrs.
 */
const GENERATE_JSON_EXTENSIONS = [
  StarterKit.configure({
    undoRedo: false,
    // Keep StarterKit's default doc node (content: "block+").
    // We do NOT include PagedDocument here: generateJSON produces a flat
    // doc → [blocks] structure, and import() wraps it in a page node manually.
    // Including PagedDocument would cause generateJSON to auto-wrap blocks in a
    // page node, which import() then wraps again → doc > page > page (nested bug).
    paragraph: false,
    // Disable StarterKit's built-in underline (added in Tiptap v3) so we can
    // register it explicitly below. This prevents the "duplicate extension" warning
    // while keeping Underline in the schema for mammoth's "u => u" styleMap output.
    underline: false,
  }),
  ParagraphFormatting,
  Page,
  Underline,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  TextStyle,
  Color,
  Highlight.configure({ multicolor: true }),
  FontSize,
  FontFamily,
  CommentMark,
  InsertionMark,
  DeletionMark,
];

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
      textParts.push(textMatch[1] ?? "");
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
 * regardless of how mammoth re-segments text runs.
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
 * This is deterministic and doesn't depend on mammoth's text-run segmentation.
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
      texts.push({
        xmlPos: pXmlStart + tMatch.index,
        text: tMatch[1] ?? "",
        charStart: charOffset,
      });
      charOffset += (tMatch[1] ?? "").length;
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
 * Key insight: mammoth strips w:ins (keeps the text as normal) and drops w:del
 * (removes the text entirely). So:
 *   - For insertions: the text IS in mammoth's output (just unmarked). We need
 *     to find it and apply InsertionMark.
 *   - For deletions: the text is NOT in mammoth's output. We need to inject it
 *     as new text nodes with DeletionMark applied.
 *
 * We handle this by computing character offsets in the "accepted" text
 * (text as mammoth would see it — insertions included, deletions excluded).
 * Deletions are injected at their position in the accepted flow.
 */
function parseTrackedChanges(documentXml: string): TrackedChange[] {
  const changes: TrackedChange[] = [];
  const paragraphRegex = /<w:p[ >][\s\S]*?<\/w:p>/g;
  let pMatch: RegExpExecArray | null;
  let paraIdx = 0;

  while ((pMatch = paragraphRegex.exec(documentXml)) !== null) {
    const pXml = pMatch[0];

    // Walk through the paragraph content sequentially, tracking character position
    // in the "accepted" text (what mammoth sees: insertions are normal text,
    // deletions are invisible).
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
        const textParts: string[] = [];
        const tRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(innerXml)) !== null) {
          textParts.push(tMatch[1] ?? "");
        }
        const text = textParts.join("");
        if (!text) continue;

        if (changeType === "ins") {
          // Insertion: text is in mammoth's output at the current acceptedCharPos.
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
          // Deletion: text is NOT in mammoth's output. Record the position where
          // it should be injected (at the current accepted position).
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
          textParts.push(tMatch[1] ?? "");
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
 * These text nodes contain the deleted text (which mammoth dropped).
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

    // Sort changes by charStart descending so we process from end to start.
    // This ensures offset stability when we split/inject nodes.
    const sorted = [...paraChanges].sort((a, b) => b.charStart - a.charStart);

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
    // ── Pass 1A: Extract OOXML files from the ZIP archive ─────────────────
    let coreXml: string | null = null;
    let documentXml: string | null = null;
    let stylesXml: string | null = null;
    let commentsXml: string | null = null;
    let commentsExtXml: string | null = null;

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
    } catch {
      // Zip extraction failed — the buffer may not be a valid .docx.
      // mammoth will also fail below and throw a clearer error.
    }

    // ── Pass 1B: Parse OOXML data ─────────────────────────────────────────
    const metadata = coreXml ? parseCoreXml(coreXml) : emptyMetadata();
    const fmtMap = documentXml ? parseDocumentXml(documentXml) : new Map<number, ParagraphFormat>();
    const docDefaults = stylesXml ? parseStylesXml(stylesXml) : emptyDocDefaults();
    const pageSetup = documentXml ? parsePageSetup(documentXml) : null;

    // ── Pass 1B2: Parse list numbering definitions ─────────────────────────
    // word/numbering.xml contains the list definitions referenced by paragraphs
    // via <w:numPr>. We parse them here so the formatting injector can compute
    // and prepend the correct list number to each numbered paragraph.
    let numbering: NumberingData = { abstractNums: new Map(), numIdMap: new Map() };
    try {
      const numberingFile = (await JSZip.loadAsync(buffer)).file("word/numbering.xml");
      if (numberingFile) {
        const numberingXml = await numberingFile.async("string");
        numbering = parseNumberingXml(numberingXml);
      }
    } catch {
      // numbering.xml is absent or unreadable — numbered paragraphs will render
      // without list number prefixes. This is acceptable for documents that have
      // no lists (e.g. simple NDA templates).
    }

    // ── Pass 1B3: Extract dominant font ───────────────────────────────────
    const docDefaultFont =
      stylesXml && documentXml
        ? extractDominantFont(stylesXml, documentXml)
        : null;

    // ── Pass 1C: Parse comments ───────────────────────────────────────────
    const wordComments = commentsXml
      ? parseCommentsXml(commentsXml)
      : new Map<string, WordComment>();
    const commentRanges = documentXml
      ? parseCommentRanges(documentXml)
      : new Map<string, CommentAnchor>();
    const commentParenting = commentsExtXml
      ? parseCommentsExtendedXml(commentsExtXml)
      : new Map<string, string>();

    // ── Pass 2: mammoth HTML conversion ───────────────────────────────────
    const mammothResult = await mammoth.convertToHtml(
      { buffer },
      { styleMap: MAMMOTH_STYLE_MAP }
    );
    const html = mammothResult.value;

    // ── generateJSON: HTML → Tiptap JSON ──────────────────────────────────
    const raw = generateJSON(html, GENERATE_JSON_EXTENSIONS);

    // Wrap all top-level blocks in a single page node.
    // The client-side pagination plugin splits it into multiple pages on
    // first render, using actual DOM measurements for accurate split points.
    const wrappedContent: JSONContent = {
      type: "doc",
      content: [{ type: "page", content: raw.content }],
    };

    // ── Post-process: inject OOXML formatting attrs + list numbers ─────────
    injectFormatting(wrappedContent, fmtMap, docDefaults, numbering);

    // ── Post-process: inject comment marks into the Tiptap JSON ───────────
    const markIdMap = injectCommentMarks(wrappedContent, commentRanges, wordComments);

    // ── Post-process: inject tracked changes (redlines) ─────────────────
    const trackedChanges = documentXml ? parseTrackedChanges(documentXml) : [];
    const importedRedlines = injectTrackedChanges(wrappedContent, trackedChanges);

    // ── Build ImportedComment array ───────────────────────────────────────
    const importedComments: ImportedComment[] = [];
    for (const [wordId, comment] of wordComments) {
      const anchorMarkId = markIdMap.get(wordId);
      if (!anchorMarkId) continue; // Comment has no anchor range in the document — skip.

      // Check if this comment is a reply via commentsExtended parenting.
      // Note: commentsExtended uses paraId, not comment id. For simplicity,
      // we treat all comments as top-level in Phase 2 and handle threading
      // via the parentWordCommentId field for the import API to process.
      let parentWordCommentId: string | null = null;
      for (const [paraId, parentParaId] of commentParenting) {
        // This is a simplified mapping — in practice, matching paraId to
        // comment ID requires parsing paragraph IDs from comments.xml too.
        // For Phase 2, we skip extended threading and treat all as top-level.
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

    return {
      content: wrappedContent,
      metadata,
      comments: importedComments,
      redlines: importedRedlines,
      pageSetup,
      docDefaultFont,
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
  return { fontSize: null, lineHeight: null, textAlign: null };
}
