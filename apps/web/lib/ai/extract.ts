// apps/web/lib/ai/extract.ts
//
// Converts a Tiptap JSON document tree into structured Markdown enriched
// with inline redline annotations and comment references.
//
// This is the bridge between the editor's data model and what Claude sees.
// The quality of AI analysis depends entirely on the fidelity of this extraction.
//
// Design decisions:
//   1. Redline annotations are INLINE — placed exactly where they appear in the
//      document so Claude sees the spatial context of each change.
//   2. Comments are placed AFTER their anchored text — as close to the anchor
//      position as possible. Includes author, party, visibility, and resolution status.
//   3. Section numbers are preserved from headings — critical for clauseRef
//      in AI output to map back to the document.
//   4. Internal comments only — extraction respects party visibility. When
//      analyzing for an internal user, include internal comments. Never include
//      the counterparty's internal comments.
//   5. The changeId in redline annotations is the markId (UUID) from the Tiptap
//      mark — this is the primary key that links triage results back to the
//      editor and to the redlines table in Postgres.
//   6. Paragraph anchors (¶ markers) — every non-empty block-level node gets a
//      sequential [¶N] prefix in the markdown. An anchorMap is built as a side
//      effect, mapping each ¶ ID to the exact Tiptap JSON path + offset. This
//      enables the contract review "Apply fix" flow to locate exact text
//      positions. Anchors are always emitted; callers that don't need them
//      simply ignore the anchorMap field.
//
// Tiptap JSON structure:
//   doc → page* → (heading | paragraph | table | bulletList | orderedList)*
//   Each text node may carry marks: insertionMark, deletionMark, commentMark
//   Mark attrs: insertionMark/deletionMark have { redlineId, authorName }
//               commentMark has { commentId }

import type { JSONContent } from "@tiptap/core";

// ─── Types ──────────────────────────────────────────────────────────────────────

/** A redline row from the database, joined with the extraction context. */
export interface RedlineRow {
  id: string;
  markId: string;
  changeType: "insert" | "delete" | "modify";
  authorDisplayName: string;
  party: "internal" | "counterparty";
  status: "pending" | "accepted" | "rejected" | "withdrawn";
  originalText: string | null;
  proposedText: string;
}

/** A comment row from the database. */
export interface CommentRow {
  id: string;
  anchorMarkId: string;
  authorDisplayName: string;
  party: "internal" | "counterparty";
  visibility: "internal" | "external" | "group";
  body: string;
  resolvedAt: Date | null;
}

export interface ExtractionContext {
  redlines: RedlineRow[];
  comments: CommentRow[];
  callerParty: "internal" | "counterparty";
  /** Contract type if known (e.g. "MSA", "NDA") */
  contractType: string | null;
  /** Display names for parties, used in the metadata header */
  partyNames?: {
    internal: string;
    counterparty: string;
  };
}

/** Position info for a single ¶ anchor, used to map AI findings back to exact
 * document positions for the "Apply fix" flow. */
export interface AnchorPosition {
  /** Index path in the Tiptap JSON tree, e.g. [0, 3, 2] for doc→page→block */
  path: number[];
  /** The node type (paragraph, heading, listItem, etc.) */
  nodeType: string;
  /** Running character offset of this node's text start in the flat markdown */
  textOffset: number;
}

/** Maps ¶ anchor IDs (e.g. "¶13") to their Tiptap node positions. */
export type AnchorMap = Record<string, AnchorPosition>;

/** Mutable state threaded through the tree walk for anchor tracking. */
interface AnchorState {
  /** Next anchor index (starts at 1, increments for each non-empty block) */
  nextIndex: number;
  /** Accumulated anchor map */
  anchorMap: AnchorMap;
  /** Running count of characters emitted in the markdown (for textOffset) */
  textOffset: number;
}

/**
 * Filter parameters for delta review extraction.
 * When provided to the extractor, only content matching these filters
 * is included in the extraction — enabling scoped AI analysis of
 * specific party's changes since a baseline date.
 */
