"use client";

/**
 * ContractEditor — the main Tiptap + Hocuspocus editor component.
 *
 * Responsibilities:
 *   - Initialises a HocuspocusProvider for real-time sync (WebSocket).
 *   - Creates a Tiptap editor backed by the Yjs document from the provider.
 *   - Renders the full editor chrome: header, menu bar, toolbar, find/replace
 *     bar, ruler, document canvas, and comments panel.
 *   - Owns the export handler so it can be triggered from both the toolbar
 *     and the File menu → Download item.
 *   - Handles import (setContent from JSON) and token refresh on reconnect.
 *
 * Layout (top to bottom):
 *   1. Header (h-14)      — Pact logo › title · Comments toggle · Editing mode · status dot
 *   2. Menu bar           — File / Edit / View / Insert / Format
 *   3. Toolbar            — formatting controls
 *   4. Find & Replace bar — conditional, toggled by Edit → Find & replace
 *   5. Ruler              — conditional, toggled by View → Show ruler
 *   6. Main content row   — canvas (flex-1) + comments panel (conditional)
 *
 * Server-rendered shell: the parent Server Component generates the collab token
 * and passes it as a prop — no client-side fetch needed on initial load.
 *
 * Token refresh: When the WebSocket disconnects (e.g. laptop sleep), the
 * Hocuspocus provider calls `onAuthenticationFailed`. We fetch a fresh token
 * from GET /api/auth/collab-token and reconnect.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { TextSelection, Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "./extensions/TableCell";
import { TableHeader } from "./extensions/TableHeader";
import Collaboration from "@tiptap/extension-collaboration";
import { yCursorPlugin } from "@tiptap/y-tiptap";
import { Extension } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import { Link as TiptapLink } from "@tiptap/extension-link";
import type { JSONContent } from "@tiptap/react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, MessageSquare, Lock, Star } from "lucide-react";
import { signOut } from "@/lib/auth-client";
import { ShareDialog } from "./ShareDialog";
import { ExternalNoticeBanner } from "./ExternalNoticeBanner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditorToolbar } from "./EditorToolbar";
import { EditorMenuBar } from "./EditorMenuBar";
import { EditorRuler } from "./EditorRuler";
import { AnnotationsPanel } from "./AnnotationsPanel";
import { FindReplaceBar } from "./FindReplaceBar";
import { InlineTitleEditor } from "./InlineTitleEditor";
import { Page, PagedDocument } from "./extensions/Page";
import { ParagraphFormatting } from "./extensions/ParagraphFormatting";
import { FontSize } from "./extensions/FontSize";
import { FontFamily } from "./extensions/FontFamily";
import { CommentMark } from "./extensions/CommentMark";
import { InsertionMark } from "./extensions/InsertionMark";
import { DeletionMark } from "./extensions/DeletionMark";
import { PasteLinkOnSelection } from "./extensions/PasteLinkOnSelection";
import { Tab } from "./extensions/Tab";
import { TableToolbar } from "./TableToolbar";
import { FloatingContextBar } from "./FloatingContextBar";
import { SimplifyPopover } from "./SimplifyPopover";
import { ClauseChatPopover } from "./ClauseChatPopover";
import { PartyConfirmationDialog } from "./PartyConfirmationDialog";
import { InlineCommentComposer } from "./InlineCommentComposer";
import { InlineAnnotationBubbles } from "./InlineAnnotationBubbles";
import { ClauseIndicators } from "./ClauseIndicators";
import { AIAnalysisBubble } from "./AIAnalysisBubble";
import { AIReviewCompletionCard } from "./AIReviewCompletionCard";
import { AIQuickSummaryCard } from "./AIQuickSummaryCard";
import { buildLiveAnchorPositions, getClauseRange, getAnnotationIdsInRange } from "@/lib/ai/anchor-positions";
import { useComments } from "./hooks/useComments";
import { useRedlines, type Redline } from "./hooks/useRedlines";
import { useAiAnalysis, findingKey } from "./hooks/useAiAnalysis";
import { useSimplify } from "./hooks/useSimplify";
import { useClauseChat } from "./hooks/useClauseChat";
import type { ReviewFinding } from "./hooks/useAiAnalysis";
import { useApplyFinding } from "./hooks/useApplyFinding";
import { buildTriageBadgeMap, isCounterpartyAuthor } from "@/lib/ai/triage-badges";
import { TriageSummaryBar } from "./TriageSummaryBar";
import type { TriageFilter } from "./TriageSummaryBar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { stripPageWrappers } from "@/lib/docx-utils";

// ─── Cursor colors ────────────────────────────────────────────────────────────

/**
 * Deterministic cursor color palette — 8 distinct, high-contrast colors.
 * Each collaborator gets a stable color based on their userId hash.
 */
const CURSOR_COLORS = [
  "#3b82f6", // blue
  "#8b5cf6", // violet
  "#ec4899", // pink
  "#f97316", // orange
  "#14b8a6", // teal
  "#eab308", // yellow
  "#6366f1", // indigo
  "#10b981", // emerald
] as const;

function getCursorColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = (hash << 5) - hash + userId.charCodeAt(i);
    hash |= 0; // Convert to 32bit integer
  }
  return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length] ?? "#3b82f6";
}

/**
 * Custom cursor builder for yCursorPlugin.
 *
 * The default builder creates elements with `ProseMirror-yjs-cursor` class names
 * that have no matching CSS in our codebase. This builder uses our own
 * `.collaboration-cursor__caret` / `.collaboration-cursor__label` classes
 * (defined in globals.css) which are styled as inline elements with proper
 * positioning so the cursor doesn't break text flow.
 */
function buildCollaborationCursor(
  user: { name: string; color: string },
): HTMLElement {
  const caret = document.createElement("span");
  caret.classList.add("collaboration-cursor__caret");
  caret.setAttribute("style", `--cursor-color: ${user.color}`);

  const label = document.createElement("span");
  label.classList.add("collaboration-cursor__label");
  label.textContent = user.name;

  caret.appendChild(label);
  return caret;
}

/**
 * Custom selection builder for yCursorPlugin.
 *
 * Returns ProseMirror DecorationAttrs for the inline selection highlight
 * shown when a remote collaborator has text selected. Uses 44 (hex) = ~27%
 * opacity so the highlight is visible but doesn't obscure the text.
 */
function buildCollaborationSelection(
  user: { name: string; color: string },
): { style: string; class: string } {
  return {
    style: `background-color: ${user.color}44`,
    class: "collaboration-cursor__selection",
  };
}

// ─── Editor mode ──────────────────────────────────────────────────────────────

// ─── Table cell boundary helper ───────────────────────────────────────────────

/**
 * Find the depth of the closest tableCell or tableHeader ancestor.
 * Returns null if the resolved position is not inside a table cell.
 *
 * Used by the suggesting-mode keystroke handler to prevent Backspace/Delete
 * from creating redlines that span across table cell boundaries, which would
 * corrupt the document structure.
 */
function findCellDepth(
  $pos: { depth: number; node(depth: number): { type: { name: string } } },
): number | null {
  for (let d = $pos.depth; d > 0; d--) {
    const node = $pos.node(d);
    if (node.type.name === "tableCell" || node.type.name === "tableHeader") {
      return d;
    }
  }
  return null;
}

// ─── Editor mode ──────────────────────────────────────────────────────────────

export type EditorMode = "editing" | "suggesting" | "viewing";

interface ContractEditorProps {
  contractId: string;
  collabToken: string;
  collabUrl: string;
  initialTitle: string;
  /** The org ID of the contract, needed for File → Make a copy */
  orgId: string;
  /** Document-level font family from the DB. */
  fontFamily: string;
  /** The current user's ID (used for deterministic cursor color). */
  userId: string;
  /** The current user's display name (for comment author attribution). */
  userName: string;
  /** The current user's email (shown in avatar dropdown). */
  userEmail: string;
  /**
   * True when the current user is a counterparty/external invitee.
   * When set, the ExternalNoticeBanner is rendered below the toolbar and
   * the Share button is hidden (external users cannot share the contract).
   */
  isExternal?: boolean;
  /**
   * The display name of the contract's owning organisation.
   * Required when isExternal is true — shown in the ExternalNoticeBanner.
   */
  orgName?: string;
}

// ─── Token refresh helper ─────────────────────────────────────────────────────

