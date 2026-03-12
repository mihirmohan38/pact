/**
 * useApplyFinding — applies AI review findings as tracked changes (redlines).
 *
 * Handles two finding types:
 *   1. Replacement (risk, one_sided, vague, consistency):
 *      - Finds `currentLanguage` text within the anchored paragraph
 *      - Creates DeletionMark on the matched range
 *      - Inserts `suggestedLanguage` with InsertionMark immediately after
 *      - Creates two redline DB records (delete + insert)
 *
 *   2. Missing clause (category === "missing"):
 *      - Resolves `insertAfter` ¶ anchor to find insertion point
 *      - Inserts `suggestedLanguage` as a new paragraph with InsertionMark
 *      - Creates one redline DB record (insert)
 *
 * Uses optimistic apply with undo toast (no confirmation dialog).
 * All editor mutations happen in a single ProseMirror transaction for
 * atomic undo, one re-render, and one Yjs broadcast.
 */

import { useCallback, useRef } from "react";
import { toast } from "sonner";
import { TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/core";
import type { ReviewFinding } from "./useAiAnalysis";

// ─── Types ──────────────────────────────────────────────────────────────────────

interface CreateRedlineParams {
  markId: string;
  changeType: "insert" | "delete";
  originalText?: string;
  proposedText: string;
}

interface UseApplyFindingOptions {
  /** Ref to the live Tiptap editor instance */
  editorRef: React.RefObject<Editor | null>;
  /** Author display name for redline marks */
  authorDisplayName: string;
  /** Create a redline record in the DB (from useRedlines) */
  createRedline: (params: CreateRedlineParams) => Promise<string | null>;
  /** Mark a finding as applied in the AI review state */
  markFindingApplied: (anchorId: string) => void;
}

interface UndoEntry {
  /** The editor state before the apply, for undo */
  undoSteps: number;
  /** DB redline IDs to clean up on undo */
  redlineDbIds: (string | null)[];
  /** The finding that was applied */
  finding: ReviewFinding;
}

// ─── Anchor Resolution ──────────────────────────────────────────────────────────

/**
 * Build a map of ¶N → ProseMirror position by walking the live editor doc.
 * Mirrors the server-side extractForAi numbering exactly:
 * every non-empty heading, paragraph (including inside list items and table
 * cells) gets a sequential ¶ anchor.
 */
function buildLiveAnchorPositions(editor: Editor): Map<string, number> {
  const positions = new Map<string, number>();
  let index = 1;

  editor.state.doc.descendants((node, pos) => {
    const type = node.type.name;

    if (type === "heading") {
      positions.set(`¶${index}`, pos);
      index++;
      return false;
    }

    if (type === "paragraph" && node.textContent.trim()) {
      positions.set(`¶${index}`, pos);
      index++;
      return false;
    }

    // Descend into container nodes (doc, page, list, listItem, blockquote,
    // table, tableRow, tableCell, tableHeader) to reach their paragraphs.
    return true;
  });

  return positions;
}

/**
 * Find the exact character range of `needle` within the node at `nodePos`.
 * Returns { from, to } in absolute document positions, or null if not found.
 *
 * Uses exact match first, then tries whitespace-normalized match as fallback
 * (Claude sometimes normalizes spaces in currentLanguage quotes).
 */
function findTextInNode(
  editor: Editor,
  nodePos: number,
  needle: string,
): { from: number; to: number } | null {
  const node = editor.state.doc.nodeAt(nodePos);
  if (!node) return null;

  const nodeText = node.textContent;
  // +1 to skip the node's opening token and get into content position
  const contentStart = nodePos + 1;

  // Exact match
  const exactIdx = nodeText.indexOf(needle);
  if (exactIdx !== -1) {
    return { from: contentStart + exactIdx, to: contentStart + exactIdx + needle.length };
  }

  // Whitespace-normalized fallback: collapse all whitespace to single space
  const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
  const normalizedNeedle = normalize(needle);
  const normalizedNodeText = normalize(nodeText);

  const normalizedIdx = normalizedNodeText.indexOf(normalizedNeedle);
  if (normalizedIdx === -1) return null;

  // Map the normalized index back to the original text position.
  // Walk the original text, tracking how many non-collapsed chars we've seen.
  let origIdx = 0;
  let normIdx = 0;

  // Skip leading whitespace in original
  while (origIdx < nodeText.length && /\s/.test(nodeText[origIdx]!)) {
    origIdx++;
  }

  // Walk to the start of the match in normalized space
  while (normIdx < normalizedIdx && origIdx < nodeText.length) {
    if (/\s/.test(nodeText[origIdx]!)) {
      // Collapse whitespace run
      while (origIdx < nodeText.length && /\s/.test(nodeText[origIdx]!)) {
        origIdx++;
      }
      normIdx++; // one space in normalized
    } else {
      origIdx++;
      normIdx++;
    }
  }

  const matchStart = origIdx;

  // Walk to the end of the match
  let matchNormIdx = 0;
  while (matchNormIdx < normalizedNeedle.length && origIdx < nodeText.length) {
    if (/\s/.test(nodeText[origIdx]!)) {
      while (origIdx < nodeText.length && /\s/.test(nodeText[origIdx]!)) {
        origIdx++;
      }
      matchNormIdx++;
    } else {
      origIdx++;
      matchNormIdx++;
    }
  }

  return { from: contentStart + matchStart, to: contentStart + origIdx };
}

// ─── Hook ───────────────────────────────────────────────────────────────────────

export function useApplyFinding({
  editorRef,
  authorDisplayName,
  createRedline,
  markFindingApplied,
}: UseApplyFindingOptions) {
  const lastUndoRef = useRef<UndoEntry | null>(null);

  const applyFinding = useCallback(
    async (finding: ReviewFinding) => {
      const editor = editorRef.current;
      if (!editor || editor.isDestroyed) return;

      const anchorPositions = buildLiveAnchorPositions(editor);

      if (finding.category === "missing") {
        // ── Missing clause insertion ──────────────────────────────────────
        if (!finding.suggestedLanguage || !finding.insertAfter) {
          toast.error("This finding is missing insertion data.");
          return;
        }

        const insertAfterPos = anchorPositions.get(finding.insertAfter);
        if (insertAfterPos === undefined) {
          toast.error("Could not locate the insertion point — the document may have changed.");
          return;
        }

        // Find the end of the insertAfter node
        const insertAfterNode = editor.state.doc.nodeAt(insertAfterPos);
        if (!insertAfterNode) {
          toast.error("Could not locate the insertion point.");
          return;
        }
        const insertAt = insertAfterPos + insertAfterNode.nodeSize;

        // Create the insertion in a single transaction
        const markId = crypto.randomUUID();
        const insMarkType = editor.schema.marks.insertionMark;
        if (!insMarkType) {
          toast.error("Insertion marks are not available in this editor.");
          return;
        }

        const { tr } = editor.state;
        // Insert a new paragraph with the suggested text
        const paragraphNode = editor.schema.nodes.paragraph!.create(
          null,
          editor.schema.text(finding.suggestedLanguage, [
            insMarkType.create({ redlineId: markId, authorName: authorDisplayName }),
          ]),
        );
        tr.insert(insertAt, paragraphNode);

        // Set selection inside the new paragraph for scroll targeting
        const newParaStart = insertAt + 1;
        tr.setSelection(TextSelection.create(tr.doc, newParaStart));
        editor.view.dispatch(tr);

        // Scroll to the inserted text
        scrollToPos(editor, newParaStart);

        // Create DB record
        const dbId = await createRedline({
          markId,
          changeType: "insert",
          proposedText: finding.suggestedLanguage,
        });

        // Track for undo
        lastUndoRef.current = {
          undoSteps: 1,
          redlineDbIds: [dbId],
          finding,
        };

        markFindingApplied(finding.anchorId);

        toast("Clause inserted as tracked change.", {
          action: {
            label: "Undo",
            onClick: () => undoLastApply(editor),
          },
          duration: 5000,
        });
      } else {
        // ── Replacement finding ───────────────────────────────────────────
        if (!finding.currentLanguage || !finding.suggestedLanguage) {
          toast.error("This finding is missing replacement language.");
          return;
        }

        const anchorPos = anchorPositions.get(finding.anchorId);
        if (anchorPos === undefined) {
          toast.error("Could not locate this clause — the document may have changed.");
          return;
        }

        // Find the currentLanguage text within the anchored node
        const match = findTextInNode(editor, anchorPos, finding.currentLanguage);
        if (!match) {
          toast.error("Could not match the original text — the clause may have been edited.");
          return;
        }

        // Build a single transaction: deletion mark + insertion
        const delMarkId = crypto.randomUUID();
        const insMarkId = crypto.randomUUID();
        const delMarkType = editor.schema.marks.deletionMark;
        const insMarkType = editor.schema.marks.insertionMark;
        if (!delMarkType || !insMarkType) {
          toast.error("Redline marks are not available in this editor.");
          return;
        }

        const { tr } = editor.state;

        // 1. Add DeletionMark on the existing text
        tr.addMark(
          match.from,
          match.to,
          delMarkType.create({ redlineId: delMarkId, authorName: authorDisplayName }),
        );

        // 2. Insert suggestedLanguage immediately after with InsertionMark
        const insertPos = match.to;
        const insertedText = editor.schema.text(finding.suggestedLanguage, [
          insMarkType.create({ redlineId: insMarkId, authorName: authorDisplayName }),
        ]);
        tr.insert(insertPos, insertedText);

        // 3. Set selection at the start of the inserted text for scroll
        tr.setSelection(TextSelection.create(tr.doc, insertPos));
        editor.view.dispatch(tr);

        // Scroll to the change
        scrollToPos(editor, insertPos);

        // Create DB records in parallel
        const [delDbId, insDbId] = await Promise.all([
          createRedline({
            markId: delMarkId,
            changeType: "delete",
            originalText: finding.currentLanguage,
            proposedText: finding.currentLanguage,
          }),
          createRedline({
            markId: insMarkId,
            changeType: "insert",
            proposedText: finding.suggestedLanguage,
          }),
        ]);

        // Track for undo
        lastUndoRef.current = {
          undoSteps: 1,
          redlineDbIds: [delDbId, insDbId],
          finding,
        };

        markFindingApplied(finding.anchorId);

        toast("Change applied as tracked redline.", {
          action: {
            label: "Undo",
            onClick: () => undoLastApply(editor),
          },
          duration: 5000,
        });
      }
    },
    [editorRef, authorDisplayName, createRedline, markFindingApplied],
  );

  /**
   * Undo the last apply by using ProseMirror's built-in undo.
   * This reverses the transaction atomically. DB records are left
   * as orphans — they'll be cleaned up by the next analysis or
   * manually via the annotations panel.
   */
  function undoLastApply(editor: Editor) {
    const entry = lastUndoRef.current;
    if (!entry) return;

    // ProseMirror undo reverses the last transaction
    const undoCommand = editor.commands.undo();
    if (undoCommand) {
      lastUndoRef.current = null;
      toast("Change undone.");
    }
  }

  return { applyFinding };
}

// ─── Helpers ────────────────────────────────────────────────────────────────────

/** Scroll the editor canvas so `pos` is ~1/3 from the top. */
function scrollToPos(editor: Editor, pos: number) {
  const coords = editor.view.coordsAtPos(pos);
  const scrollContainer = editor.view.dom.closest(".editor-canvas");
  if (scrollContainer) {
    const containerRect = scrollContainer.getBoundingClientRect();
    const targetY =
      coords.top - containerRect.top + scrollContainer.scrollTop - containerRect.height / 3;
    scrollContainer.scrollTo({ top: targetY, behavior: "smooth" });
  }
  editor.view.focus();
}