export interface DeltaFilter {
  /** Scope findings to one party's changes */
  partyFilter?: "counterparty" | "internal";
  /** Only analyze changes after this date */
  baselineDate?: Date;
  /** Maps party display names to their role — used for party scoping */
  partyMap?: Record<string, "internal" | "counterparty">;
}

export interface ExtractionResult {
  /** The full structured Markdown sent to Claude */
  markdown: string;
  /** Metadata about the document — used by the pipeline and prompts */
  metadata: {
    contractType: string | null;
    wordCount: number;
    clauseCount: number;
    redlineCount: number;
    commentCount: number;
  };
  /** Maps ¶ anchor IDs to Tiptap node positions for the Apply fix flow */
  anchorMap: AnchorMap;
}

// ─── Lookup Maps ────────────────────────────────────────────────────────────────

/** Build lookup maps from DB rows for O(1) access during tree walk. */
function buildRedlineLookup(
  redlines: RedlineRow[]
): Map<string, RedlineRow> {
  const map = new Map<string, RedlineRow>();
  for (const r of redlines) {
    map.set(r.markId, r);
  }
  return map;
}

function buildCommentLookup(
  comments: CommentRow[],
  callerParty: "internal" | "counterparty"
): Map<string, CommentRow[]> {
  // Filter to only comments visible to the caller:
  //   - external comments (visible to both parties)
  //   - internal comments from the caller's own party
  const visible = comments.filter(
    (c) =>
      c.visibility === "external" ||
      (c.visibility === "internal" && c.party === callerParty)
  );

  // Group by anchorMarkId — a single text range can have multiple comments
  const map = new Map<string, CommentRow[]>();
  for (const c of visible) {
    const existing = map.get(c.anchorMarkId) ?? [];
    existing.push(c);
    map.set(c.anchorMarkId, existing);
  }
  return map;
}

// ─── Text Extraction ────────────────────────────────────────────────────────────

/**
 * Recursively extract text from a Tiptap JSON node, inserting inline
 * redline annotations and collecting comment IDs encountered.
 *
 * Returns { text, commentIds } where commentIds are the anchorMarkIds
 * found on text nodes in this subtree (used to place comments after blocks).
 */
function extractInlineContent(
  node: JSONContent,
  redlineLookup: Map<string, RedlineRow>,
  seenCommentIds: Set<string>
): { text: string; commentIds: string[] } {
  // Text node — the leaf level where marks live
  if (node.type === "text" && node.text) {
    const marks = node.marks ?? [];
    let text = node.text;
    const commentIds: string[] = [];

    // Check for redline marks (insertion or deletion)
    const insertionMark = marks.find((m) => m.type === "insertionMark");
    const deletionMark = marks.find((m) => m.type === "deletionMark");

    // Check for comment marks
    for (const mark of marks) {
      if (mark.type === "commentMark" && mark.attrs?.commentId) {
        const cid = mark.attrs.commentId as string;
        if (!seenCommentIds.has(cid)) {
          commentIds.push(cid);
          seenCommentIds.add(cid);
        }
      }
    }

    // Wrap text in redline annotations if applicable
    if (insertionMark) {
      const redlineId = insertionMark.attrs?.redlineId as string | undefined;
      const redline = redlineId ? redlineLookup.get(redlineId) : undefined;

      if (redline) {
        const partyLabel =
          redline.party === "internal" ? "your team" : "counterparty";
        text = `[INSERTED id="${redline.markId}" by ${redline.authorDisplayName} (${partyLabel}) | ${redline.status}]"${text}"[/INSERTED]`;
      } else {
        // Mark exists in doc but no matching DB row — include with limited info
        const authorName =
          (insertionMark.attrs?.authorName as string) ?? "Unknown";
        text = `[INSERTED id="${redlineId ?? "unknown"}" by ${authorName} | unknown]"${text}"[/INSERTED]`;
      }
    } else if (deletionMark) {
      const redlineId = deletionMark.attrs?.redlineId as string | undefined;
      const redline = redlineId ? redlineLookup.get(redlineId) : undefined;

      if (redline) {
        const partyLabel =
          redline.party === "internal" ? "your team" : "counterparty";
        text = `[DELETED id="${redline.markId}" by ${redline.authorDisplayName} (${partyLabel}) | ${redline.status}]"${text}"[/DELETED]`;
      } else {
        const authorName =
          (deletionMark.attrs?.authorName as string) ?? "Unknown";
        text = `[DELETED id="${redlineId ?? "unknown"}" by ${authorName} | unknown]"${text}"[/DELETED]`;
      }
    }

    return { text, commentIds };
  }

  // Non-text node with children — recurse
  if (!node.content || node.content.length === 0) {
    return { text: "", commentIds: [] };
  }

  let fullText = "";
  const allCommentIds: string[] = [];

  for (const child of node.content) {
    const result = extractInlineContent(child, redlineLookup, seenCommentIds);
    fullText += result.text;
    allCommentIds.push(...result.commentIds);
  }

  return { text: fullText, commentIds: allCommentIds };
}