async function fetchFreshToken(contractId: string): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/auth/collab-token?contractId=${encodeURIComponent(contractId)}`
    );
    if (!res.ok) return null;
    const body = await res.json();
    return body.token ?? null;
  } catch {
    return null;
  }
}

// ─── Loading skeleton ─────────────────────────────────────────────────────────

/**
 * EditorSkeleton — contract-shaped pulse skeleton shown while the
 * Hocuspocus provider is connecting. Uses design tokens (bg-muted)
 * instead of raw Tailwind grays, and mirrors the structure of a real
 * contract (doc header → clause title → clause body × 3).
 */
function EditorSkeleton() {
  return (
    <div className="editor-canvas" aria-label="Loading editor…">
      <div className="editor-page" style={{ padding: "96px 72px" }}>
        <div className="animate-pulse">
          {/* Document header — mimics "§ Party · Date" metadata row */}
          <div className="mb-8 border-b border-border pb-6">
            <div className="mb-2 h-3 w-52 rounded bg-muted" />
            <div className="h-2.5 w-36 rounded bg-muted/60" />
          </div>

          {/* Clause 1 */}
          <div className="mb-6 space-y-2">
            <div className="mb-3 h-3.5 w-44 rounded bg-muted" />
            <div className="h-2.5 w-full rounded bg-muted/60" />
            <div className="h-2.5 w-5/6 rounded bg-muted/60" />
            <div className="h-2.5 w-4/5 rounded bg-muted/60" />
          </div>

          {/* Clause 2 */}
          <div className="mb-6 space-y-2">
            <div className="mb-3 h-3.5 w-48 rounded bg-muted" />
            <div className="h-2.5 w-full rounded bg-muted/60" />
            <div className="h-2.5 w-11/12 rounded bg-muted/60" />
            <div className="h-2.5 w-3/4 rounded bg-muted/60" />
            <div className="h-2.5 w-5/6 rounded bg-muted/60" />
          </div>

          {/* Clause 3 */}
          <div className="space-y-2">
            <div className="mb-3 h-3.5 w-40 rounded bg-muted" />
            <div className="h-2.5 w-full rounded bg-muted/60" />
            <div className="h-2.5 w-4/5 rounded bg-muted/60" />
            <div className="h-2.5 w-2/3 rounded bg-muted/60" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Error state ──────────────────────────────────────────────────────────────

function EditorError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="editor-canvas flex items-center justify-center">
      <div className="text-center">
        <p className="text-sm font-medium text-foreground mb-1">
          Failed to connect to the collaboration server
        </p>
        <p className="text-sm text-muted-foreground mb-4">
          Your changes are not being saved. Check your connection and try again.
        </p>
        <button
          onClick={onRetry}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.98]"
        >
          Retry
        </button>
      </div>
    </div>
  );
}

// ─── ContractEditor ───────────────────────────────────────────────────────────

export function ContractEditor({
  contractId,
  collabToken,
  collabUrl,
  initialTitle,
  orgId,
  fontFamily: initialFontFamily,
  userId,
  userName,
  userEmail,
  isExternal = false,
  orgName,
}: ContractEditorProps) {
  const router = useRouter();
  const authorDisplayName = userName;
  // ── Connection state ──────────────────────────────────────────────────────

  const [status, setStatus] = useState<"connecting" | "connected" | "error">(
    "connecting"
  );

  // ── UI chrome state ───────────────────────────────────────────────────────

  const [showComments, setShowComments] = useState(false);
  const [showRuler, setShowRuler] = useState(true);
  const [showFindReplace, setShowFindReplace] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>("editing");
  // Controls the ShareDialog — opened by the Share button in the header.
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  // Controls which tab the annotations panel opens to ("annotations" | "ai-review").
  const [panelInitialTab, setPanelInitialTab] = useState<"annotations" | "ai-review">("annotations");

  // ── Presence state ──────────────────────────────────────────────────────
  // Tracks other connected collaborators for the header avatar row.
  interface Collaborator {
    clientId: number;
    name: string;
    color: string;
  }
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);

  // ── Annotation broadcast ─────────────────────────────────────────────
  // Sends a stateless message to all collaborators when comments/redlines
  // change, so their hooks know to re-fetch from the server.
  const broadcastAnnotationChange = useCallback(() => {
    providerRef.current?.sendStateless(
      JSON.stringify({ type: "annotations-changed" })
    );
  }, []);

  // ── Comment state ──────────────────────────────────────────────────────
  const [showCompose, setShowCompose] = useState(false);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  // Stores the anchor mark ID for a pending new comment (assigned before compose opens).
  const pendingAnchorRef = useRef<string | null>(null);

  const {
    comments: commentsList,
    loading: commentsLoading,
    createComment,
    resolveComment,
    deleteComment,
    addReply,
    refetch: refetchComments,
  } = useComments(contractId, { onMutate: broadcastAnnotationChange });

  // ── Redline state ──────────────────────────────────────────────────────
  const [activeRedlineId, setActiveRedlineId] = useState<string | null>(null);

  const {
    redlines: redlinesList,
    loading: redlinesLoading,
    createRedline,
    extendDeletion,
    extendInsertion,
    deleteRedline,
    acceptRedline: acceptRedlineApi,
    rejectRedline: rejectRedlineApi,
    withdrawRedline: withdrawRedlineApi,
    bulkAccept,
    bulkReject,
    addReply: addRedlineReply,
    refetch: refetchRedlines,
  } = useRedlines(contractId, { onMutate: broadcastAnnotationChange });

  // ── AI analysis state ───────────────────────────────────────────────────
  const {
    status: triageStatus,
    triageMap,
    triageCounts,
    errorMessage: triageErrorMessage,
    analyze: analyzeTriage,
    reviewStatus,
    reviewResult,
    anchorMap,
    reviewErrorMessage,
    analyzeReview,
    dismissedFindings,
    appliedFindings,
    dismissFinding,
    markFindingApplied,
    reopenFinding,
    reviewCounts,
    stale: reviewStale,
    analysisCreatedAt,
    showCompletionCard,
    dismissCompletionCard,
    // Delta review & history
    analysisHistory,
    selectedAnalysisId,
    isViewingHistory,
    fetchHistory,
    selectAnalysis,
    clearHistorySelection,
    runDeltaReview,
  } = useAiAnalysis(contractId);

  // ── Party map state (for counterparty detection in annotation cards) ──
  const [contractPartyMap, setContractPartyMap] = useState<Record<string, "internal" | "counterparty"> | null>(null);

  // ── Triage badge map (delta review → redline annotation card linking) ──
  const triageBadgeMap = useMemo(() => {
    if (!reviewResult?.findings || !selectedAnalysisId) return new Map();
    return buildTriageBadgeMap(reviewResult.findings, selectedAnalysisId);
  }, [reviewResult?.findings, selectedAnalysisId]);

  // ── Simplify (Plain English Translation) state ────────────────────────
  const {
    status: simplifyStatus,
    result: simplifyResult,
    streamedText: simplifyStreamedText,
    error: simplifyError,
    cached: simplifyCached,
    simplify: triggerSimplify,
    reset: resetSimplify,
  } = useSimplify(contractId, null);

  const [showSimplifyPopover, setShowSimplifyPopover] = useState(false);
  const [simplifyPosition, setSimplifyPosition] = useState<{ top: number; left: number } | null>(null);

  // ── Ask AI (Clause Chat) state ──────────────────────────────────────────
  const [showClauseChatPopover, setShowClauseChatPopover] = useState(false);
  const [clauseChatPosition, setClauseChatPosition] = useState<{ top: number; left: number } | null>(null);
  const [clauseChatSelectedText, setClauseChatSelectedText] = useState("");

  // Party confirmation + quick scan data.
  //
  // Two triggers for showing the confirmation card:
  //   1. Fresh import — sessionStorage signal set by NewContractDialog. Card shows
  //      immediately with "Detecting…" placeholders while quick scan runs in background.
  //   2. Returning visit — quick scan exists on contract row but partiesConfirmed is false.
  //
  // The card's internal polling handles both cases: it fetches the contract row
  // every 2s until quick scan data arrives, then populates the party fields.
  const [showPartyConfirmation, setShowPartyConfirmation] = useState(() => {
    if (typeof window === "undefined") return false;
    const key = `pact-quickscan-pending-${contractId}`;
    if (sessionStorage.getItem(key)) {
      sessionStorage.removeItem(key);
      return true;
    }
    return false;
  });
  const [quickScanData, setQuickScanData] = useState<import("@/lib/ai/schemas").QuickScanResult | null>(null);
  const [partiesConfirmed, setPartiesConfirmed] = useState(false);
  const [showQuickSummaryCard, setShowQuickSummaryCard] = useState(false);
  // Ref tracks latest reviewStatus so async fetchContractState can read it
  // without a stale closure — avoids showing the quick summary card when
  // cached review results have already loaded.
  const reviewStatusRef = useRef(reviewStatus);
  reviewStatusRef.current = reviewStatus;
  useEffect(() => {
    let cancelled = false;
    async function fetchContractState() {
      try {
        const res = await fetch(`/api/contracts/${contractId}`);
        if (!res.ok || cancelled) return;
        const { contract } = await res.json();

        if (contract.partiesConfirmed) {
          setPartiesConfirmed(true);
        }

        // Extract partyMap for counterparty detection in annotation cards.
        if (contract.partyMap && !cancelled) {
          setContractPartyMap(contract.partyMap);
        }

        if (contract.quickScan && !cancelled) {
          const { quickScanResultSchema } = await import("@/lib/ai/schemas");
          const parsed = quickScanResultSchema.safeParse(contract.quickScan);
          if (parsed.success) {
            setQuickScanData(parsed.data);
            if (!contract.partiesConfirmed) {
              // Returning visit: show party card if parties haven't been confirmed yet
              setShowPartyConfirmation(true);
            } else if (reviewStatusRef.current !== "success") {
              // Parties confirmed, quick scan exists, but no cached review yet —
              // show the quick summary card. Skip if review already loaded from
              // cache (avoids flash where card appears then immediately hides).
              setShowQuickSummaryCard(true);
            }
          }
        }
      } catch {
        // Non-critical — card just won't show, panel won't have quick scan
      }
    }
    fetchContractState();
    return () => { cancelled = true; };
  }, [contractId]);

  const clauseChat = useClauseChat(
    contractId,
    clauseChatSelectedText,
    quickScanData?.contractType ?? null,
    null, // party names resolved server-side from context.contract
    null,
  );

  // Triage bar visibility — dismissed by user or hidden when no redlines.
  const [triageBarDismissed, setTriageBarDismissed] = useState(false);
  const [triageFilter, setTriageFilter] = useState<TriageFilter>("all");

  // Active finding anchor — set when cursor is inside a paragraph that has a finding.
  const [activeFindingAnchorId, setActiveFindingAnchorId] = useState<string | null>(null);

  // ── Clause focus mode state ─────────────────────────────────────────────
  // When a clause indicator is clicked, we enter "focus mode":
  //   - The clicked clause stays full opacity, everything else dims
  //   - The annotations panel filters to show only annotations in this clause
  //   - Right-margin bubbles filter to only show bubbles in this clause
  // Cleared when: AI bubble closes, user clicks outside focused clause.
  const [focusedClauseAnchorId, setFocusedClauseAnchorId] = useState<string | null>(null);
  const [focusedClauseRange, setFocusedClauseRange] = useState<{ from: number; to: number; clauseName: string } | null>(null);
  const [focusedAnnotationIds, setFocusedAnnotationIds] = useState<{
    commentIds: Set<string>;
    redlineMarkIds: Set<string>;
  } | null>(null);

  // Pulse animation flag — set when completion card is showing, cleared after animation.
  const [indicatorsPulsing, setIndicatorsPulsing] = useState(false);

  // Left-margin AI analysis bubble state.
  const [analysisBubbleData, setAnalysisBubbleData] = useState<{
    anchorId: string;
    findings: Array<{ finding: ReviewFinding; key: string }>;
    left: number;
    canvasTop: number;
  } | null>(null);

  /** Ref to the live editor instance — set after useEditor, used by
   *  anchor navigation and the apply-finding flow. */
  const editorForAnchorRef = useRef<ReturnType<typeof useEditor>>(null);
  const anchorMapRef = useRef(anchorMap);
  anchorMapRef.current = anchorMap;

  /** Apply fix: creates redlines from AI-suggested language.
   *  Uses the useApplyFinding hook for anchor resolution, text matching,
   *  transaction building, and undo support. */
  const { applyFinding: rawApplyFinding } = useApplyFinding({
    editorRef: editorForAnchorRef,
    authorDisplayName,
    createRedline,
    markFindingApplied,
  });

  // Wrap applyFinding to recompute focused annotation IDs after applying,
  // so newly created redline marks appear in the focused clause bubble set.
  const handleApplyFinding = useCallback(
    async (finding: Parameters<typeof rawApplyFinding>[0], key: string) => {
      await rawApplyFinding(finding, key);

      // If clause focus mode is active, recompute the annotation IDs in the
      // focused range so the new redline bubbles appear (not dimmed).
      if (focusedClauseRange) {
        const ed = editorForAnchorRef.current;
        if (ed && !ed.isDestroyed) {
          const ids = getAnnotationIdsInRange(ed, focusedClauseRange.from, focusedClauseRange.to);
          setFocusedAnnotationIds(ids);
        }
      }
    },
    [rawApplyFinding, focusedClauseRange],
  );

  /** Handle "Go to anchor" from the AI Review panel — resolve the anchor's
   *  path to a ProseMirror position and scroll the document to it. */

  const handleGoToAnchor = useCallback((anchorId: string) => {
    const ed = editorForAnchorRef.current;
    if (!ed || ed.isDestroyed) return;

    // Build anchor→position map directly from the live ProseMirror doc.
    // This mirrors the server-side extractForAi numbering: every non-empty
    // heading, paragraph, list-item paragraph, and table cell paragraph
    // gets a sequential ¶N anchor. Building from the live doc avoids any
    // staleness from server-side extraction.
    const anchorPositions = new Map<string, number>();
    let anchorIndex = 1;

    const doc = ed.state.doc;
    doc.descendants((node, pos) => {
      // Skip wrapper nodes — only anchor leaf block nodes with text content
      const type = node.type.name;

      if (type === "heading") {
        anchorPositions.set(`¶${anchorIndex}`, pos + 1);
        anchorIndex++;
        return false; // don't descend into heading inline content
      }

      if (type === "paragraph" && node.textContent.trim()) {
        // Check parent: if inside a listItem or tableCell/tableHeader, still anchor it
        anchorPositions.set(`¶${anchorIndex}`, pos + 1);
        anchorIndex++;
        return false;
      }

      // For table cells: descend so we hit paragraphs inside them
      // For doc/page/list/listItem/blockquote/table/tableRow: descend
      return true;
    });

    const targetPos = anchorPositions.get(anchorId);
    if (targetPos === undefined) return;

    const clampedPos = Math.min(targetPos, doc.content.size);
    const { tr } = ed.state;
    const selection = TextSelection.create(doc, clampedPos);
    ed.view.dispatch(tr.setSelection(selection));

    // ProseMirror's scrollIntoView() only scrolls the editor element itself,
    // but the actual scroll container is .editor-canvas. Use the DOM
    // coordinates of the resolved position to scroll the correct container.
    const coords = ed.view.coordsAtPos(clampedPos);
    const scrollContainer = ed.view.dom.closest(".editor-canvas");
    if (scrollContainer) {
      const containerRect = scrollContainer.getBoundingClientRect();
      // Scroll so the target is ~1/3 from the top of the viewport
      const targetY = coords.top - containerRect.top + scrollContainer.scrollTop - containerRect.height / 3;
      scrollContainer.scrollTo({ top: targetY, behavior: "smooth" });
    }
    ed.view.focus();
  }, []);

  // ── AI analysis bubble handlers ──────────────────────────────────────────

  /** Open the left-margin AI analysis bubble for a clause indicator click.
   *  The bubble uses position:fixed (viewport-relative) so it never
   *  extends off-screen and doesn't require scrolling the document. */
  const handleOpenAnalysisBubble = useCallback(
    (anchorId: string) => {
      // User clicked an indicator — they've discovered the pattern.
      // Dismiss the completion card if it's showing.
      dismissCompletionCard();

      // Toggle off if clicking the same anchor — also exit focus mode
      if (analysisBubbleData?.anchorId === anchorId) {
        setAnalysisBubbleData(null);
        setFocusedClauseAnchorId(null);
        setFocusedClauseRange(null);
        setFocusedAnnotationIds(null);
        return;
      }

      const ed = editorForAnchorRef.current;
      if (!ed || ed.isDestroyed || !reviewResult) return;

      // Gather all findings for this anchor with their keys
      const keyedFindings: Array<{ finding: ReviewFinding; key: string }> = [];
      for (let i = 0; i < reviewResult.findings.length; i++) {
        const f = reviewResult.findings[i]!;
        if (f.anchorId === anchorId) {
          keyedFindings.push({ finding: f, key: findingKey(f, i) });
        }
      }
      if (keyedFindings.length === 0) return;

      // Compute VIEWPORT-relative position (for position:fixed bubble)
      const livePositions = buildLiveAnchorPositions(ed);
      const pos = livePositions.get(anchorId);
      if (pos === undefined) return;

      const canvas = ed.view.dom.closest(".editor-canvas") as HTMLElement | null;
      if (!canvas) return;

      const canvasRect = canvas.getBoundingClientRect();

      try {
        // Viewport-relative left: position bubble in the left margin.
        // Vertical centering is handled by CSS (top:50% + translateY(-50%)).
        // Prefer: bubble right edge sits 8px before the page left edge.
        // If the left margin is too narrow, overlap the page slightly
        // but keep at least 12px from the canvas edge.
        const BUBBLE_WIDTH = 340;
        const GAP = 12; // Match the 12px gap used by InlineAnnotationBubbles on the right
        const domAtPos = ed.view.domAtPos(pos + 1);
        const domNode =
          domAtPos.node instanceof HTMLElement
            ? domAtPos.node
            : domAtPos.node.parentElement;
        const page = domNode?.closest(".editor-page") as HTMLElement | null;

        let left: number;
        if (page) {
          const pageRect = page.getBoundingClientRect();
          const idealLeft = pageRect.left - BUBBLE_WIDTH - GAP;
          // If ideal position would go off-screen, pin to 12px from viewport left
          left = Math.max(12, idealLeft);
        } else {
          left = Math.max(12, canvasRect.left - BUBBLE_WIDTH - GAP);
        }

        const canvasTop = canvasRect.top;
        setAnalysisBubbleData({ anchorId, findings: keyedFindings, left, canvasTop });

        // Enter clause focus mode — compute clause range and gather annotations.
        // This dims non-focused bubbles on the right margin and dims non-focused
        // clauses in the document via ProseMirror decorations.
        if (anchorMapRef.current) {
          const range = getClauseRange(anchorId, ed, anchorMapRef.current);
          if (range) {
            setFocusedClauseAnchorId(anchorId);
            setFocusedClauseRange(range);
            const ids = getAnnotationIdsInRange(ed, range.from, range.to);
            setFocusedAnnotationIds(ids);
          }
        }
      } catch (err) {
        console.error("[clause-focus] Error in handleOpenAnalysisBubble:", err);
      }
    },
    [analysisBubbleData?.anchorId, reviewResult, dismissCompletionCard],
  );

  /** Close the AI analysis bubble — also exits focus mode. */
  const handleCloseAnalysisBubble = useCallback(() => {
    setAnalysisBubbleData(null);
    setFocusedClauseAnchorId(null);
    setFocusedClauseRange(null);
    setFocusedAnnotationIds(null);
  }, []);

  /** Dismiss finding from bubble — also closes the bubble and exits focus mode. */
  const handleBubbleDismiss = useCallback(
    (key: string) => {
      dismissFinding(key);
      setAnalysisBubbleData(null);
      setFocusedClauseAnchorId(null);
      setFocusedClauseRange(null);
      setFocusedAnnotationIds(null);
    },
    [dismissFinding],
  );

  /** Reopen a resolved finding from the bubble — stays in focus mode. */
  const handleBubbleReopen = useCallback(
    (key: string) => {
      reopenFinding(key);
    },
    [reopenFinding],
  );

  // Close the AI analysis bubble when the annotations panel toggles.
  // The bubble uses position:fixed with coordinates snapshotted at click time.
  // When the panel opens/closes the canvas shifts horizontally, making the
  // stored `left` value stale — the bubble stays at its old position until
  // something else forces a re-render. Closing it avoids the stale-position bug.
  useEffect(() => {
    if (analysisBubbleData) {
      setAnalysisBubbleData(null);
      setFocusedClauseAnchorId(null);
      setFocusedClauseRange(null);
      setFocusedAnnotationIds(null);
    }
    // Only react to panel toggle
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showComments]);

  // Trigger pulse animation when the completion card first appears.
  // Delayed slightly so ClauseIndicators has time to compute segment
  // positions (they depend on DOM layout via requestAnimationFrame).
  useEffect(() => {
    if (!showCompletionCard) return;
    const timer = setTimeout(() => setIndicatorsPulsing(true), 300);
    return () => clearTimeout(timer);
  }, [showCompletionCard]);

  // Hide quick summary card when analysis completes — either via the
  // completion card appearing (fresh analysis) or reviewStatus becoming
  // "success" (cached results loaded on mount / page refresh).
  useEffect(() => {
    if (showCompletionCard || reviewStatus === "success") {
      setShowQuickSummaryCard(false);
    }
  }, [showCompletionCard, reviewStatus]);

  // ── Provider refs ─────────────────────────────────────────────────────────
  //
  // The Y.Doc and HocuspocusProvider are created inside initProvider() which
  // is called from useEffect. This pattern is Strict Mode-safe: cleanup
  // destroys old instances, and re-mount calls initProvider() to create fresh
  // ones. Event handlers (onStatus, etc.) live inside the constructor so
  // setState calls happen naturally when the provider fires events.
  //
  // useEditor watches ydocRef.current via its deps array. On the first render
  // (before the effect runs) ydocRef.current is null, so useEditor creates a
  // temporary editor with a throwaway Y.Doc. When the effect sets the real
  // Y.Doc and a setState triggers a re-render, useEditor sees the dep change
  // and re-creates the editor with the real doc + provider.

  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const tokenRef = useRef<string>(collabToken);
  const retryCountRef = useRef(0);

  const isLocalOnly = !collabUrl;

  const initProvider = useCallback(() => {
    // Clean up any existing provider before creating a new one.
    providerRef.current?.destroy();
    ydocRef.current?.destroy();

    ydocRef.current = new Y.Doc();

    // Local-only mode: no collab server configured. The editor works with a
    // standalone Y.Doc — changes are not synced or persisted to the server.
    if (!collabUrl) {
      setStatus("connected");
      return null;
    }

    const provider = new HocuspocusProvider({
      url: collabUrl,
      name: contractId,
      document: ydocRef.current,
      token: tokenRef.current,

      onStatus({ status: s }) {
        if (s === "connected") {
          setStatus("connected");
          retryCountRef.current = 0;
        } else if (s === "connecting") {
          setStatus("connecting");
        }
      },

      onAuthenticationFailed() {
        // Token expired — fetch a fresh one and reconnect.
        fetchFreshToken(contractId).then((freshToken) => {
          if (freshToken) {
            tokenRef.current = freshToken;
            provider.disconnect();
            provider.connect();
          } else {
            setStatus("error");
          }
        });
      },

      onClose() {
        retryCountRef.current += 1;
        // After 3 failed connection attempts, show the error state.
        if (retryCountRef.current >= 3) {
          setStatus("error");
        }
      },
    });

    providerRef.current = provider;
    return provider;
  }, [collabUrl, contractId]);

  // Initialise on mount.
  useEffect(() => {
    initProvider();
    return () => {
      providerRef.current?.destroy();
      ydocRef.current?.destroy();
    };
    // initProvider is stable (useCallback with no deps that change)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Presence awareness subscription ─────────────────────────────────────
  // Subscribes to Hocuspocus awareness updates to render collaborator avatars
  // in the header. Filters out the local user (own clientId).
  // Re-subscribes when status changes so we pick up the fresh provider after
  // Strict Mode cleanup/re-mount or reconnection.
  useEffect(() => {
    const provider = providerRef.current;
    const awareness = provider?.awareness;
    if (!awareness) return;

    const aw = awareness; // narrowed non-null reference for the closure
    function updateCollaborators() {
      const states = aw.getStates();
      const others: Collaborator[] = [];
      states.forEach((state, clientId) => {
        if (clientId === aw.clientID) return; // skip self
        if (state.user?.name) {
          others.push({
            clientId,
            name: state.user.name,
            color: state.user.color ?? "#888",
          });
        }
      });
      setCollaborators(others);
    }

    awareness.on("change", updateCollaborators);
    updateCollaborators(); // initial state

    return () => {
      awareness.off("change", updateCollaborators);
    };
  }, [status]); // re-subscribe when provider status changes

  // ── Annotation sync via stateless messages ──────────────────────────────
  // When another collaborator mutates comments or redlines, they broadcast
  // an "annotations-changed" stateless message. We listen for it and
  // re-fetch both comments and redlines. Also re-fetch on reconnect to
  // catch any broadcasts missed during a brief disconnect.
  const refetchCommentsRef = useRef(refetchComments);
  refetchCommentsRef.current = refetchComments;
  const refetchRedlinesRef = useRef(refetchRedlines);
  refetchRedlinesRef.current = refetchRedlines;

  useEffect(() => {
    const provider = providerRef.current;
    if (!provider) return;

    const handleStateless = ({ payload }: { payload: string }) => {
      try {
        const msg = JSON.parse(payload);
        if (msg.type === "annotations-changed") {
          refetchCommentsRef.current();
          refetchRedlinesRef.current();
        }
      } catch (err) {
        console.warn("[collab] Malformed stateless message:", payload, err);
      }
    };

    provider.on("stateless", handleStateless);
    return () => {
      provider.off("stateless", handleStateless);
    };
  }, [status]); // re-subscribe when provider status changes (same as awareness)

  // Re-fetch annotations on reconnect to catch missed broadcasts.
  const prevStatusRef = useRef(status);
  useEffect(() => {
    if (prevStatusRef.current !== "connected" && status === "connected") {
      refetchCommentsRef.current();
      refetchRedlinesRef.current();
    }
    prevStatusRef.current = status;
  }, [status]);

  // ── Editor setup ────────────────────────────────────────────────────────

  const editor = useEditor(
    {
      // Required in Next.js: prevents Tiptap from rendering during SSR, which
      // would produce HTML that doesn't match the client hydration output.
      immediatelyRender: false,
      extensions: [
        StarterKit.configure({
          // Disable Tiptap's built-in undo/redo — Yjs/Hocuspocus manages this
          // via the Collaboration extension's own history stack, which is
          // CRDT-aware and safe for concurrent edits.
          // NOTE: Tiptap v3 renamed `history` to `undoRedo`.
          undoRedo: false,
          // Disable StarterKit's built-in Document node (content: "block+").
          // We replace it with PagedDocument below (content: "page+") so the
          // schema enforces doc → page+ at the ProseMirror level.
          document: false,
          // Disable StarterKit's stock Paragraph node — ParagraphFormatting
          // below replaces it with an extended version that carries lineHeight,
          // spacingBefore, spacingAfter, and fontSize attributes from .docx import.
          paragraph: false,
        }),
        // Extended paragraph node with rich formatting attrs (from .docx import).
        ParagraphFormatting,
        // Custom Document: doc → page+ (replaces StarterKit's doc → block+).
        // Must come before Collaboration so the schema is set up correctly
        // before Yjs tries to load saved content.
        PagedDocument,
        // Binds Tiptap's document to the shared Yjs document.
        // On the first render (before the effect creates the real doc),
        // ydocRef.current is null — use a throwaway Y.Doc as a placeholder.
        // useEditor re-creates when ydocRef.current changes (see deps below).
        Collaboration.configure({
          document: ydocRef.current ?? new Y.Doc(),
        }),
        // Renders remote collaborators' cursors and selections via yCursorPlugin.
        // Uses custom cursorBuilder/selectionBuilder (defined above) so the
        // rendered elements use our .collaboration-cursor__* CSS classes.
        // Only included when the provider is available (after initProvider runs).
        ...(providerRef.current?.awareness
          ? [
              Extension.create({
                name: "collaborationCursor",
                addProseMirrorPlugins() {
                  // Set local user info on the awareness instance so other
                  // clients can render our cursor name + color.
                  providerRef.current!.awareness!.setLocalStateField("user", {
                    name: userName,
                    color: getCursorColor(userId),
                  });
                  return [
                    yCursorPlugin(providerRef.current!.awareness!, {
                      cursorBuilder: buildCollaborationCursor,
                      selectionBuilder: buildCollaborationSelection,
                    }),
                  ];
                },
              }),
            ]
          : []),
        Placeholder.configure({
          placeholder: "Start writing your contract…",
        }),
        // ── Phase 1 additions ─────────────────────────────────────────────
        Underline,
        TextAlign.configure({ types: ["heading", "paragraph"] }),
        // TextStyle is a peer dep required by Color — provides the <span style>
        // wrapper that Color and Highlight write into.
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        TiptapLink.configure({
          // Don't open links on click in the editor — the user is editing, not
          // navigating. They can Ctrl+click or use the link popover to visit.
          openOnClick: false,
          // Automatically detect links typed or pasted in plain text.
          autolink: true,
        }),
        // Structural page node — replaces the flat pageBreak atom approach.
        // Each page is a fixed-height NodeView; the built-in pagination plugin
        // automatically moves overflowing blocks to the next page.
        Page,
        // Inline text formatting extensions — add font-size and font-family
        // attributes to TextStyle marks so the schema can store them from import.
        // FontFamily is schema-only in Phase 1 (not populated during import).
        FontSize,
        FontFamily,
        // ── Table extensions ──────────────────────────────────────────────
        Table.configure({
          resizable: true,
          allowTableNodeSelection: true,
        }),
        TableRow,
        TableCell,
        TableHeader,
        // Comment anchoring — marks text ranges with a commentId UUID.
        // The actual comment data lives in Postgres; only the anchor lives in the CRDT.
        CommentMark,
        // Redline marks — track insertions and deletions in suggesting mode.
        InsertionMark,
        DeletionMark,
        // Paste a URL onto selected text → wrap as hyperlink instead of replacing.
        PasteLinkOnSelection,
        // Tab stop node — renders <w:tab/> from .docx import as fixed-width
        // inline elements. Without this, tabs collapse to a single space in HTML.
        Tab,
      ],
      editorProps: {
        attributes: {
          class: "editor-content outline-none",
          "aria-label": "Contract editor",
          "aria-multiline": "true",
        },
      },

      onCreate({ editor: ed }) {
        // ── Migration: wrap legacy flat content in a page node ─────────────
        // If the document's first child is not a `page` node (e.g., a contract
        // created before the NodeView-per-page schema), wrap all content in a
        // single page. The pagination plugin will split it across pages on the
        // first render cycle.
        const firstChild = ed.state.doc.firstChild;
        if (firstChild && firstChild.type.name !== "page") {
          const { schema, doc } = ed.state;
          const pageType = schema.nodes["page"];
          if (pageType) {
            const allBlocks: ProseMirrorNode[] = [];
            doc.forEach((node) => allBlocks.push(node));
            const wrappedPage = pageType.create({}, allBlocks);
            ed.commands.setContent(
              { type: "doc", content: [wrappedPage.toJSON()] }
            );
          }
        }
      },
    },
    // Re-create the editor when the Yjs doc changes (e.g. after initProvider
    // runs in useEffect or on retry). ydocRef.current starts as null; the
    // first setStatus call from the provider triggers a re-render, at which
    // point ydocRef.current holds the real Y.Doc and useEditor re-creates.
    [ydocRef.current]
  );

  // Keep the anchor-navigation ref in sync with the current editor instance.
  editorForAnchorRef.current = editor;

  // ── Bidirectional nav: track which finding the cursor is inside ──────────
  // Listens to editor selection changes. On each change, walks the doc to
  // determine which ¶ anchor the cursor is in, then checks if any AI
  // finding references that anchor. Sets activeFindingAnchorId so the
  // corresponding card in the AI Review panel highlights + scrolls into view.
  useEffect(() => {
    if (!editor || editor.isDestroyed || !reviewResult) return;

    const findingAnchorIds = new Set(
      reviewResult.findings.map((f) => f.anchorId).filter(Boolean),
    );
    if (findingAnchorIds.size === 0) return;

    const handleSelectionUpdate = () => {
      const { from } = editor.state.selection;
      let anchorIndex = 1;
      let matchedAnchorId: string | null = null;

      editor.state.doc.descendants((node, pos) => {
        if (matchedAnchorId) return false;
        const type = node.type.name;

        if (type === "heading") {
          const end = pos + node.nodeSize;
          if (from >= pos && from < end) {
            const id = `¶${anchorIndex}`;
            if (findingAnchorIds.has(id)) matchedAnchorId = id;
          }
          anchorIndex++;
          return false;
        }

        if (type === "paragraph" && node.textContent.trim()) {
          const end = pos + node.nodeSize;
          if (from >= pos && from < end) {
            const id = `¶${anchorIndex}`;
            if (findingAnchorIds.has(id)) matchedAnchorId = id;
          }
          anchorIndex++;
          return false;
        }

        return true;
      });

      setActiveFindingAnchorId(matchedAnchorId);
    };

    editor.on("selectionUpdate", handleSelectionUpdate);
    return () => { editor.off("selectionUpdate", handleSelectionUpdate); };
  }, [editor, reviewResult]);

  // ── Pending import: apply sessionStorage content on first connect ────────
  //
  // When a .docx is uploaded from the dashboard (NewContractDialog), the import
  // API returns JSON that is stored in sessionStorage under the key
  // `pact-import-${contractId}` before navigating here. The editor opens
  // connected to an empty Hocuspocus doc, so we apply the pending content
  // on the first "connected" event, then clear the sessionStorage entry.
  //
  // SessionStorage format (set by NewContractDialog):
  //   { json: JSONContent, docDefaultFont: string | null }
  // Legacy format (plain JSONContent) is handled for backwards compatibility.
  //
  // We only apply if the Yjs document appears empty (one page, one empty block)
  // to avoid overwriting content that was already synced from a prior session.
  const importAppliedRef = useRef(false);

  // Tracks an active single-char deletion run in suggesting mode so consecutive
  // Backspace/Delete presses extend the same mark+bubble instead of creating new ones.
  interface DeletionRun {
    markId: string;              // UUID stored in the Tiptap DeletionMark attr
    dbIdPromise: Promise<string | null>; // resolves to DB redlines.id after POST
    direction: "backward" | "forward";
    accumulatedText: string;     // all chars deleted so far in this run
    nextCursorPos: number;       // expected cursor pos for the next press in this run
  }
  const deletionRunRef = useRef<DeletionRun | null>(null);
  const [docFont, setDocFont] = useState<string>(initialFontFamily);
  const [pageSetup, setPageSetup] = useState<{
    widthPx: number;
    heightPx: number;
    marginLeftPx: number;
    marginRightPx: number;
    marginTopPx: number;
    marginBottomPx: number;
  } | null>(null);

  // ── Font override: inject <style> imperatively to avoid hydration mismatch ──
  // The document-level font is stored in the DB and passed as a prop.
  // We inject it via a <style> element to override the default CSS.
  useEffect(() => {
    const styleId = `pact-editor-font-${contractId}`;
    const el = document.createElement("style");
    el.id = styleId;
    const safeFontName = docFont.replace(/"/g, '\\"');
    el.textContent = `.editor-page-content { font-family: "${safeFontName}", Georgia, "Times New Roman", serif; }`;
    document.head.appendChild(el);
    return () => { document.getElementById(styleId)?.remove(); };
  }, [docFont, contractId]);

  // ── Page setup CSS override ──────────────────────────────────────────────
  // Apply imported page dimensions and margins from the source .docx.
  // This ensures US Letter docs render at US Letter size, etc.
  useEffect(() => {
    if (!pageSetup) return;
    const styleId = `pact-editor-pagesetup-${contractId}`;
    const el = document.createElement("style");
    el.id = styleId;
    const contentHeight = pageSetup.heightPx - pageSetup.marginTopPx - pageSetup.marginBottomPx;
    el.textContent = [
      `.editor-page { max-width: ${pageSetup.widthPx}px; height: ${pageSetup.heightPx}px; }`,
      `.editor-page-content { padding: ${pageSetup.marginTopPx}px ${pageSetup.marginRightPx}px ${pageSetup.marginBottomPx}px ${pageSetup.marginLeftPx}px; }`,
      // Update the CSS custom property for pagination calculations.
      `:root { --editor-max-width: ${pageSetup.widthPx}px; --page-content-height: ${contentHeight}px; }`,
    ].join("\n");
    document.head.appendChild(el);
    return () => { document.getElementById(styleId)?.remove(); };
  }, [pageSetup, contractId]);

  useEffect(() => {
    if (status !== "connected" || !editor || importAppliedRef.current) return;

    const storageKey = `pact-import-${contractId}`;
    const pending = sessionStorage.getItem(storageKey);
    if (!pending) return;

    // Guard: only apply if the document is effectively empty — no meaningful
    // text content. Avoids clobbering content that was already synced.
    // We check textContent length rather than structural assumptions about
    // child counts, because the initial Yjs doc structure can vary depending
    // on Hocuspocus persistence state.
    const docText = editor.state.doc.textContent.trim();
    if (docText.length > 0) {
      // Document already has content (another tab or prior session synced it).
      sessionStorage.removeItem(storageKey);
      return;
    }

    try {
      const parsed = JSON.parse(pending) as
        | JSONContent
        | { json: JSONContent; docDefaultFont: string | null; pageSetup?: { widthPx: number; heightPx: number; marginLeftPx: number; marginRightPx: number; marginTopPx: number; marginBottomPx: number } | null };

      // Detect wrapper format vs legacy plain JSONContent.
      const isWrapped =
        parsed !== null &&
        typeof parsed === "object" &&
        "json" in parsed &&
        "docDefaultFont" in parsed;

      const json: JSONContent = isWrapped
        ? (parsed as { json: JSONContent }).json
        : (parsed as JSONContent);

      const font: string | null = isWrapped
        ? (parsed as { docDefaultFont: string | null }).docDefaultFont
        : null;

      console.log("[pact-import] applying content:", json.type, "children:", json.content?.length, "first child:", json.content?.[0]?.type, "blocks:", json.content?.[0]?.content?.length);
      editor.commands.setContent(json);
      if (font) setDocFont(font);

      // Apply page setup if present.
      if (isWrapped) {
        const ps = (parsed as { pageSetup?: typeof pageSetup }).pageSetup;
        if (ps) setPageSetup(ps);
      }
    } catch (err) {
      console.error("[pact-import] failed to apply content:", err);
    } finally {
      sessionStorage.removeItem(storageKey);
      importAppliedRef.current = true;
    }
  }, [status, editor, contractId]);

  // ── Import handler ──────────────────────────────────────────────────────

  const handleImport = useCallback(
    (json: JSONContent, docDefaultFont: string | null, importedPageSetup: { widthPx: number; heightPx: number; marginLeftPx: number; marginRightPx: number; marginTopPx: number; marginBottomPx: number } | null) => {
      if (!editor) return;
      // setContent replaces the entire document and triggers Yjs/Hocuspocus
      // to sync the new state to all connected clients (just this user in Phase 1).
      const success = editor.commands.setContent(json);
      if (!success) {
        console.error("[pact-import] setContent returned false — JSON may contain unregistered node types");
      }
      if (docDefaultFont) setDocFont(docDefaultFont);
      if (importedPageSetup) setPageSetup(importedPageSetup);
    },
    [editor]
  );

  // ── Font family change handler ──────────────────────────────────────────
  // PATCHes the DB, strips all inline fontFamily marks, updates local state.
  const handleFontFamilyChange = useCallback(
    async (newFont: string) => {
      if (!editor) return;

      // 1. Persist to DB.
      await fetch(`/api/contracts/${contractId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fontFamily: newFont }),
      });

      // 2. Strip all inline fontFamily marks from the document.
      //    Select the entire document, unset fontFamily, then restore the cursor.
      const { from, to } = editor.state.selection;
      editor
        .chain()
        .selectAll()
        .unsetFontFamily()
        .setTextSelection({ from, to })
        .run();

      // 3. Update local state (triggers CSS re-injection).
      setDocFont(newFont);
    },
    [editor, contractId]
  );

  // ── Export handler ──────────────────────────────────────────────────────
  // Lives here (not in the toolbar) so it can be called from the File menu.

  const handleExport = useCallback(async () => {
    if (!editor) return;
    const rawHtml = editor.getHTML();
    const html = stripPageWrappers(rawHtml);

    // html-docx-js-typescript is browser-only — loaded lazily to avoid SSR.
    const htmlDocx = await import("html-docx-js-typescript");

    // asBlob returns a Blob (in browser) or Buffer (in Node) depending on context.
    // We're always in a browser here (client component), so we cast to Blob.
    const blobOrBuffer = await htmlDocx.asBlob(
      `<!DOCTYPE html><html><body>${html}</body></html>`,
      { orientation: "portrait" }
    );
    const blob = blobOrBuffer as unknown as Blob;

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `contract-${contractId}.docx`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [editor, contractId]);

  // ── Retry handler ───────────────────────────────────────────────────────

  const handleRetry = useCallback(() => {
    setStatus("connecting");
    retryCountRef.current = 0;
    initProvider();
  }, [initProvider]);

  // ── Comment handlers ──────────────────────────────────────────────────

  /** Triggered by the floating context bar or toolbar comment button. */
  const handleStartComment = useCallback(() => {
    if (!editor) return;
    const { empty } = editor.state.selection;
    if (empty) return;

    // Generate a UUID for the anchor mark and apply it to the selection.
    const anchorMarkId = crypto.randomUUID();
    editor.chain().focus().setCommentMark({ commentId: anchorMarkId }).run();
    pendingAnchorRef.current = anchorMarkId;

    // Show the inline composer (positioned near the selection).
    setShowCompose(true);
  }, [editor]);

  /**
   * Compute viewport-relative position for a popover near the current
   * text selection. Uses `fixed` positioning so it renders above the
   * annotations panel (which is a sibling stacking context that
   * `absolute` + z-index can't escape).
   *
   * Returns null if the position can't be computed (no selection, no page).
   */
  const computeSelectionPopoverPosition = useCallback(
    (): { top: number; left: number; selectedText: string } | null => {
      if (!editor || !editor.view) return null;
      const { from, to, empty } = editor.state.selection;
      if (empty) return null;

      const selectedText = editor.state.doc.textBetween(from, to, " ");

      try {
        const view = editor.view;
        const startCoords = view.coordsAtPos(from);
        const endCoords = view.coordsAtPos(to);
        const domAtPos = view.domAtPos(from);
        const selNode =
          domAtPos.node instanceof HTMLElement
            ? domAtPos.node
            : domAtPos.node.parentElement;
        const page = selNode?.closest(".editor-page") as HTMLElement | null;
        if (!page) return null;

        const pageRect = page.getBoundingClientRect();
        const selectionMidY = (startCoords.top + endCoords.bottom) / 2;
        const top = selectionMidY;
        const left = pageRect.right + 48; // Offset past the context bar

        return { top, left, selectedText };
      } catch {
        return null;
      }
    },
    [editor],
  );

  /** Triggered by the Simplify button in the floating context bar. */
  const handleSimplify = useCallback(() => {
    const pos = computeSelectionPopoverPosition();
    if (!pos) return;

    // Mutual exclusivity: close clause chat if open.
    setShowClauseChatPopover(false);
    clauseChat.reset();

    setSimplifyPosition({ top: pos.top, left: pos.left });
    setShowSimplifyPopover(true);
    triggerSimplify(pos.selectedText);
  }, [computeSelectionPopoverPosition, triggerSimplify, clauseChat]);

  const handleCloseSimplify = useCallback(() => {
    setShowSimplifyPopover(false);
    resetSimplify();
  }, [resetSimplify]);

  // Store the ProseMirror selection range when clause chat opens so we
  // can render a decoration highlight even after the editor loses focus.
  const clauseChatSelectionRef = useRef<{ from: number; to: number } | null>(null);

  /** Triggered by the Ask AI button in the floating context bar. */
  const handleAskAI = useCallback(() => {
    if (!editor) return;
    const pos = computeSelectionPopoverPosition();
    if (!pos) return;

    // Capture the selection range before focus moves to the popover.
    const { from, to } = editor.state.selection;
    clauseChatSelectionRef.current = { from, to };

    // Mutual exclusivity: close simplify if open.
    setShowSimplifyPopover(false);
    resetSimplify();

    setClauseChatSelectedText(pos.selectedText);
    setClauseChatPosition({ top: pos.top, left: pos.left });
    setShowClauseChatPopover(true);
  }, [editor, computeSelectionPopoverPosition, resetSimplify]);

  const handleCloseClauseChat = useCallback(() => {
    clauseChatSelectionRef.current = null;
    setShowClauseChatPopover(false);
    clauseChat.reset();
  }, [clauseChat]);

  // Register a ProseMirror plugin that paints an inline decoration over the
  // stored selection range while the clause chat popover is open. This keeps
  // the text visually highlighted even after focus moves to the chat textarea.
  const clauseChatHighlightKey = useRef(new PluginKey("clauseChatHighlight"));
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    const range = clauseChatSelectionRef.current;
    if (!showClauseChatPopover || !range) {
      // Remove plugin if present.
      try {
        const existing = clauseChatHighlightKey.current.get(editor.state);
        if (existing) {
          editor.unregisterPlugin(clauseChatHighlightKey.current);
          editor.view.dispatch(editor.state.tr);
        }
      } catch {
        // Plugin not registered — nothing to remove.
      }
      return;
    }

    const plugin = new Plugin({
      key: clauseChatHighlightKey.current,
      props: {
        decorations(state) {
          const { from, to } = range;
          if (from >= to || to > state.doc.content.size) return DecorationSet.empty;
          return DecorationSet.create(state.doc, [
            Decoration.inline(from, to, {
              class: "clause-chat-selection-highlight",
            }),
          ]);
        },
      },
    });

    editor.registerPlugin(plugin);
    // Force a view update so the decoration renders immediately.
    editor.view.dispatch(editor.state.tr);

    return () => {
      if (editor.isDestroyed) return;
      try {
        editor.unregisterPlugin(clauseChatHighlightKey.current);
        editor.view.dispatch(editor.state.tr);
      } catch {
        // Editor may be destroyed during cleanup.
      }
    };
  }, [editor, showClauseChatPopover]);

  // ── Clause focus mode — ProseMirror decoration dimming ─────────────────
  // Uses a ProseMirror plugin with node decorations to dim blocks outside
  // the focused clause range. Decorations are part of ProseMirror's own
  // rendering pipeline, so they survive DOM re-renders (unlike inline styles
  // which get wiped when ProseMirror's MutationObserver re-renders nodes).
  const clauseFocusKeyRef = useRef(new PluginKey("clauseFocusDimming"));

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    if (!focusedClauseRange) {
      // Remove the plugin if it exists (no focus mode).
      try {
        editor.unregisterPlugin(clauseFocusKeyRef.current);
        editor.view.dispatch(editor.state.tr);
      } catch {
        // Plugin may not be registered.
      }
      return;
    }

    const { from, to } = focusedClauseRange;
    const pluginKey = clauseFocusKeyRef.current;

    // Build decorations: walk all top-level block nodes in each page.
    // Nodes outside [from, to) get .clause-dimmed, nodes inside get .clause-focused.
    const buildDecorations = (doc: typeof editor.state.doc) => {
      const decorations: Decoration[] = [];
      doc.descendants((node, pos) => {
        const name = node.type.name;

        // Only decorate direct children of page nodes (top-level blocks).
        // Skip the page and doc nodes themselves.
        if (name === "page" || name === "doc") return true;

        // For block nodes (paragraph, heading, table, blockquote, bulletList, orderedList):
        if (node.isBlock) {
          const nodeEnd = pos + node.nodeSize;
          const isInRange = pos >= from && pos < to;
          decorations.push(
            Decoration.node(pos, nodeEnd, {
              class: isInRange ? "clause-focused" : "clause-dimmed",
            }),
          );
          // Don't descend into block children (e.g. list items, table cells)
          // — the parent decoration covers the entire subtree visually.
          return false;
        }

        return true;
      });
      return DecorationSet.create(doc, decorations);
    };

    // Unregister any existing instance before registering a new one.
    try {
      editor.unregisterPlugin(pluginKey);
    } catch {
      // Not registered yet.
    }

    const plugin = new Plugin({
      key: pluginKey,
      state: {
        init(_, state) {
          return buildDecorations(state.doc);
        },
        apply(tr, oldDecorations) {
          // Rebuild on any doc change so positions stay accurate.
          if (tr.docChanged) return buildDecorations(tr.doc);
          return oldDecorations;
        },
      },
      props: {
        decorations(state) {
          return pluginKey.getState(state) as DecorationSet;
        },
      },
    });

    editor.registerPlugin(plugin);
    editor.view.dispatch(editor.state.tr);

    return () => {
      if (editor.isDestroyed) return;
      try {
        editor.unregisterPlugin(pluginKey);
        editor.view.dispatch(editor.state.tr);
      } catch {
        // Editor may be destroyed during cleanup.
      }
    };
  }, [editor, focusedClauseRange]);

  // ── Click-outside to exit focus mode ──────────────────────────────────
  // When in focus mode, clicking on the dimmed area exits focus mode.
  useEffect(() => {
    if (!editor || !focusedClauseRange) return;

    const handleEditorClick = () => {
      // Check if the current selection is outside the focused clause range
      const { from } = editor.state.selection;
      if (from < focusedClauseRange.from || from >= focusedClauseRange.to) {
        // Clicked outside focused clause — exit focus mode
        setAnalysisBubbleData(null);
        setFocusedClauseAnchorId(null);
        setFocusedClauseRange(null);
        setFocusedAnnotationIds(null);
      }
    };

    // Use a short delay to avoid racing with the clause indicator click
    const handleClick = () => {
      requestAnimationFrame(handleEditorClick);
    };

    const editorDom = editor.view.dom;
    editorDom.addEventListener("click", handleClick);
    return () => editorDom.removeEventListener("click", handleClick);
  }, [editor, focusedClauseRange]);

  /** Open the annotations panel directly to the AI Review tab.
   *  If already open on AI Review, close the panel (toggle behavior). */
  const handleOpenAiReview = useCallback(() => {
    if (showComments && panelInitialTab === "ai-review") {
      setShowComments(false);
      setPanelInitialTab("annotations");
    } else {
      setPanelInitialTab("ai-review");
      setShowComments(true);
    }
  }, [showComments, panelInitialTab]);

  /** Called when the inline compose card is submitted. */
  const handleSubmitNewComment = useCallback(
    async (body: string, visibility: "internal" | "external") => {
      if (!pendingAnchorRef.current) return;
      const commentId = await createComment(pendingAnchorRef.current, body, visibility);
      pendingAnchorRef.current = null;
      setShowCompose(false);
      if (commentId) {
        setActiveCommentId(commentId);
      }
    },
    [createComment]
  );

  /** Called when compose is cancelled — remove the anchor mark. */
  const handleCancelCompose = useCallback(() => {
    if (pendingAnchorRef.current && editor) {
      editor.chain().focus().unsetCommentMark({ commentId: pendingAnchorRef.current }).run();
      pendingAnchorRef.current = null;
    }
    setShowCompose(false);
  }, [editor]);

  // ── Redline accept/reject handlers ────────────────────────────────────
  // These manipulate the document AND call the API to update the DB.

  /** Accept a redline: keep the change, remove the mark. */
  /**
   * Find all redlines in the same group. If the redline has no groupId,
   * returns just that single redline. Used for atomic accept/reject.
   */
  const findGroupMembers = useCallback(
    (redlineId: string): Redline[] => {
      const redline = redlinesList.find((r) => r.id === redlineId);
      if (!redline) return [];
      if (!redline.groupId) return [redline];
      return redlinesList.filter((r) => r.groupId === redline.groupId);
    },
    [redlinesList]
  );

  /**
   * Apply the editor mutation for accepting a single redline (no DB call).
   * Operates on the given transaction so multiple group members can be
   * batched into one atomic ProseMirror transaction.
   */
  const applyAcceptMutation = useCallback(
    (redline: Redline, tr: Transaction) => {
      if (!editor) return;
      if (redline.changeType === "insert") {
        // Accept insertion: keep the text, remove the insertion mark.
        const markType = editor.state.schema.marks["insertionMark"];
        if (!markType) return;
        tr.doc.descendants((node, pos) => {
          if (!node.isText) return;
          const mark = node.marks.find(
            (m) => m.type === markType && m.attrs.redlineId === redline.markId
          );
          if (mark) tr.removeMark(pos, pos + node.nodeSize, mark);
        });
      } else if (redline.changeType === "delete") {
        // Accept deletion: remove the marked text entirely.
        const markType = editor.state.schema.marks["deletionMark"];
        if (!markType) return;
        const ranges: { from: number; to: number }[] = [];
        tr.doc.descendants((node, pos) => {
          if (!node.isText) return;
          const mark = node.marks.find(
            (m) => m.type === markType && m.attrs.redlineId === redline.markId
          );
          if (mark) ranges.push({ from: pos, to: pos + node.nodeSize });
        });
        // Delete in reverse order to maintain positions.
        for (let i = ranges.length - 1; i >= 0; i--) {
          tr.delete(ranges[i]!.from, ranges[i]!.to);
        }
      }
    },
    [editor]
  );

  /**
   * Apply the editor mutation for rejecting a single redline (no DB call).
   */
  const applyRejectMutation = useCallback(
    (redline: Redline, tr: Transaction) => {
      if (!editor) return;
      if (redline.changeType === "insert") {
        // Reject insertion: delete the inserted text.
        const markType = editor.state.schema.marks["insertionMark"];
        if (!markType) return;
        const ranges: { from: number; to: number }[] = [];
        tr.doc.descendants((node, pos) => {
          if (!node.isText) return;
          const mark = node.marks.find(
            (m) => m.type === markType && m.attrs.redlineId === redline.markId
          );
          if (mark) ranges.push({ from: pos, to: pos + node.nodeSize });
        });
        for (let i = ranges.length - 1; i >= 0; i--) {
          tr.delete(ranges[i]!.from, ranges[i]!.to);
        }
      } else if (redline.changeType === "delete") {
        // Reject deletion: keep the text, just remove the deletion mark.
        const markType = editor.state.schema.marks["deletionMark"];
        if (!markType) return;
        tr.doc.descendants((node, pos) => {
          if (!node.isText) return;
          const mark = node.marks.find(
            (m) => m.type === markType && m.attrs.redlineId === redline.markId
          );
          if (mark) tr.removeMark(pos, pos + node.nodeSize, mark);
        });
      }
    },
    [editor]
  );

  const handleAcceptRedline = useCallback(
    async (redlineId: string) => {
      if (!editor) return;
      const members = findGroupMembers(redlineId);
      if (members.length === 0) return;

      // Apply all mutations in a single ProseMirror transaction for atomic undo.
      // Process deletions first (they remove text), then insertions (they keep text).
      // This ordering ensures position stability within the transaction.
      const { tr } = editor.state;
      const deletions = members.filter((m) => m.changeType === "delete");
      const insertions = members.filter((m) => m.changeType === "insert");
      for (const ins of insertions) applyAcceptMutation(ins, tr);
      for (const del of deletions) applyAcceptMutation(del, tr);
      editor.view.dispatch(tr);

      // Resolve all group members in the DB.
      await Promise.all(members.map((m) => acceptRedlineApi(m.id)));
    },
    [editor, findGroupMembers, applyAcceptMutation, acceptRedlineApi]
  );

  /** Reject a redline (or replace group): revert the change, remove marks. */
  const handleRejectRedline = useCallback(
    async (redlineId: string) => {
      if (!editor) return;
      const members = findGroupMembers(redlineId);
      if (members.length === 0) return;

      // Apply all mutations in a single ProseMirror transaction.
      // Process insertions first (reject = delete inserted text), then deletions
      // (reject = keep original text, remove mark).
      const { tr } = editor.state;
      const insertions = members.filter((m) => m.changeType === "insert");
      const deletions = members.filter((m) => m.changeType === "delete");
      for (const ins of insertions) applyRejectMutation(ins, tr);
      for (const del of deletions) applyRejectMutation(del, tr);
      editor.view.dispatch(tr);

      // Resolve all group members in the DB.
      await Promise.all(members.map((m) => rejectRedlineApi(m.id)));
    },
    [editor, findGroupMembers, applyRejectMutation, rejectRedlineApi]
  );

  /** Bulk accept — accept all pending redlines. */
  const handleBulkAccept = useCallback(async () => {
    const pending = redlinesList.filter((r) => r.status === "pending");
    // Track already-processed group IDs to avoid double-processing group members.
    const processedGroups = new Set<string>();
    for (const r of pending) {
      if (r.groupId && processedGroups.has(r.groupId)) continue;
      if (r.groupId) processedGroups.add(r.groupId);
      await handleAcceptRedline(r.id);
    }
  }, [redlinesList, handleAcceptRedline]);

  /** Bulk reject — reject all pending redlines. */
  const handleBulkReject = useCallback(async () => {
    const pending = redlinesList.filter((r) => r.status === "pending");
    const processedGroups = new Set<string>();
    for (const r of pending) {
      if (r.groupId && processedGroups.has(r.groupId)) continue;
      if (r.groupId) processedGroups.add(r.groupId);
      await handleRejectRedline(r.id);
    }
  }, [redlinesList, handleRejectRedline]);

  /**
   * Withdraw a redline — the proposing party retracts their own suggestion.
   * Document effect mirrors Reject: insertion text is deleted, deletion mark
   * is removed. The DB status is set to "withdrawn" (not "rejected").
   */
  const handleWithdrawRedline = useCallback(
    async (redlineId: string) => {
      if (!editor) return;
      // Withdraw mirrors reject for document mutations (revert the change).
      const members = findGroupMembers(redlineId);
      if (members.length === 0) return;

      const { tr } = editor.state;
      const insertions = members.filter((m) => m.changeType === "insert");
      const deletions = members.filter((m) => m.changeType === "delete");
      for (const ins of insertions) applyRejectMutation(ins, tr);
      for (const del of deletions) applyRejectMutation(del, tr);
      editor.view.dispatch(tr);

      await Promise.all(members.map((m) => withdrawRedlineApi(m.id)));
    },
    [editor, findGroupMembers, applyRejectMutation, withdrawRedlineApi]
  );

  // ── Editor mode switching ──────────────────────────────────────────────

  const handleModeChange = useCallback(
    (mode: EditorMode) => {
      setEditorMode(mode);
      if (!editor) return;
      if (mode === "viewing") {
        editor.setEditable(false);
      } else {
        editor.setEditable(true);
      }
    },
    [editor]
  );

  // ── Suggesting mode: intercept keystrokes ──────────────────────────────
  // In suggesting mode, deletions become DeletionMarks and insertions
  // become InsertionMarks. We use Tiptap's handleKeyDown to intercept.
  //
  // Two key behaviours:
  //   1. Insertion coalescing: consecutive typed chars reuse the same
  //      InsertionMark + DB redline instead of creating one per char.
  //   2. Backspace over own insertion: actually deletes the char and
  //      shrinks the insertion redline, rather than wrapping in a DeletionMark.

  // Tracks the active insertion run so consecutive keystrokes coalesce.
  interface InsertionRun {
    markId: string;                      // UUID stored in the Tiptap InsertionMark attr
    dbId: string | null;                 // DB redlines.id (null while first POST is in-flight)
    dbIdPromise: Promise<string | null>; // resolves after first POST
    groupId: string | null;              // non-null when this insertion is part of a replace
  }
  const insertionRunRef = useRef<InsertionRun | null>(null);

  // Stable ref so the keystroke handler always sees the latest redlines
  // without needing redlinesList in the useEffect dependency array.
  const redlinesListRef = useRef(redlinesList);
  redlinesListRef.current = redlinesList;

  useEffect(() => {
    if (!editor || editorMode !== "suggesting") return;

    // Reset insertion run when effect re-mounts (e.g. mode switch).
    insertionRunRef.current = null;

    // ── Helpers ────────────────────────────────────────────────────────

    /** Find an insertionMark on the resolved ProseMirror node, if any. */
    const findInsertionMark = (node: ProseMirrorNode | null | undefined) => {
      if (!node?.isText) return null;
      const markType = editor.state.schema.marks["insertionMark"];
      return node.marks.find((m) => m.type === markType) ?? null;
    };

    /** Find a deletionMark on the resolved ProseMirror node, if any. */
    const findDeletionMark = (node: ProseMirrorNode | null | undefined) => {
      if (!node?.isText) return null;
      const markType = editor.state.schema.marks["deletionMark"];
      return node.marks.find((m) => m.type === markType) ?? null;
    };

    /**
     * Collect the full text span of a contiguous insertionMark with a given
     * redlineId, starting from a known position inside it.
     */
    const getInsertionText = (markId: string): string => {
      const markType = editor.state.schema.marks["insertionMark"];
      if (!markType) return "";
      let text = "";
      editor.state.doc.descendants((node) => {
        if (!node.isText) return;
        const mark = node.marks.find(
          (m) => m.type === markType && m.attrs.redlineId === markId
        );
        if (mark) text += node.text ?? "";
      });
      return text;
    };

    // ── Main handler ──────────────────────────────────────────────────

    const handleKeyDown = (_view: unknown, event: KeyboardEvent) => {
      // Don't intercept modifier combos (Ctrl+C, Cmd+Z, etc.)
      if (event.ctrlKey || event.metaKey || event.altKey) return false;

      const { from, to, empty } = editor.state.selection;

      // ── Backspace / Delete ──────────────────────────────────────────
      if (event.key === "Backspace" || event.key === "Delete") {
        if (!empty) {
          // Selected text — wrap in deletion mark
          const selectedText = editor.state.doc.textBetween(from, to);
          const markId = crypto.randomUUID();
          editor.chain()
            .focus()
            .setDeletionMark({ redlineId: markId, authorName: authorDisplayName })
            .run();

          createRedline({
            markId,
            changeType: "delete",
            originalText: selectedText,
            proposedText: selectedText,
          });

          // Deselect but don't actually delete
          editor.commands.setTextSelection(to);
          // Selection delete breaks any active insertion run.
          insertionRunRef.current = null;
          event.preventDefault();
          return true;
        }

        // ── Backspace (no selection) ──────────────────────────────────
        if (event.key === "Backspace" && from > 0) {
          // ── Table cell boundary guard ──────────────────────────────────
          // Prevent Backspace at the start of a table cell from crossing
          // into the previous cell, which would create a corrupted redline.
          const $backFrom = editor.state.doc.resolve(from);
          const backCellDepth = findCellDepth($backFrom);
          if (backCellDepth !== null && from === $backFrom.start(backCellDepth)) {
            return true;
          }

          const charBefore = editor.state.doc.textBetween(from - 1, from);
          if (!charBefore) return false; // paragraph boundary

          const { doc, schema } = editor.state;
          const resolved = doc.resolve(from);
          const nodeBefore = resolved.nodeBefore;

          // Check if the char we're about to delete is part of an InsertionMark.
          // If so, actually delete it (undo our own insert) instead of creating
          // a DeletionMark.
          const insertMark = findInsertionMark(nodeBefore);
          if (insertMark) {
            const insMarkId = insertMark.attrs.redlineId as string;

            // Actually remove the character from the document.
            const { tr } = editor.state;
            tr.delete(from - 1, from);
            editor.view.dispatch(tr);

            // Check what's left of this insertion after deleting.
            const remainingText = getInsertionText(insMarkId);

            if (remainingText.length === 0) {
              // Insertion is now empty — remove the mark and delete the DB redline.
              editor.commands.unsetInsertionMark({ redlineId: insMarkId });
              // Find the DB id for this markId.
              const run = insertionRunRef.current;
              if (run && run.markId === insMarkId && run.dbId) {
                deleteRedline(run.dbId);
              } else if (run && run.markId === insMarkId && run.dbIdPromise) {
                run.dbIdPromise.then((id) => { if (id) deleteRedline(id); });
              } else {
                const existing = redlinesListRef.current.find((r) => r.markId === insMarkId);
                if (existing) deleteRedline(existing.id);
              }
              insertionRunRef.current = null;
            } else {
              // Update the DB with the shrunk text.
              const run = insertionRunRef.current;
              if (run && run.markId === insMarkId) {
                if (run.dbId) {
                  extendInsertion(run.dbId, remainingText);
                } else {
                  run.dbIdPromise.then((id) => {
                    if (id) extendInsertion(id, remainingText);
                  });
                }
              } else {
                const existing = redlinesListRef.current.find((r) => r.markId === insMarkId);
                if (existing) extendInsertion(existing.id, remainingText);
              }
            }

            event.preventDefault();
            return true;
          }

          // Not an insertion — normal deletion mark logic.
          const delMarkType = schema.marks["deletionMark"];
          if (!delMarkType) return false;

          // Check if the char to the right of cursor already has a deletionMark
          // → reuse its redlineId (extending the same run). But never extend a
          // deletion that belongs to a replace group — it would corrupt the
          // grouped pair.
          const rightNode = resolved.nodeAfter;
          const existingDelMark = findDeletionMark(rightNode);
          const canExtendDel = existingDelMark && !existingDelMark.attrs.groupId;

          const markId = canExtendDel
            ? (existingDelMark.attrs.redlineId as string)
            : crypto.randomUUID();

          // Apply mark + move cursor in one atomic transaction.
          const { tr: delTr } = editor.state;
          delTr.addMark(from - 1, from, delMarkType.create({ redlineId: markId, authorName: authorDisplayName }));
          delTr.setSelection(TextSelection.create(delTr.doc, from - 1));
          editor.view.dispatch(delTr);

          if (!canExtendDel) {
            createRedline({ markId, changeType: "delete", originalText: charBefore, proposedText: charBefore });
          }

          // Backspace breaks any active insertion run.
          insertionRunRef.current = null;
          event.preventDefault();
          return true;
        }

        // ── Delete key (no selection) ─────────────────────────────────
        if (event.key === "Delete") {
          // ── Table cell boundary guard ──────────────────────────────────
          // Prevent Delete at the end of a table cell from crossing into
          // the next cell, which would create a corrupted redline.
          const $delFrom = editor.state.doc.resolve(from);
          const delCellDepth = findCellDepth($delFrom);
          if (delCellDepth !== null && from === $delFrom.end(delCellDepth)) {
            return true;
          }

          const docSize = editor.state.doc.content.size;
          if (from < docSize - 1) {
            const charAfter = editor.state.doc.textBetween(from, from + 1);
            if (!charAfter) return false;

            const { doc, schema } = editor.state;
            const resolved = doc.resolve(from);
            const nodeAfter = resolved.nodeAfter;

            // Check if the char is part of an InsertionMark → actually delete.
            const insertMark = findInsertionMark(nodeAfter);
            if (insertMark) {
              const insMarkId = insertMark.attrs.redlineId as string;

              const { tr } = editor.state;
              tr.delete(from, from + 1);
              editor.view.dispatch(tr);

              const remainingText = getInsertionText(insMarkId);

              if (remainingText.length === 0) {
                editor.commands.unsetInsertionMark({ redlineId: insMarkId });
                const run = insertionRunRef.current;
                if (run && run.markId === insMarkId && run.dbId) {
                  deleteRedline(run.dbId);
                } else if (run && run.markId === insMarkId && run.dbIdPromise) {
                  run.dbIdPromise.then((id) => { if (id) deleteRedline(id); });
                } else {
                  const existing = redlinesListRef.current.find((r) => r.markId === insMarkId);
                  if (existing) deleteRedline(existing.id);
                }
                insertionRunRef.current = null;
              } else {
                const run = insertionRunRef.current;
                if (run && run.markId === insMarkId) {
                  if (run.dbId) {
                    extendInsertion(run.dbId, remainingText);
                  } else {
                    run.dbIdPromise.then((id) => {
                      if (id) extendInsertion(id, remainingText);
                    });
                  }
                } else {
                  const existing = redlinesListRef.current.find((r) => r.markId === insMarkId);
                  if (existing) extendInsertion(existing.id, remainingText);
                }
              }

              event.preventDefault();
              return true;
            }

            // Not an insertion — normal deletion mark logic.
            const delMarkType = schema.marks["deletionMark"];
            if (!delMarkType) return false;

            const leftNode = resolved.nodeBefore;
            const existingDelMark = findDeletionMark(leftNode);
            const canExtendDel = existingDelMark && !existingDelMark.attrs.groupId;

            const markId = canExtendDel
              ? (existingDelMark.attrs.redlineId as string)
              : crypto.randomUUID();

            const { tr: delTr } = editor.state;
            delTr.addMark(from, from + 1, delMarkType.create({ redlineId: markId, authorName: authorDisplayName }));
            delTr.setSelection(TextSelection.create(delTr.doc, from + 1));
            editor.view.dispatch(delTr);

            if (!canExtendDel) {
              createRedline({ markId, changeType: "delete", originalText: charAfter, proposedText: charAfter });
            }

            insertionRunRef.current = null;
            event.preventDefault();
            return true;
          }
        }

        return false;
      }

      // Handle Enter separately — let it go through (creates new paragraph)
      if (event.key === "Enter") {
        insertionRunRef.current = null;
        return false;
      }

      // ── Printable characters — wrap in insertion mark ───────────────
      if (event.key.length === 1) {
        // If there's a selection, first wrap it as a deletion and link
        // the upcoming insertion via a shared groupId (replace redline).
        let replaceGroupId: string | null = null;
        if (!empty) {
          const selectedText = editor.state.doc.textBetween(from, to);
          const delMarkId = crypto.randomUUID();
          replaceGroupId = crypto.randomUUID();
          editor.chain()
            .focus()
            .setDeletionMark({ redlineId: delMarkId, authorName: authorDisplayName, groupId: replaceGroupId })
            .run();

          createRedline({
            markId: delMarkId,
            changeType: "delete",
            originalText: selectedText,
            proposedText: selectedText,
            groupId: replaceGroupId,
          });

          // Move cursor to end of selection
          editor.commands.setTextSelection(to);
          // Selection replacement breaks any active insertion run.
          insertionRunRef.current = null;
        }

        // Check if the char immediately to the left already carries an
        // insertionMark from the SAME author — if so, reuse it (coalesce
        // into one bubble). Different authors always get their own mark.
        const { doc } = editor.state;
        const resolved = doc.resolve(from);
        const leftNode = resolved.nodeBefore;
        const existingInsertMark = findInsertionMark(leftNode);

        const canCoalesce =
          existingInsertMark &&
          existingInsertMark.attrs.authorName === authorDisplayName;

        if (canCoalesce) {
          const insMarkId = existingInsertMark.attrs.redlineId as string;

          // Insert the char with the same mark. Unset deletionMark first
          // so stored marks don't carry it over from adjacent deleted text.
          editor.chain()
            .focus()
            .unsetMark('deletionMark')
            .setInsertionMark({ redlineId: insMarkId, authorName: authorDisplayName })
            .insertContent(event.key)
            .run();

          // Read the full insertion text from the document (handles cursor
          // in the middle of the insertion, not just appending at the end).
          const fullText = getInsertionText(insMarkId);

          // Update the DB redline with the extended text.
          const run = insertionRunRef.current;
          if (run && run.markId === insMarkId) {
            // Active run matches — use its DB id.
            if (run.dbId) {
              extendInsertion(run.dbId, fullText);
            } else {
              run.dbIdPromise.then((id) => {
                if (id) {
                  run.dbId = id;
                  extendInsertion(id, getInsertionText(insMarkId));
                }
              });
            }
          } else {
            // We're extending an existing insertion that isn't the active run
            // (e.g. clicked back into a previous insertion). Look up DB id.
            const existing = redlinesListRef.current.find((r) => r.markId === insMarkId);
            if (existing) {
              // Re-seat the insertion run ref so future keystrokes coalesce.
              insertionRunRef.current = {
                markId: insMarkId,
                dbId: existing.id,
                dbIdPromise: Promise.resolve(existing.id),
                groupId: existing.groupId,
              };
              extendInsertion(existing.id, fullText);
            }
          }
        } else {
          // No adjacent insertion (or different author) — start a new
          // insertion run. Unset deletionMark first so stored marks from
          // adjacent deleted text don't bleed into the new insertion.
          const markId = crypto.randomUUID();

          editor.chain()
            .focus()
            .unsetMark('deletionMark')
            .setInsertionMark({ redlineId: markId, authorName: authorDisplayName, groupId: replaceGroupId })
            .insertContent(event.key)
            .run();

          const dbIdPromise = createRedline({
            markId,
            changeType: "insert",
            proposedText: event.key,
            ...(replaceGroupId ? { groupId: replaceGroupId } : {}),
          });

          insertionRunRef.current = {
            markId,
            dbId: null,
            dbIdPromise,
            groupId: replaceGroupId,
          };

          // Resolve dbId eagerly so subsequent keystrokes can use it.
          dbIdPromise.then((id) => {
            const run = insertionRunRef.current;
            if (run && run.markId === markId) {
              run.dbId = id;
            }
          });
        }

        event.preventDefault();
        return true;
      }

      return false;
    };

    // Tiptap v3: use the editor's ProseMirror view directly
    const origHandler = editor.view.props.handleKeyDown;
    editor.view.setProps({
      handleKeyDown: (view, event) => {
        const result = handleKeyDown(view, event);
        if (result) return true;
        if (origHandler) return origHandler(view, event);
        return false;
      },
    });

    return () => {
      // Restore original handler on cleanup. When there was no prior handler,
      // explicitly remove ours so it doesn't linger (e.g., mode switches back).
      if (editor && !editor.isDestroyed) {
        if (origHandler) {
          editor.view.setProps({ handleKeyDown: origHandler });
        } else {
          editor.view.setProps({ handleKeyDown: undefined as never });
        }
      }
    };
  // NOTE: redlinesList is accessed via redlinesListRef (stable ref) so it does
  // NOT belong in this dependency array. Including it caused the handler to
  // re-install on every redline mutation, which reset insertionRunRef and broke
  // insertion coalescing (one redline per character instead of one per run).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, editorMode, authorDisplayName, createRedline, extendInsertion, deleteRedline]);

  /** Navigate the editor cursor to an annotation's mark in the document. */
  const handleNavigateToAnnotation = useCallback(
    (item: { type: "comment" | "redline"; markId: string; comment?: { anchorMarkId: string }; redline?: { markId: string; changeType: string } }) => {
      if (!editor || editor.isDestroyed) return;

      let markName: string;
      let attrName: string;
      let attrValue: string;

      if (item.type === "comment") {
        markName = "commentMark";
        attrName = "commentId";
        attrValue = item.comment?.anchorMarkId ?? item.markId;
      } else {
        const changeType = item.redline?.changeType ?? "insert";
        markName = changeType === "insert" ? "insertionMark" : "deletionMark";
        attrName = "redlineId";
        attrValue = item.redline?.markId ?? item.markId;
      }

      // Find the mark position in the document.
      const markType = editor.state.schema.marks[markName];
      if (!markType) return;

      let foundPos: number | null = null;
      editor.state.doc.descendants((node, pos) => {
        if (foundPos !== null) return false;
        if (!node.isText) return;
        const mark = node.marks.find(
          (m) => m.type === markType && m.attrs[attrName] === attrValue
        );
        if (mark) {
          foundPos = pos;
          return false;
        }
      });

      if (foundPos === null) return;

      // Place cursor and scroll into view.
      const { tr } = editor.state;
      const selection = TextSelection.create(editor.state.doc, foundPos);
      editor.view.dispatch(tr.setSelection(selection).scrollIntoView());
      editor.view.focus();
    },
    [editor]
  );

  /** Handle comment deletion — also remove the mark from the document. */
  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      const comment = commentsList.find((c) => c.id === commentId);
      if (comment && editor) {
        editor.chain().focus().unsetCommentMark({ commentId: comment.anchorMarkId }).run();
      }
      await deleteComment(commentId);
    },
    [editor, commentsList, deleteComment]
  );

  // ── Sync comment mark classes (active + resolved) with DOM ────────────
  // Runs whenever the active comment or comment list changes. Walks all
  // comment-mark spans in the editor DOM and toggles CSS classes:
  //   - `comment-mark--active`   on the span matching activeCommentId
  //   - `comment-mark--resolved` on spans whose comment is resolved
  useEffect(() => {
    if (!editor) return;

    let editorDom: Element;
    try {
      editorDom = editor.view.dom;
    } catch {
      return;
    }

    // Build a lookup: anchorMarkId → comment (for quick access).
    const commentByAnchor = new Map(
      commentsList.map((c) => [c.anchorMarkId, c])
    );

    // Find the anchorMarkId for the currently active comment.
    const activeAnchor = activeCommentId
      ? commentsList.find((c) => c.id === activeCommentId)?.anchorMarkId ?? null
      : null;

    const spans = editorDom.querySelectorAll<HTMLElement>("[data-comment-id]");
    for (const span of spans) {
      const markId = span.getAttribute("data-comment-id");
      if (!markId) continue;

      // Active class
      span.classList.toggle("comment-mark--active", markId === activeAnchor);

      // Resolved class
      const comment = commentByAnchor.get(markId);
      span.classList.toggle(
        "comment-mark--resolved",
        comment?.resolvedAt !== null && comment?.resolvedAt !== undefined
      );
    }
  }, [editor, activeCommentId, commentsList]);

  // ── Click-to-scroll: when user clicks a comment or redline mark ────────
  useEffect(() => {
    if (!editor) return;

    const handleClick = (event: Event) => {
      const target = event.target as HTMLElement;

      // Check for comment mark click
      const commentSpan = target.closest("[data-comment-id]");
      if (commentSpan) {
        const markCommentId = commentSpan.getAttribute("data-comment-id");
        if (markCommentId) {
          const comment = commentsList.find((c) => c.anchorMarkId === markCommentId);
          if (comment) {
            setActiveCommentId(comment.id);
            setActiveRedlineId(null);
          }
        }
        return;
      }

      // Check for redline mark click
      const redlineSpan = target.closest("[data-redline-id]");
      if (redlineSpan) {
        const markRedlineId = redlineSpan.getAttribute("data-redline-id");
        if (markRedlineId) {
          const redline = redlinesList.find((r) => r.markId === markRedlineId);
          if (redline) {
            setActiveRedlineId(redline.id);
            setActiveCommentId(null);
          }
        }
        return;
      }
    };

    let editorDom: Element;
    try {
      editorDom = editor.view.dom;
    } catch {
      return;
    }
    editorDom.addEventListener("click", handleClick);
    return () => editorDom.removeEventListener("click", handleClick);
  }, [editor, commentsList, redlinesList]);

  // ── Render ──────────────────────────────────────────────────────────────

  if (status === "error") {
    return <EditorError onRetry={handleRetry} />;
  }

  return (
    <TooltipProvider>
      <div className="flex flex-col h-screen overflow-hidden bg-white">

        {/* ── Sticky chrome: header + menu bar + toolbar + optional bars ──────
         *   Wrapped in a single sticky div so ALL three rows stay visible
         *   as the user scrolls the document canvas below.
         *   z-30 sits above the editor canvas (z-0) and link popovers (z-10).
         * ─────────────────────────────────────────────────────────────────── */}
        <div className="sticky top-0 z-30 flex-none bg-white">

        {/* ── 1. Header (Google Docs-style title bar) ───────────────────────── */}
        {/*
         * Layout mirrors Google Docs:
         *   Left  — logo icon (links to dashboard) + two-line title area
         *             Line 1: editable document title
         *             Line 2: star / bookmark + autosave status
         *   Right — icon circle buttons (history, comments) + Share pill + avatar
         *
         * The Editing mode chip has moved to the toolbar (far right) to match
         * Google Docs' placement. Status is now under the title, not on the right.
         */}
        <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-white px-3">

          {/* Left: Pact icon + two-line title area */}
          <div className="flex min-w-0 items-center gap-1">
            {/* Pact logo — links to dashboard */}
            <Link
              href="/dashboard"
              aria-label="Go to dashboard"
              className="flex h-10 shrink-0 items-center justify-center rounded-lg px-1 transition-colors hover:bg-[var(--background)]"
            >
              <Image src="/logo-black.png" alt="Pact" width={46} height={18} className="h-[18px] w-auto" priority />
            </Link>

            {/* Two-line area: title on top, star + autosave below */}
            <div className="flex min-w-0 flex-col">
              <InlineTitleEditor
                contractId={contractId}
                initialTitle={initialTitle}
              />
              <div className="flex items-center gap-1.5 mt-0.5">
                {/* Star/bookmark — static placeholder (Phase 2: persist to DB) */}
                <button
                  aria-label="Star document"
                  className="leading-none text-[var(--text-quaternary)] transition-colors hover:text-[var(--text-secondary)]"
                >
                  <Star size={11} />
                </button>
                {/* Autosave status line — replaces the old right-side status dot */}
                <span className="text-[11px] leading-none text-[var(--text-tertiary)]">
                  {status === "connected" ? "All changes saved" : "Saving…"}
                </span>
              </div>
            </div>
          </div>

          {/* Right: icon circle buttons + Share pill + user avatar */}
          <div className="flex shrink-0 items-center gap-0.5">
            {/* Version history icon button — static (Phase 2: version history) */}
            {/* Bigger (h-10 w-10) for more visual breathing room */}
            <button
              aria-label="Version history"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--background)] hover:text-foreground"
            >
              <Clock size={18} />
            </button>

            {/* Comments icon button — toggles the right panel */}
            {/* Bigger (h-10 w-10) and clearly padded to declutter the right side */}
            <button
              onClick={() => {
                if (showComments && panelInitialTab !== "annotations") {
                  // Panel is open on AI Review — switch to annotations instead of closing
                  setPanelInitialTab("annotations");
                } else {
                  setPanelInitialTab("annotations");
                  setShowComments((v) => !v);
                }
              }}
              aria-label="Toggle comments panel"
              aria-pressed={showComments}
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full transition-colors",
                showComments
                  ? "bg-[var(--toolbar-btn-active)] text-primary"
                  : "text-[var(--text-secondary)] hover:bg-[var(--background)] hover:text-foreground",
              )}
            >
              <MessageSquare size={18} />
            </button>

            {/* Collaborator presence avatars — show other connected users */}
            {collaborators.length > 0 && (
              <div className="ml-1 flex items-center -space-x-1.5" aria-label="Connected collaborators">
                {collaborators.slice(0, 5).map((c) => (
                  <div
                    key={c.clientId}
                    title={c.name}
                    className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[10px] font-semibold text-white"
                    style={{ backgroundColor: c.color }}
                  >
                    {c.name[0]?.toUpperCase() ?? "?"}
                  </div>
                ))}
                {collaborators.length > 5 && (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[var(--background)] text-[10px] font-semibold text-[var(--text-secondary)]">
                    +{collaborators.length - 5}
                  </div>
                )}
              </div>
            )}

            {/* Share — primary CTA pill (GDocs-style).
             *  Opens the ShareDialog to invite team members or counterparties.
             *  Hidden for external/counterparty users — they cannot share the contract.
             *
             *  Button style per DESIGN.md: editor action pill uses --toolbar-btn-active
             *  (sage chip) as background with text-primary (dark green), NOT white.
             *  Radius: rounded-lg (not rounded-full — labeled buttons use rounded-lg).
             */}
            {!isExternal && (
              <button
                onClick={() => setShareDialogOpen(true)}
                className="ml-3 inline-flex shrink-0 items-center gap-2 rounded-lg bg-primary text-primary-foreground hover:bg-[#15372a] hover:scale-[1.01] px-4 py-1.5 text-sm font-medium transition-all duration-150 active:scale-[0.98] shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
              >
                Share
              </button>
            )}

            {/* User avatar dropdown — sign out + email display */}
            <DropdownMenu>
              <DropdownMenuTrigger className="ml-2 flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground outline-none ring-offset-background transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                {(userName[0] ?? userEmail[0] ?? "?").toUpperCase()}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <div className="truncate px-2 py-1.5 text-xs text-[var(--text-secondary)]">
                  {userEmail}
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="cursor-pointer"
                  onClick={() =>
                    signOut({
                      fetchOptions: { onSuccess: () => router.push("/login") },
                    })
                  }
                >
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* ── 2. Menu bar ───────────────────────────────────────────────── */}
        <EditorMenuBar
          editor={editor}
          contractId={contractId}
          contractTitle={initialTitle}
          orgId={orgId}
          showRuler={showRuler}
          showComments={showComments}
          onToggleRuler={() => setShowRuler((v) => !v)}
          onToggleComments={() => {
            if (showComments && panelInitialTab !== "annotations") {
              setPanelInitialTab("annotations");
            } else {
              setPanelInitialTab("annotations");
              setShowComments((v) => !v);
            }
          }}
          onToggleFindReplace={() => setShowFindReplace((v) => !v)}
          onExport={handleExport}
        />

        {/* ── 3. Toolbar ────────────────────────────────────────────────── */}
        <EditorToolbar
          editor={editor}
          contractId={contractId}
          docFont={docFont}
          onFontFamilyChange={handleFontFamilyChange}
          onImport={handleImport}
          onExport={handleExport}
          onAddComment={handleStartComment}
          editorMode={editorMode}
          onModeChange={handleModeChange}
          onOpenAiReview={handleOpenAiReview}
          reviewStatus={reviewStatus}
          reviewStale={reviewStale}
        />

        {/* ── 4. Find & Replace bar (conditional) ──────────────────────── */}
        {showFindReplace && (
          <FindReplaceBar
            editor={editor}
            onClose={() => setShowFindReplace(false)}
          />
        )}

        {/* ── 5. Ruler (conditional) ───────────────────────────────────── */}
        {showRuler && <EditorRuler />}

        {/* ── 5b. AI Triage bar — hidden pending UX redesign ────────── */}
        {/* TODO: re-enable with updated UX — feature code preserved in TriageSummaryBar.tsx
        {!triageBarDismissed && redlinesList.length > 0 && (
          <TriageSummaryBar
            status={triageStatus}
            triageCounts={triageCounts}
            errorMessage={triageErrorMessage}
            onAnalyze={() => analyzeTriage(["triage"])}
            onDismiss={() => setTriageBarDismissed(true)}
            activeFilter={triageFilter}
            onFilterChange={setTriageFilter}
          />
        )}
        */}

        </div>{/* end sticky chrome wrapper */}

        {/* ── External-notice banner ────────────────────────────────────── */}
        {/* Shown only when the current user is a counterparty/external invitee.
         *  Rendered outside the sticky chrome wrapper so it scrolls with the
         *  page content rather than occupying permanent chrome space.
         *  The banner dismisses itself via localStorage on first close.
         */}
        {isExternal && orgName && (
          <ExternalNoticeBanner
            contractId={contractId}
            orgName={orgName}
          />
        )}

        {/* ── 6. Main content: canvas + optional comments panel ─────────── */}
        <div className="flex flex-1 overflow-hidden">
          <div className="editor-canvas relative flex-1 overflow-y-auto">
            {/* Party confirmation — floating card over the canvas */}
            {showPartyConfirmation && (
              <PartyConfirmationDialog
                contractId={contractId}
                initialParties={null}
                existingContractType={null}
                onConfirm={() => setShowPartyConfirmation(false)}
                onPartiesConfirmed={() => {
                  setPartiesConfirmed(true);
                  setShowPartyConfirmation(false);
                  if (quickScanData) {
                    setShowQuickSummaryCard(true);
                  }
                }}
                onQuickScanReady={(data) => setQuickScanData(data)}
              />
            )}
            {/* pb-[160px]: bottom space lives here (not on .editor-canvas) because
              * padding-bottom on an overflow:auto flex child is excluded from the
              * scroll height in Chrome — the user would never see the gap. */}
            <div className="pb-[160px]">
              {status === "connecting" && !editor ? (
                <EditorSkeleton />
              ) : (
                <EditorContent editor={editor} />
              )}
            </div>

            {/* Table toolbar — floating bar above active table */}
            {editor && <TableToolbar editor={editor} />}

            {/* Floating context bar — appears on text selection, right of page */}
            {!showCompose && !showClauseChatPopover && (
              <FloatingContextBar
                editor={editor}
                onAddComment={handleStartComment}
                onSimplify={handleSimplify}
                onAskAI={handleAskAI}
              />
            )}

            {/* Inline comment composer — floating card near selection */}
            {showCompose && editor && (
              <InlineCommentComposer
                editor={editor}
                authorName={authorDisplayName}
                onSubmit={handleSubmitNewComment}
                onCancel={handleCancelCompose}
                isExternal={isExternal}
              />
            )}

            {/* Left-margin clause indicators for AI review */}
            <ClauseIndicators
              editor={editor}
              reviewResult={reviewResult}
              anchorMap={anchorMap}
              dismissedFindings={dismissedFindings}
              appliedFindings={appliedFindings}
              reviewStatus={reviewStatus}
              onIndicatorClick={handleOpenAnalysisBubble}
              pulse={indicatorsPulsing}
              onPulseComplete={() => setIndicatorsPulsing(false)}
            />


            {/* Persistent margin bubbles for comments + redlines */}
            <InlineAnnotationBubbles
              editor={editor}
              comments={commentsList}
              redlines={redlinesList}
              activeAnnotationId={activeCommentId ?? activeRedlineId}
              panelOpen={showComments}
              focusedAnnotationIds={focusedAnnotationIds}
              onSetActive={(id, type) => {
                if (type === "comment") {
                  setActiveCommentId(id);
                  setActiveRedlineId(null);
                } else if (type === "redline") {
                  setActiveRedlineId(id);
                  setActiveCommentId(null);
                } else {
                  setActiveCommentId(null);
                  setActiveRedlineId(null);
                }
              }}
              onResolveComment={resolveComment}
              onReplyComment={addReply}
              onAcceptRedline={handleAcceptRedline}
              onRejectRedline={handleRejectRedline}
              onReplyRedline={addRedlineReply}
              isExternal={isExternal}
            />
          </div>

          {showComments && (
            <AnnotationsPanel
              onClose={() => { setShowComments(false); setPanelInitialTab("annotations"); }}
              isExternal={isExternal}
              initialTab={panelInitialTab}
              comments={commentsList}
              commentsLoading={commentsLoading}
              activeCommentId={activeCommentId}
              onResolveComment={resolveComment}
              onDeleteComment={handleDeleteComment}
              onReplyComment={addReply}
              redlines={redlinesList}
              redlinesLoading={redlinesLoading}
              activeRedlineId={activeRedlineId}
              onAcceptRedline={handleAcceptRedline}
              onRejectRedline={handleRejectRedline}
              onWithdrawRedline={handleWithdrawRedline}
              onReplyRedline={addRedlineReply}
              onBulkAccept={handleBulkAccept}
              onBulkReject={handleBulkReject}
              onNavigate={handleNavigateToAnnotation}
              contractId={contractId}
              quickScan={quickScanData}
              reviewResult={reviewResult}
              anchorMap={anchorMap}
              reviewStatus={reviewStatus}
              reviewErrorMessage={reviewErrorMessage}
              dismissedFindings={dismissedFindings}
              appliedFindings={appliedFindings}
              reviewCounts={reviewCounts}
              onAnalyzeReview={() => {
                if (!partiesConfirmed) {
                  setShowPartyConfirmation(true);
                  return;
                }
                analyzeReview();
              }}
              partiesConfirmed={partiesConfirmed}
              onApplyFinding={handleApplyFinding}
              onAcceptRiskFinding={dismissFinding}
              onReopenFinding={reopenFinding}
              onGoToAnchor={handleGoToAnchor}
              activeFindingAnchorId={activeFindingAnchorId}
              isStale={reviewStale}
              analysisCreatedAt={analysisCreatedAt}
              analysisHistory={analysisHistory}
              selectedAnalysisId={selectedAnalysisId}
              isViewingHistory={isViewingHistory}
              partyMap={contractPartyMap}
              onRunDelta={runDeltaReview}
              onRunFull={analyzeReview}
              onSelectAnalysis={selectAnalysis}
              triageBadgeMap={triageBadgeMap}
            />
          )}
        </div>

      </div>

      {/* ── ShareDialog ──────────────────────────────────────────────────── */}
      {/* Mounted unconditionally (hidden until open) so its fetch lifecycle
       *  is clean and it doesn't re-mount on every open.
       *  Only rendered for internal users — the Share button is already hidden
       *  for external users, but this is a belt-and-suspenders guard.
       */}
      {!isExternal && (
        <ShareDialog
          contractId={contractId}
          open={shareDialogOpen}
          onOpenChange={setShareDialogOpen}
        />
      )}
      {/* Left-margin quick summary card — shown after party confirmation */}
      {showQuickSummaryCard && !showCompletionCard && quickScanData && editor && (() => {
        const CARD_WIDTH = 320;
        const GAP = 12;
        const page = editor.view.dom.querySelector(".editor-page") as HTMLElement | null;
        const canvas = editor.view.dom.closest(".editor-canvas") as HTMLElement | null;
        if (!page) return null;
        const pageRect = page.getBoundingClientRect();
        const canvasRect = canvas?.getBoundingClientRect();
        const idealLeft = pageRect.left - CARD_WIDTH - GAP;
        const left = Math.max(12, idealLeft);
        const canvasTop = canvasRect?.top ?? 120;
        const canvasHeight = canvasRect?.height ?? (window.innerHeight - canvasTop);
        return (
          <AIQuickSummaryCard
            quickScan={quickScanData}
            reviewStatus={reviewStatus}
            onAnalyze={analyzeReview}
            onDismiss={() => setShowQuickSummaryCard(false)}
            left={left}
            canvasTop={canvasTop}
            canvasHeight={canvasHeight}
          />
        );
      })()}
      {/* Left-margin completion card — shown after fresh analysis completes */}
      {showCompletionCard && !analysisBubbleData && reviewCounts && editor && (() => {
        // Compute left position: same logic as the bubble — left of the first page.
        const CARD_WIDTH = 320;
        const GAP = 12;
        const page = editor.view.dom.querySelector(".editor-page") as HTMLElement | null;
        if (!page) return null;
        const pageRect = page.getBoundingClientRect();
        const idealLeft = pageRect.left - CARD_WIDTH - GAP;
        const left = Math.max(12, idealLeft);
        return (
          <AIReviewCompletionCard
            counts={reviewCounts}
            onDismiss={dismissCompletionCard}
            left={left}
          />
        );
      })()}
      {/* Left-margin AI analysis bubble — fixed viewport position */}
      {analysisBubbleData && (
        <AIAnalysisBubble
          findings={analysisBubbleData.findings}
          position={{ left: analysisBubbleData.left, canvasTop: analysisBubbleData.canvasTop }}
          appliedFindings={appliedFindings}
          dismissedFindings={dismissedFindings}
          onApply={handleApplyFinding}
          onDismiss={handleBubbleDismiss}
          onReopen={handleBubbleReopen}
          onClose={handleCloseAnalysisBubble}
          contractId={contractId}
          contractType={quickScanData?.contractType ?? null}
        />
      )}
      {/* Simplify popover — fixed position to render above annotations panel */}
      {showSimplifyPopover && simplifyPosition && (
        <SimplifyPopover
          top={simplifyPosition.top}
          left={simplifyPosition.left}
          status={simplifyStatus}
          streamedText={simplifyStreamedText}
          result={simplifyResult}
          error={simplifyError}
          cached={simplifyCached}
          onClose={handleCloseSimplify}
        />
      )}
      {showClauseChatPopover && clauseChatPosition && (
        <ClauseChatPopover
          top={clauseChatPosition.top}
          left={clauseChatPosition.left}
          selectedText={clauseChatSelectedText}
          messages={clauseChat.messages}
          status={clauseChat.status}
          streamingText={clauseChat.streamingText}
          error={clauseChat.error}
          onSendMessage={clauseChat.sendMessage}
          onClose={handleCloseClauseChat}
        />
      )}
    </TooltipProvider>
  );
}
