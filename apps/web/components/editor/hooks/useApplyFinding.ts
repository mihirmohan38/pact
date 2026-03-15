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
import { buildLiveAnchorPositions } from "@/lib/ai/anchor-positions";
import { computeSmartDiff, hasChanges } from "@/lib/ai/diff-apply";

// ─── Types ──────────────────────────────────────────────────────────────────────

interface CreateRedlineParams {
  markId: string;
  changeType: "insert" | "delete";
  originalText?: string;
  proposedText: string;
  groupId?: string;
  source?: "manual" | "ai";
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
    async (finding: ReviewFinding, key: string) => {
      const editor = editorRef.current;
      if (!editor || editor.isDestroyed) return;

      const anchorPositions = buildLiveAnchorPositions(editor);

      if (finding.category === "missing") {
        // ── Missing clause insertion ──────────────────────────────────────
        if (!finding.suggestedLanguage || !finding.insertAfter) {
          toast.error("This finding is missing insertion data. Try re-analyzing the contract.");
          return;
        }

        const insertAfterPos = anchorPositions.get(finding.insertAfter);
        if (insertAfterPos === undefined) {
          toast.error("Couldn't find the insertion point. The contract may have changed — try re-analyzing.");
          return;
        }

        // Find the end of the insertAfter node
        const insertAfterNode = editor.state.doc.nodeAt(insertAfterPos);
        if (!insertAfterNode) {
          toast.error("Couldn't find the insertion point. Try re-analyzing the contract.");
          return;
        }
        const insertAt = insertAfterPos + insertAfterNode.nodeSize;

        // Create the insertion in a single transaction
        const markId = crypto.randomUUID();
        const insMarkType = editor.schema.marks.insertionMark;
        if (!insMarkType) {
          toast.error("Tracked changes aren't available in this view.");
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
          source: "ai",
        });

        // Track for undo
        lastUndoRef.current = {
          undoSteps: 1,
          redlineDbIds: [dbId],
          finding,
        };

        markFindingApplied(key);

        toast("Clause added as redline", {
          action: {
            label: "Undo",
            onClick: () => undoLastApply(editor),
          },
          duration: 5000,
          style: { "--toast-duration": "5s" } as React.CSSProperties,
        });
      } else {
        // ── Replacement finding (diff-based) ──────────────────────────────
        if (!finding.currentLanguage || !finding.suggestedLanguage) {
          toast.error("This finding is missing replacement text. Try re-analyzing the contract.");
          return;
        }

        const anchorPos = anchorPositions.get(finding.anchorId);
        if (anchorPos === undefined) {
          toast.error("Couldn't find this clause. The contract may have changed — try re-analyzing.");
          return;
        }

        // Find the currentLanguage text within the anchored node
        const match = findTextInNode(editor, anchorPos, finding.currentLanguage);
        if (!match) {
          toast.error("Couldn't match the original text. The clause may have been edited — try re-analyzing.");
          return;
        }

        // Compute a minimal diff between current and suggested language.
        // This produces only the actual changes (e.g., "30 days" → "15 days"
        // only marks "30" → "15") instead of replacing the entire clause.
        const diffOps = computeSmartDiff(finding.currentLanguage, finding.suggestedLanguage);
        if (!hasChanges(diffOps)) {
          toast.info("The suggested text matches the current text. Nothing to change.");
          return;
        }

        const delMarkType = editor.schema.marks.deletionMark;
        const insMarkType = editor.schema.marks.insertionMark;
        if (!delMarkType || !insMarkType) {
          toast.error("Tracked changes aren't available in this view.");
          return;
        }

        const { tr } = editor.state;

        // Track mark IDs and their change types for DB record creation.
        const dbOps: CreateRedlineParams[] = [];

        // ── Assign groupIds to adjacent delete→insert pairs ──────────────
        // A "replace" in the diff is a delete immediately followed by an insert
        // (no equal op between them). Each such pair gets its own groupId so it
        // displays as a single "Replace" bubble. Isolated deletes or inserts
        // (not adjacent to a complementary op) are standalone redlines.
        const groupIds: (string | undefined)[] = new Array(diffOps.length);
        for (let i = 0; i < diffOps.length; i++) {
          if (
            diffOps[i]!.type === "delete" &&
            i + 1 < diffOps.length &&
            diffOps[i + 1]!.type === "insert"
          ) {
            const gid = crypto.randomUUID();
            groupIds[i] = gid;
            groupIds[i + 1] = gid;
            i++; // skip the insert — it's already paired
          }
          // Standalone delete or insert: groupIds[i] remains undefined
        }

        // Walk the diff ops left-to-right, applying them to the document.
        // `cursor` tracks our position within the matched range.
        // `offset` tracks cumulative shift from insertions (which add text
        // and push subsequent positions forward).
        let cursor = match.from;
        let offset = 0;
        let firstChangePos = match.from;
        let foundFirstChange = false;

        for (let i = 0; i < diffOps.length; i++) {
          const op = diffOps[i]!;
          const pos = cursor + offset;
          const groupId = groupIds[i];

          if (op.type === "equal") {
            // Unchanged text — advance cursor past it.
            cursor += op.text.length;
          } else if (op.type === "delete") {
            // Mark existing text for deletion.
            const markId = crypto.randomUUID();
            tr.addMark(
              pos,
              pos + op.text.length,
              delMarkType.create({
                redlineId: markId,
                authorName: authorDisplayName,
                ...(groupId ? { groupId } : {}),
              }),
            );
            dbOps.push({
              markId,
              changeType: "delete",
              originalText: op.text,
              proposedText: op.text,
              ...(groupId ? { groupId } : {}),
              source: "ai",
            });
            if (!foundFirstChange) {
              firstChangePos = pos;
              foundFirstChange = true;
            }
            // Advance cursor past the deleted text (it's still in the doc).
            cursor += op.text.length;
          } else if (op.type === "insert") {
            // Insert new text with an insertion mark.
            const markId = crypto.randomUUID();
            const insertedText = editor.schema.text(op.text, [
              insMarkType.create({
                redlineId: markId,
                authorName: authorDisplayName,
                ...(groupId ? { groupId } : {}),
              }),
            ]);
            tr.insert(pos, insertedText);
            dbOps.push({
              markId,
              changeType: "insert",
              proposedText: op.text,
              ...(groupId ? { groupId } : {}),
              source: "ai",
            });
            if (!foundFirstChange) {
              firstChangePos = pos;
              foundFirstChange = true;
            }
            // Inserted text shifts all subsequent positions forward.
            offset += op.text.length;
          }
        }

        // Set selection at the first change for scroll targeting.
        tr.setSelection(TextSelection.create(tr.doc, firstChangePos));
        editor.view.dispatch(tr);

        // Scroll to the first change.
        scrollToPos(editor, firstChangePos);

        // Create DB records in parallel.
        const dbIds = await Promise.all(dbOps.map((op) => createRedline(op)));

        // Track for undo.
        lastUndoRef.current = {
          undoSteps: 1,
          redlineDbIds: dbIds,
          finding,
        };

        markFindingApplied(key);

        toast("Change applied as redline", {
          action: {
            label: "Undo",
            onClick: () => undoLastApply(editor),
          },
          duration: 5000,
          style: { "--toast-duration": "5s" } as React.CSSProperties,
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
      toast("Undone");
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