// ─── Comment Formatting ─────────────────────────────────────────────────────────

function formatComment(comment: CommentRow): string {
  const partyLabel =
    comment.party === "internal" ? "your team" : "counterparty";
  const visLabel = comment.visibility;
  const resolvedLabel = comment.resolvedAt ? "resolved" : "unresolved";

  return `[COMMENT by ${comment.authorDisplayName} (${partyLabel}) | ${visLabel} | ${resolvedLabel}]\n"${comment.body}"\n[/COMMENT]`;
}

// ─── Block-Level Extraction ─────────────────────────────────────────────────────

interface SectionTracker {
  /** Current section number stack, e.g. [8, 2] for "8.2" */
  numbers: number[];
  /** Minimum heading level seen — used to normalize numbering */
  minLevel: number;
  /** Number of headings seen — used for clauseCount */
  headingCount: number;
}

/**
 * Convert a heading level + tracker state into a section number string.
 * Maintains a simple counter per heading level.
 *
 * Heading levels map to section depth:
 *   h1 → top level (1, 2, 3)
 *   h2 → nested (1.1, 1.2, 2.1) if preceded by h1, else top level
 *   h3 → deeper nesting
 *
 * We track the minimum heading level seen to normalize: if the document
 * starts with h2 headings (common in contracts), they become top-level.
 */
function advanceSection(level: number, tracker: SectionTracker): string {
  // Track the minimum level seen to normalize numbering
  if (tracker.minLevel === 0 || level < tracker.minLevel) {
    tracker.minLevel = level;
  }

  // Normalize level so the first heading level used becomes depth 1
  const normalizedLevel = level - tracker.minLevel + 1;

  // Ensure the numbers array is long enough for this normalized level
  while (tracker.numbers.length < normalizedLevel) {
    tracker.numbers.push(0);
  }
  // Truncate deeper levels when we go back up
  tracker.numbers.length = normalizedLevel;
  // Increment the current level
  tracker.numbers[normalizedLevel - 1] =
    (tracker.numbers[normalizedLevel - 1] ?? 0) + 1;
  tracker.headingCount++;

  return tracker.numbers.join(".");
}

/**
 * Assign a ¶ anchor to a block node. Records the anchor in the state map
 * and returns the `[¶N] ` prefix string to prepend to the line.
 */
function assignAnchor(
  anchorState: AnchorState,
  path: number[],
  nodeType: string,
): string {
  const anchorId = `¶${anchorState.nextIndex}`;
  anchorState.anchorMap[anchorId] = {
    path: [...path],
    nodeType,
    textOffset: anchorState.textOffset,
  };
  anchorState.nextIndex++;
  return `[${anchorId}] `;
}

/**
 * Extract a single block-level node (paragraph, heading, list, table, etc.)
 * into Markdown lines. Returns an array of lines to be joined later.
 *
 * @param path - Index path from the document root to this node (for anchor map)
 * @param anchorState - Mutable state tracking anchor counter, map, and text offset
 */
function extractBlock(
  node: JSONContent,
  redlineLookup: Map<string, RedlineRow>,
  commentLookup: Map<string, CommentRow[]>,
  seenCommentIds: Set<string>,
  sectionTracker: SectionTracker,
  depth: number,
  path: number[],
  anchorState: AnchorState,
): string[] {
  const lines: string[] = [];

  switch (node.type) {
    case "heading": {
      const level = (node.attrs?.level as number) ?? 1;
      const { text, commentIds } = extractInlineContent(
        node,
        redlineLookup,
        seenCommentIds
      );

      // Check if the heading text already starts with a number (e.g. "1. Definitions")
      // If so, use it as-is. Otherwise, generate a section number.
      const hasExistingNumber = /^\d+[\.\)]?\s/.test(text.trim());
      const sectionNum = hasExistingNumber
        ? text.trim().match(/^(\d+(?:\.\d+)*)/)?.[1] ?? advanceSection(level, sectionTracker)
        : advanceSection(level, sectionTracker);

      // Only override the section tracker if we extracted a number from the text
      if (hasExistingNumber) {
        sectionTracker.headingCount++;
      }

      const mdPrefix = "#".repeat(Math.min(level, 6));
      const headingText = hasExistingNumber ? text.trim() : `${sectionNum} ${text.trim()}`;

      // Assign ¶ anchor to headings (always non-empty)
      const anchor = assignAnchor(anchorState, path, "heading");

      lines.push("");
      const headingLine = `${anchor}${mdPrefix} ${headingText}`;
      lines.push(headingLine);
      anchorState.textOffset += headingLine.length + 1; // +1 for newline
      lines.push("");

      // Place any comments found in this heading
      appendComments(commentIds, commentLookup, lines);
      break;
    }

    case "paragraph": {
      const { text, commentIds } = extractInlineContent(
        node,
        redlineLookup,
        seenCommentIds
      );
      if (text.trim()) {
        // Assign ¶ anchor only to non-empty paragraphs
        const anchor = assignAnchor(anchorState, path, "paragraph");
        const paraLine = `${anchor}${text}`;
        lines.push(paraLine);
        anchorState.textOffset += paraLine.length + 1;
        lines.push("");
      }

      // Place comments after the paragraph that contains their anchor
      appendComments(commentIds, commentLookup, lines);
      break;
    }

    case "bulletList":
    case "orderedList": {
      if (node.content) {
        for (let i = 0; i < node.content.length; i++) {
          const listItem = node.content[i]!;
          const listPrefix =
            node.type === "orderedList" ? `${i + 1}. ` : "- ";
          const itemLines = extractListItem(
            listItem,
            listPrefix,
            redlineLookup,
            commentLookup,
            seenCommentIds,
            sectionTracker,
            depth,
            [...path, i],
            anchorState,
          );
          lines.push(...itemLines);
        }
        lines.push("");
      }
      break;
    }

    case "table": {
      lines.push("");
      if (node.content) {
        for (let rowIdx = 0; rowIdx < node.content.length; rowIdx++) {
          const row = node.content[rowIdx]!;
          if (row.type === "tableRow" && row.content) {
            const cells: string[] = [];
            for (let cellIdx = 0; cellIdx < row.content.length; cellIdx++) {
              const cell = row.content[cellIdx]!;
              // Anchor each non-empty cell paragraph
              if (cell.content) {
                const cellTexts: string[] = [];
                for (let pIdx = 0; pIdx < cell.content.length; pIdx++) {
                  const para = cell.content[pIdx]!;
                  const { text } = extractInlineContent(
                    para,
                    redlineLookup,
                    seenCommentIds
                  );
                  const trimmed = text.trim().replace(/\n/g, " ");
                  if (trimmed) {
                    // Anchor the cell paragraph
                    const cellPath = [...path, rowIdx, cellIdx, pIdx];
                    const anchor = assignAnchor(anchorState, cellPath, "tableCell");
                    cellTexts.push(`${anchor}${trimmed}`);
                    anchorState.textOffset += trimmed.length;
                  }
                }
                cells.push(cellTexts.join(" "));
              } else {
                const { text } = extractInlineContent(
                  cell,
                  redlineLookup,
                  seenCommentIds
                );
                cells.push(text.trim().replace(/\n/g, " "));
              }
            }
            const rowLine = `| ${cells.join(" | ")} |`;
            lines.push(rowLine);
            anchorState.textOffset += rowLine.length + 1;

            // Add header separator after first row if it contains header cells
            if (
              rowIdx === 0 &&
              row.content.some((c) => c.type === "tableHeader")
            ) {
              lines.push(
                `| ${row.content.map(() => "---").join(" | ")} |`
              );
            }
          }
        }
      }
      lines.push("");
      break;
    }

    case "blockquote": {
      if (node.content) {
        for (let i = 0; i < node.content.length; i++) {
          const child = node.content[i]!;
          const childLines = extractBlock(
            child,
            redlineLookup,
            commentLookup,
            seenCommentIds,
            sectionTracker,
            depth + 1,
            [...path, i],
            anchorState,
          );
          lines.push(...childLines.map((l) => `> ${l}`));
        }
      }
      break;
    }

    case "horizontalRule": {
      lines.push("---");
      lines.push("");
      break;
    }

    case "hardBreak": {
      lines.push("");
      break;
    }

    // Page wrapper — recurse into children
    case "page":
    case "doc": {
      if (node.content) {
        for (let i = 0; i < node.content.length; i++) {
          const child = node.content[i]!;
          const childLines = extractBlock(
            child,
            redlineLookup,
            commentLookup,
            seenCommentIds,
            sectionTracker,
            depth,
            [...path, i],
            anchorState,
          );
          lines.push(...childLines);
        }
      }
      break;
    }

    // ListItem — handled by extractListItem
    case "listItem": {
      if (node.content) {
        for (let i = 0; i < node.content.length; i++) {
          const child = node.content[i]!;
          const childLines = extractBlock(
            child,
            redlineLookup,
            commentLookup,
            seenCommentIds,
            sectionTracker,
            depth + 1,
            [...path, i],
            anchorState,
          );
          lines.push(...childLines);
        }
      }
      break;
    }

    default: {
      // Unknown node type — try to extract text content if it has any
      if (node.content) {
        for (let i = 0; i < node.content.length; i++) {
          const child = node.content[i]!;
          const childLines = extractBlock(
            child,
            redlineLookup,
            commentLookup,
            seenCommentIds,
            sectionTracker,
            depth,
            [...path, i],
            anchorState,
          );
          lines.push(...childLines);
        }
      }
      break;
    }
  }

  return lines;
}

/**
 * Extract a list item with proper indentation and prefix.
 */
function extractListItem(
  node: JSONContent,
  prefix: string,
  redlineLookup: Map<string, RedlineRow>,
  commentLookup: Map<string, CommentRow[]>,
  seenCommentIds: Set<string>,
  sectionTracker: SectionTracker,
  depth: number,
  path: number[],
  anchorState: AnchorState,
): string[] {
  const lines: string[] = [];

  if (node.content) {
    for (let i = 0; i < node.content.length; i++) {
      const child = node.content[i]!;
      if (child.type === "paragraph") {
        const { text, commentIds } = extractInlineContent(
          child,
          redlineLookup,
          seenCommentIds
        );
        if (text.trim()) {
          // Assign ¶ anchor to non-empty list item paragraphs
          const anchor = assignAnchor(anchorState, [...path, i], "listItem");
          // First paragraph gets the list prefix, subsequent ones are indented
          const line = i === 0 ? `${anchor}${prefix}${text}` : `  ${anchor}${text}`;
          lines.push(line);
          anchorState.textOffset += line.length + 1;
        } else if (i === 0) {
          lines.push(`${prefix}${text}`);
        } else {
          lines.push(`  ${text}`);
        }
        appendComments(commentIds, commentLookup, lines);
      } else {
        // Nested list or other block inside list item
        const childLines = extractBlock(
          child,
          redlineLookup,
          commentLookup,
          seenCommentIds,
          sectionTracker,
          depth + 1,
          [...path, i],
          anchorState,
        );
        lines.push(...childLines.map((l) => `  ${l}`));
      }
    }
  }

  return lines;
}

/**
 * Append formatted comments for the given anchor IDs.
 * Only appends comments that haven't been emitted yet.
 */
function appendComments(
  commentIds: string[],
  commentLookup: Map<string, CommentRow[]>,
  lines: string[]
): void {
  for (const anchorId of commentIds) {
    const comments = commentLookup.get(anchorId);
    if (comments) {
      for (const comment of comments) {
        lines.push(formatComment(comment));
        lines.push("");
      }
    }
  }
}

// ─── Metadata Header ────────────────────────────────────────────────────────────

function buildMetadataHeader(
  context: ExtractionContext,
  pendingCount: number,
  acceptedCount: number,
  rejectedCount: number
): string {
  const lines: string[] = [];
  lines.push("---");

  if (context.contractType) {
    lines.push(`Contract Type: ${context.contractType}`);
  }

  if (context.partyNames) {
    lines.push(
      `Parties: ${context.partyNames.internal} (you) ↔ ${context.partyNames.counterparty} (counterparty)`
    );
  }

  const totalRedlines = context.redlines.length;
  lines.push(
    `Total Redlines: ${totalRedlines} (${pendingCount} pending, ${acceptedCount} accepted, ${rejectedCount} rejected)`
  );

  const visibleComments = context.comments.filter(
    (c) =>
      c.visibility === "external" ||
      (c.visibility === "internal" && c.party === context.callerParty)
  );
  if (visibleComments.length > 0) {
    lines.push(`Comments: ${visibleComments.length}`);
  }

  lines.push("---");
  lines.push("");
  return lines.join("\n");
}

// ─── Public API ─────────────────────────────────────────────────────────────────

/**
 * Extract structured Markdown from a Tiptap JSON document with inline
 * redline annotations and comment references.
 *
 * This is the primary entry point for the AI pipeline. The output is
 * sent directly to Claude as the user message content.
 *
 * @param tiptapJson - The Tiptap document JSON (from Yjs → JSON conversion)
 * @param context - Redlines, comments, and caller party info from the DB
 * @returns Structured Markdown + metadata for the pipeline
 */
export function extractForAi(
  tiptapJson: JSONContent,
  context: ExtractionContext
): ExtractionResult {
  // Build lookup maps for O(1) access during tree walk
  const redlineLookup = buildRedlineLookup(context.redlines);
  const commentLookup = buildCommentLookup(
    context.comments,
    context.callerParty
  );
  const seenCommentIds = new Set<string>();

  // Count redline statuses for the metadata header
  const pendingCount = context.redlines.filter(
    (r) => r.status === "pending"
  ).length;
  const acceptedCount = context.redlines.filter(
    (r) => r.status === "accepted"
  ).length;
  const rejectedCount = context.redlines.filter(
    (r) => r.status === "rejected"
  ).length;

  // Build metadata header
  const header = buildMetadataHeader(
    context,
    pendingCount,
    acceptedCount,
    rejectedCount
  );

  // Initialize anchor state for the ¶ marker system
  const anchorState: AnchorState = {
    nextIndex: 1,
    anchorMap: {},
    textOffset: 0,
  };

  // Walk the document tree and extract blocks
  const sectionTracker: SectionTracker = { numbers: [], minLevel: 0, headingCount: 0 };
  const bodyLines = extractBlock(
    tiptapJson,
    redlineLookup,
    commentLookup,
    seenCommentIds,
    sectionTracker,
    0,
    [],       // root path
    anchorState,
  );

  // Join lines and clean up excessive blank lines
  const body = bodyLines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const markdown = header + body;

  // Count words (approximate — strips annotation and ¶ anchor markup for counting)
  const plainText = markdown
    .replace(/\[¶\d+\]\s?/g, "")
    .replace(/\[(?:INSERTED|DELETED|COMMENT)[^\]]*\]/g, "")
    .replace(/\[\/(?:INSERTED|DELETED|COMMENT)\]/g, "");
  const wordCount = plainText
    .split(/\s+/)
    .filter((w) => w.length > 0).length;

  // Count visible comments
  const visibleCommentCount = context.comments.filter(
    (c) =>
      c.visibility === "external" ||
      (c.visibility === "internal" && c.party === context.callerParty)
  ).length;

  return {
    markdown,
    metadata: {
      contractType: context.contractType,
      wordCount,
      clauseCount: sectionTracker.headingCount,
      redlineCount: context.redlines.length,
      commentCount: visibleCommentCount,
    },
    anchorMap: anchorState.anchorMap,
  };
}

// ─── Delta Context Annotation ───────────────────────────────────────────────

/**
 * Input row shape for delta filtering — minimal fields needed to determine
 * whether a redline matches the delta filter. Kept separate from RedlineRow
 * to avoid coupling the delta logic to the full DB row shape.
 */
export interface DeltaRedlineInput {
  id: string;
  authorDisplayName: string | null;
  createdAt: Date | null;
  /** markId is the UUID from the Tiptap mark — used to find the redline in markdown */
  markId?: string;
}

export interface DeltaCommentInput {
  id: string;
  authorDisplayName: string | null;
  createdAt: Date | null;
}

/**
 * Annotate extracted markdown with [DELTA] wrappers around changes that match
 * the delta filter, and prepend a summary context block.
 *
 * This is a post-processing step run AFTER extractForAi(). The markdown already
 * contains `[INSERTED id="..." ...]...[/INSERTED]` and `[DELETED id="..." ...]...[/DELETED]`
 * tags. We:
 *   1. Determine which redlines/comments match the delta filter
 *   2. Wrap matching `[INSERTED ...]...[/INSERTED]` and `[DELETED ...]...[/DELETED]` blocks
 *      with `[DELTA]...[/DELTA]` tags so Claude knows which changes to focus on
 *   3. Wrap matching `[COMMENT ...]...[/COMMENT]` blocks with `[DELTA]...[/DELTA]`
 *   4. Prepend a `[DELTA CONTEXT]...[/DELTA CONTEXT]` summary block
 *
 * A change matches the filter when ALL active conditions are true:
 *   - partyFilter set → author's party (from partyMap) matches partyFilter
 *   - baselineDate set → change.createdAt >= baselineDate (null createdAt → include)
 *   - Both set → both conditions must be true
 *
 * @param markdown - The full structured markdown from extractForAi()
 * @param redlines - Redline rows with id, author, and createdAt for filtering
 * @param comments - Comment rows with id, author, and createdAt for filtering
 * @param filter - Delta filter criteria (partyFilter, baselineDate, partyMap)
 * @returns Annotated markdown with [DELTA] wrappers and context block
 */
export function annotateDeltaContext(
  markdown: string,
  redlines: DeltaRedlineInput[],
  comments: DeltaCommentInput[],
  filter: DeltaFilter,
): string {
  const { partyFilter, baselineDate, partyMap } = filter;

  // ── Determine which changes match the filter ─────────────────────────────

  function matchesFilter(
    authorDisplayName: string | null,
    createdAt: Date | null,
  ): boolean {
    // Party filter: resolve author → party via partyMap
    if (partyFilter && partyMap) {
      if (!authorDisplayName) return false;
      const authorParty = partyMap[authorDisplayName];
      if (authorParty !== partyFilter) return false;
    }

    // Time filter: include if createdAt >= baselineDate (null createdAt → include)
    if (baselineDate) {
      if (createdAt !== null && createdAt < baselineDate) return false;
    }

    return true;
  }

  // Build sets of matching IDs for fast lookup during regex replacement.
  // For redlines, we use markId (the ID in the markdown tags).
  const matchingRedlineMarkIds = new Set<string>();
  const matchingRedlineAuthors = new Set<string>();
  for (const r of redlines) {
    if (matchesFilter(r.authorDisplayName, r.createdAt)) {
      const markId = r.markId ?? r.id;
      matchingRedlineMarkIds.add(markId);
      if (r.authorDisplayName) matchingRedlineAuthors.add(r.authorDisplayName);
    }
  }

  const matchingCommentAuthors = new Set<string>();
  let matchingCommentCount = 0;
  for (const c of comments) {
    if (matchesFilter(c.authorDisplayName, c.createdAt)) {
      matchingCommentCount++;
      if (c.authorDisplayName) matchingCommentAuthors.add(c.authorDisplayName);
    }
  }

  // ── Wrap matching redlines with [DELTA] tags ─────────────────────────────

  // Match [INSERTED id="<markId>" ...] or [DELETED id="<markId>" ...] blocks.
  // The id attribute is always the first thing after the tag name.
  let annotated = markdown.replace(
    /\[(INSERTED|DELETED) id="([^"]+)"([^\]]*)\]([\s\S]*?)\[\/\1\]/g,
    (fullMatch, tag, markId, rest, content) => {
      if (matchingRedlineMarkIds.has(markId)) {
        return `[DELTA][${tag} id="${markId}"${rest}]${content}[/${tag}][/DELTA]`;
      }
      return fullMatch;
    },
  );

  // ── Wrap matching comments with [DELTA] tags ─────────────────────────────
  // Comments use author name for matching since comment IDs aren't in the
  // markdown extraction (comments are identified by their anchor mark, not
  // their DB id).

  if (matchingCommentCount > 0) {
    // Build set of matching comment author names for regex matching.
    // Match [COMMENT by AuthorName ...] blocks — wrap if author matches.
    const matchingCommentAuthorNames = new Set<string>();
    for (const c of comments) {
      if (matchesFilter(c.authorDisplayName, c.createdAt) && c.authorDisplayName) {
        matchingCommentAuthorNames.add(c.authorDisplayName);
      }
    }

    annotated = annotated.replace(
      /\[COMMENT by ([^\(]+)\(([^\)]+)\)[^\]]*\][\s\S]*?\[\/COMMENT\]/g,
      (fullMatch, authorRaw) => {
        const author = authorRaw.trim();
        if (matchingCommentAuthorNames.has(author)) {
          return `[DELTA]${fullMatch}[/DELTA]`;
        }
        return fullMatch;
      },
    );
  }

  // ── Build context summary block ──────────────────────────────────────────

  const contextLines: string[] = [];
  contextLines.push("[DELTA CONTEXT]");

  // Build filter description
  const filterParts: string[] = [];
  if (partyFilter) {
    filterParts.push(`${partyFilter} changes`);
  }
  if (baselineDate) {
    filterParts.push(`since ${baselineDate.toISOString().split("T")[0]}`);
  }
  if (filterParts.length > 0) {
    contextLines.push(`Filter: ${filterParts.join(" ")}`);
  }

  // Matching change counts
  contextLines.push(
    `Matching changes: ${matchingRedlineMarkIds.size} redline${matchingRedlineMarkIds.size !== 1 ? "s" : ""}, ` +
    `${matchingCommentCount} comment${matchingCommentCount !== 1 ? "s" : ""}`,
  );

  // List matching authors by party
  if (partyFilter) {
    const allAuthors = new Set(
      Array.from(matchingRedlineAuthors).concat(Array.from(matchingCommentAuthors)),
    );
    if (allAuthors.size > 0) {
      const partyLabel = partyFilter === "counterparty" ? "Counterparty" : "Internal";
      contextLines.push(`${partyLabel} authors: ${Array.from(allAuthors).join(", ")}`);
    }
  }

  contextLines.push("[/DELTA CONTEXT]");
  contextLines.push("");

  return contextLines.join("\n") + annotated;
}
