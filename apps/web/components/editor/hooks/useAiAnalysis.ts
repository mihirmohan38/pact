/**
 * useAiAnalysis — fetches and caches AI analysis results for a contract.
 *
 * Provides:
 *   - `triageMap`: Map of redline markId -> triage category (needsReview/standard/cosmetic)
 *   - `reviewResult`: Parsed ContractReviewResult from the review feature
 *   - `anchorMap`: Maps paragraph anchor IDs to Tiptap node positions
 *   - `analyze()`: trigger a fresh triage analysis (calls POST /api/contracts/[id]/ai/analyze)
 *   - `analyzeReview()`: trigger a fresh contract review (calls POST with features: ["review"])
 *   - Status tracking: idle -> loading -> success/error
 *
 * On mount, the hook checks for cached results via GET /ai/cached. If a
 * cache hit exists for the current docVersion (or a stale fallback from a
 * previous docVersion), the triageMap and/or reviewResult are populated
 * immediately — no Claude call needed. Stale results include a staleness
 * flag so the UI can show a "Document changed since last review" banner.
 *
 * Finding actions (dismissed/applied) are persisted to the DB so they
 * survive page refresh. They reset on re-analysis (clean slate).
 *
 * Triage data is keyed by redline `changeId` (which is the markId in Tiptap).
 * Review data uses paragraph anchor IDs (e.g., "¶13") for position mapping.
 */

import { useState, useCallback, useRef, useEffect } from "react";
import { markAiReviewUsed } from "../EditorToolbar";

// ─── Types ──────────────────────────────────────────────────────────────────────

export type TriageCategory = "needsReview" | "standard" | "cosmetic";

export interface TriageItem {
  changeId: string;
  changeType: string;
  category: TriageCategory;
  summary: string;
  rationale: string;
  clauseRef: {
    section: string;
    title: string;
    startText: string;
  };
}

interface TriageResult {
  needsReview: TriageItem[];
  standard: TriageItem[];
  cosmetic: TriageItem[];
}

// ─── Contract Review types ──────────────────────────────────────────────────────

export type ReviewSeverity = "critical" | "notable" | "informational";
export type ReviewCategory = "risk" | "one_sided" | "missing" | "vague" | "consistency" | "delete";
export type Negotiability = "high" | "medium" | "low" | "none";
export type OverallRisk = "high" | "medium" | "low";
export type EscalateToTag = "legal" | "privacy" | "compliance" | "fincrime" | "finance" | "engineering" | "security" | "commercial";

export interface ReviewFinding {
  anchorId: string;
  clause: string;
  severity: ReviewSeverity;
  category: ReviewCategory;
  finding: string;
  rationale: string;
  negotiability: Negotiability;
  customerData: boolean;
  escalateTo: EscalateToTag[];
  currentLanguage: string | null;
  suggestedLanguage: string | null;
  insertAfter: string | null;
}

/**
 * v2 review result: findings only.
 * contractType, overallRisk, executiveSummary → provided by quick scan.
 * acceptable → derived client-side in Phase 3 walkthrough.
 */
export interface ContractReviewResult {
  findings: ReviewFinding[];
}

export type AnchorMap = Record<string, {
  path: number[];
  nodeType: string;
  textOffset: number;
}>;

// ─── Shared types ───────────────────────────────────────────────────────────────

// AiFeatureType is defined in packages/db but we inline it to avoid hard coupling
// when the worktree may not have the full AI schema yet.
type AiFeatureType = string;

export interface AiAnalysisResult {
  feature: AiFeatureType;
  analysisId?: string;
  result: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  cached: boolean;
  stale?: boolean;
  createdAt?: string | null;
  findingActions?: Record<string, "dismissed" | "applied"> | null;
}

export interface AiAnalysisError {
  feature: AiFeatureType;
  error: string;
  code?: number;
}

export type AiAnalysisStatus = "idle" | "loading" | "success" | "error";

export interface ReviewCounts {
  critical: number;
  notable: number;
  informational: number;
  total: number;
}

export interface UseAiAnalysisReturn {
  /** Current status of the analysis */
  status: AiAnalysisStatus;
  /** Map of redline markId -> triage info */
  triageMap: Map<string, TriageItem & { category: TriageCategory }>;
  /** Triage summary counts */
  triageCounts: { needsReview: number; standard: number; cosmetic: number; total: number };
  /** All raw results from the API */
  results: AiAnalysisResult[];
  /** Any errors from the API */
  errors: AiAnalysisError[];
  /** Error message if status is "error" */
  errorMessage: string | null;
  /** Trigger a fresh triage analysis */
  analyze: (features?: AiFeatureType[]) => Promise<void>;
  /** Clear results and reset to idle */
  reset: () => void;

  // ── Contract Review ───────────────────────────────────────────────────────
  /** Status specific to the review feature (independent of triage) */
  reviewStatus: AiAnalysisStatus;
  /** Parsed contract review result */
  reviewResult: ContractReviewResult | null;
  /** Maps paragraph anchor IDs to Tiptap node positions */
  anchorMap: AnchorMap | null;
  /** Error message specific to review */
  reviewErrorMessage: string | null;
  /** Trigger a fresh contract review analysis */
  analyzeReview: () => Promise<void>;
  /** Set of dismissed finding anchorIds */
  dismissedFindings: Set<string>;
  /** Set of applied finding anchorIds */
  appliedFindings: Set<string>;
  /** Dismiss a finding by key */
  dismissFinding: (key: string) => void;
  /** Mark a finding as applied by key */
  markFindingApplied: (key: string) => void;
  /** Reopen a previously dismissed or applied finding by key */
  reopenFinding: (key: string) => void;
  /** Computed review finding counts (excluding dismissed) */
  reviewCounts: ReviewCounts | null;
  /** Whether the current results are stale (document changed since analysis) */
  stale: boolean;
  /** Whether the completion card should be shown (analysis just finished, user hasn't clicked an indicator yet) */
  showCompletionCard: boolean;
  /** Dismiss the completion card (user clicked ✕ or interacted with a finding) */
  dismissCompletionCard: () => void;
  /** ISO timestamp of when the analysis was created */
  analysisCreatedAt: string | null;
}

// ─── Finding Key ──────────────────────────────────────────────────────────────

/**
 * Unique key for a finding within a findings array. Multiple findings can
 * share the same anchorId (e.g., two missing-clause findings on ¶27).
 * The index in the original findings array guarantees uniqueness.
 *
 * Format: `anchorId:category:index` — e.g., `¶27:missing:0`, `¶27:missing:1`.
 * The index is the position in `reviewResult.findings[]`, which is stable
 * within a session (findings reset on re-analysis).
 */
export function findingKey(finding: { anchorId: string; category: string }, index: number): string {
  return `${finding.anchorId}:${finding.category}:${index}`;
}

// ─── SSE Stream Reader ───────────────────────────────────────────────────────────

/**
 * Read an SSE response stream from the analyze endpoint.
 *
 * The analyze route returns SSE for cache misses (to keep the Vercel
 * connection alive during long Claude calls). This reader extracts the
 * final `result` event payload, which has the same shape as the old
 * JSON response ({ docVersion, results, errors, anchorMap?, ... }).
 *
 * Events:
 *   :ping             — keep-alive (ignored)
 *   { type: "status" } — progress update (ignored for now)
 *   { type: "result" } — final analysis result
 *   { type: "done" }   — stream complete
 *   { type: "error" }  — pipeline error
 */
async function readAnalyzeStream(
  response: Response,
  signal?: AbortSignal,
): Promise<{
  docVersion: string;
  results: AiAnalysisResult[];
  errors: AiAnalysisError[];
  anchorMap?: AnchorMap;
  warning?: string;
}> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let resultData: Record<string, unknown> | null = null;

  try {
    while (true) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");

      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });

      // SSE events are separated by double newlines.
      const parts = buffer.split("\n\n");
      // Last part may be incomplete — keep it in the buffer.
      buffer = parts.pop()!;

      for (const part of parts) {
        // Skip SSE comments (keep-alive pings).
        if (part.startsWith(":")) continue;

        // Extract data from `data: {...}` lines.
        const dataMatch = part.match(/^data:\s*(.+)$/m);
        if (!dataMatch?.[1]) continue;

        const event = JSON.parse(dataMatch[1]) as { type: string; data?: Record<string, unknown>; error?: string };

        if (event.type === "result" && event.data) {
          resultData = event.data;
        } else if (event.type === "error") {
          throw new Error(event.error ?? "Analysis failed");
        }
        // "status" and "done" events are ignored — we just wait for "result".
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!resultData) {
    throw new Error("Analysis stream ended without a result");
  }

  return resultData as {
    docVersion: string;
    results: AiAnalysisResult[];
    errors: AiAnalysisError[];
    anchorMap?: AnchorMap;
    warning?: string;
  };
}

// ─── Helpers ─────────────────────────────────────────────────────────────────────

/** Build triage map + counts from an API results array. */
function buildTriageData(apiResults: AiAnalysisResult[]): {
  map: Map<string, TriageItem & { category: TriageCategory }>;
  counts: { needsReview: number; standard: number; cosmetic: number; total: number };
} {
  const triageResult = apiResults.find((r) => r.feature === "triage");
  if (!triageResult) {
    return { map: new Map(), counts: { needsReview: 0, standard: 0, cosmetic: 0, total: 0 } };
  }

  const triage = triageResult.result as TriageResult;
  const map = new Map<string, TriageItem & { category: TriageCategory }>();

  for (const item of triage.needsReview ?? []) {
    map.set(item.changeId, { ...item, category: "needsReview" });
  }
  for (const item of triage.standard ?? []) {
    map.set(item.changeId, { ...item, category: "standard" });
  }
  for (const item of triage.cosmetic ?? []) {
    map.set(item.changeId, { ...item, category: "cosmetic" });
  }

  return {
    map,
    counts: {
      needsReview: (triage.needsReview ?? []).length,
      standard: (triage.standard ?? []).length,
      cosmetic: (triage.cosmetic ?? []).length,
      total: map.size,
    },
  };
}

/** Extract review result from API results array. */
function extractReviewResult(apiResults: AiAnalysisResult[]): ContractReviewResult | null {
  const reviewResult = apiResults.find((r) => r.feature === "review");
  if (!reviewResult) return null;
  return reviewResult.result as ContractReviewResult;
}

/** Compute review finding counts, excluding dismissed findings. */
function computeReviewCounts(
  result: ContractReviewResult | null,
  dismissed: Set<string>,
): ReviewCounts | null {
  if (!result) return null;

  let critical = 0;
  let notable = 0;
  let informational = 0;

  for (let i = 0; i < result.findings.length; i++) {
    const f = result.findings[i]!;
    if (dismissed.has(findingKey(f, i))) continue;
    switch (f.severity) {
      case "critical":
        critical++;
        break;
      case "notable":
        notable++;
        break;
      case "informational":
        informational++;
        break;
    }
  }

  return { critical, notable, informational, total: critical + notable + informational };
}

// ─── Hook ────────────────────────────────────────────────────────────────────────

export function useAiAnalysis(contractId: string): UseAiAnalysisReturn {
  // ── Triage state ──────────────────────────────────────────────────────────
  const [status, setStatus] = useState<AiAnalysisStatus>("idle");
  const [results, setResults] = useState<AiAnalysisResult[]>([]);
  const [errors, setErrors] = useState<AiAnalysisError[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [triageMap, setTriageMap] = useState<Map<string, TriageItem & { category: TriageCategory }>>(new Map());
  const [triageCounts, setTriageCounts] = useState({ needsReview: 0, standard: 0, cosmetic: 0, total: 0 });

  // ── Review state ──────────────────────────────────────────────────────────
  const [reviewStatus, setReviewStatus] = useState<AiAnalysisStatus>("idle");
  const [reviewResult, setReviewResult] = useState<ContractReviewResult | null>(null);
  const [anchorMap, setAnchorMap] = useState<AnchorMap | null>(null);
  const [reviewErrorMessage, setReviewErrorMessage] = useState<string | null>(null);
  const [dismissedFindings, setDismissedFindings] = useState<Set<string>>(new Set());
  const [appliedFindings, setAppliedFindings] = useState<Set<string>>(new Set());

  // ── Staleness state ───────────────────────────────────────────────────────
  const [stale, setStale] = useState(false);

  // ── Completion card state ────────────────────────────────────────────────
  // Shown when analysis completes (loading → success), dismissed when user
  // clicks a clause indicator or manually closes the card.
  const [showCompletionCard, setShowCompletionCard] = useState(false);
  const [analysisCreatedAt, setAnalysisCreatedAt] = useState<string | null>(null);
  const [analysisId, setAnalysisId] = useState<string | null>(null);

  // Abort controllers for cancelling in-flight requests.
  const triageAbortRef = useRef<AbortController | null>(null);
  const reviewAbortRef = useRef<AbortController | null>(null);

  // Debounce timer for persisting finding actions.
  const persistTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Refs for the latest finding state — needed inside the debounced persist
  // callback to avoid stale closures.
  const dismissedRef = useRef(dismissedFindings);
  dismissedRef.current = dismissedFindings;
  const appliedRef = useRef(appliedFindings);
  appliedRef.current = appliedFindings;
  const analysisIdRef = useRef(analysisId);
  analysisIdRef.current = analysisId;

  // ── Computed review counts ────────────────────────────────────────────────
  const reviewCounts = computeReviewCounts(reviewResult, dismissedFindings);

  // ── Persist finding actions (debounced) ─────────────────────────────────
  const persistFindingActions = useCallback(() => {
    if (persistTimeoutRef.current) clearTimeout(persistTimeoutRef.current);
    persistTimeoutRef.current = setTimeout(async () => {
      const currentAnalysisId = analysisIdRef.current;
      if (!currentAnalysisId) return;

      // v2 format: object values with { action, note? } — matches FindingAction type
      // and the PATCH endpoint's Zod schema.
      const actions: Record<string, { action: "dismissed" | "applied" }> = {};
      for (const id of dismissedRef.current) actions[id] = { action: "dismissed" };
      for (const id of appliedRef.current) actions[id] = { action: "applied" };

      try {
        const res = await fetch(`/api/contracts/${contractId}/ai/findings`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ analysisId: currentAnalysisId, actions }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          console.error("[persist-finding-actions] PATCH failed:", res.status, errBody);
        }
      } catch (err) {
        console.error("[persist-finding-actions] Network error:", err);
      }
    }, 500);
  }, [contractId]);

  // ── Auto-load cached results on mount ─────────────────────────────────────

  useEffect(() => {
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch(`/api/contracts/${contractId}/ai/cached?includeAnchors=true`, {
          signal: controller.signal,
        });
        if (!res.ok) return;

        const data = await res.json();
        const cachedResults: AiAnalysisResult[] = data.results ?? [];
        if (cachedResults.length === 0) return;

        // Populate triage data if available.
        const { map, counts } = buildTriageData(cachedResults);
        if (map.size > 0) {
          setStatus((current) => {
            if (current === "idle") {
              setResults(cachedResults);
              setTriageMap(map);
              setTriageCounts(counts);
              return "success";
            }
            return current;
          });
        }

        // Populate review data if available.
        const cachedReview = extractReviewResult(cachedResults);
        if (cachedReview) {
          const reviewEntry = cachedResults.find((r) => r.feature === "review");

          if (data.anchorMap) setAnchorMap(data.anchorMap);
          setStale(reviewEntry?.stale ?? false);
          setAnalysisCreatedAt(reviewEntry?.createdAt ?? null);
          setAnalysisId(reviewEntry?.analysisId ?? null);

          // Restore persisted finding actions from DB.
          // The server's normalizeFindingActions adds a "review:" prefix to
          // bare keys (e.g., "¶27:missing:0" → "review:¶27:missing:0"), but
          // the frontend uses bare keys (from findingKey()). Strip the prefix
          // on restore so the keys match what computeClauseStatuses expects.
          // Also handles v1 (string values) vs v2 (object values) formats.
          if (reviewEntry?.findingActions) {
            const dismissed = new Set<string>();
            const applied = new Set<string>();
            for (const [rawKey, value] of Object.entries(reviewEntry.findingActions)) {
              // Strip "review:" or "pre_signing:" prefix added by normalizeFindingActions
              const key = rawKey.replace(/^(review|pre_signing):/, "");
              const action = typeof value === "string" ? value : (value as { action: string })?.action;
              if (action === "dismissed") dismissed.add(key);
              if (action === "applied") applied.add(key);
            }
            setDismissedFindings(dismissed);
            setAppliedFindings(applied);
          }

          setReviewStatus((current) => {
            if (current === "idle") {
              setReviewResult(cachedReview);
              return "success";
            }
            return current;
          });

          // Show completion card if user hasn't interacted with any findings yet.
          // If findingActions is empty, they haven't clicked any indicator — still
          // need the coaching moment.
          const hasInteracted = reviewEntry?.findingActions
            && Object.keys(reviewEntry.findingActions).length > 0;
          if (!hasInteracted) {
            setShowCompletionCard(true);
          }
        }
      } catch {
        // Silently ignore — cache miss or network error.
      }
    })();

    return () => controller.abort();
  }, [contractId]);

  // ── Triage analysis trigger ───────────────────────────────────────────────

  const analyze = useCallback(async (features?: AiFeatureType[]) => {
    triageAbortRef.current?.abort();
    const controller = new AbortController();
    triageAbortRef.current = controller;

    setStatus("loading");
    setErrorMessage(null);

    try {
      const body: Record<string, unknown> = {};
      if (features) body.features = features;

      const res = await fetch(`/api/contracts/${contractId}/ai/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        setStatus("error");
        setErrorMessage(data.error ?? `Analysis failed (${res.status})`);
        return;
      }

      // The analyze route returns SSE for cache misses (to keep the Vercel
      // connection alive during long Claude calls) and JSON for cache hits.
      const contentType = res.headers.get("Content-Type") ?? "";
      const data = contentType.includes("text/event-stream")
        ? await readAnalyzeStream(res, controller.signal)
        : await res.json();

      const apiResults: AiAnalysisResult[] = data.results ?? [];
      const apiErrors: AiAnalysisError[] = data.errors ?? [];

      setResults(apiResults);
      setErrors(apiErrors);

      const { map, counts } = buildTriageData(apiResults);
      setTriageMap(map);
      setTriageCounts(counts);

      setStatus(apiErrors.length > 0 && apiResults.length === 0 ? "error" : "success");
      if (apiErrors.length > 0 && apiResults.length === 0) {
        setErrorMessage(apiErrors[0]?.error ?? "All features failed");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "Unknown error");
    }
  }, [contractId]);

  // ── Review analysis trigger ───────────────────────────────────────────────

  const analyzeReview = useCallback(async () => {
    reviewAbortRef.current?.abort();
    const controller = new AbortController();
    reviewAbortRef.current = controller;

    setReviewStatus("loading");
    setReviewErrorMessage(null);

    try {
      const res = await fetch(`/api/contracts/${contractId}/ai/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ features: ["review"] }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        setReviewStatus("error");
        setReviewErrorMessage(data.error ?? `Review failed (${res.status})`);
        return;
      }

      // The analyze route returns SSE for cache misses (to keep the Vercel
      // connection alive during long Claude calls) and JSON for cache hits.
      const contentType = res.headers.get("Content-Type") ?? "";
      const data = contentType.includes("text/event-stream")
        ? await readAnalyzeStream(res, controller.signal)
        : await res.json();

      const apiResults: AiAnalysisResult[] = data.results ?? [];
      const apiErrors: AiAnalysisError[] = data.errors ?? [];

      const review = extractReviewResult(apiResults);
      if (review) {
        setReviewResult(review);
        // Reset dismissed/applied on new analysis (clean slate).
        setDismissedFindings(new Set());
        setAppliedFindings(new Set());
        // Fresh analysis — not stale.
        setStale(false);
        setAnalysisCreatedAt(new Date().toISOString());

        const reviewEntry = apiResults.find((r) => r.feature === "review");
        setAnalysisId(reviewEntry?.analysisId ?? null);

        // Mark AI review as used — hides the first-time hint permanently.
        markAiReviewUsed();
      }

      if (data.anchorMap) {
        setAnchorMap(data.anchorMap);
      }

      const isSuccess = !(apiErrors.length > 0 && apiResults.length === 0);
      setReviewStatus(isSuccess ? "success" : "error");
      if (!isSuccess) {
        setReviewErrorMessage(apiErrors[0]?.error ?? "Review analysis failed");
      }
      // Show completion card on fresh analysis success — teaches users
      // about the left-margin clause indicators.
      if (isSuccess && review) {
        setShowCompletionCard(true);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setReviewStatus("error");
      setReviewErrorMessage(err instanceof Error ? err.message : "Unknown error");
    }
  }, [contractId]);

  // ── Completion card dismiss ──────────────────────────────────────────────

  const dismissCompletionCard = useCallback(() => {
    setShowCompletionCard(false);
  }, []);

  // ── Finding lifecycle actions ─────────────────────────────────────────────

  const dismissFinding = useCallback((anchorId: string) => {
    setDismissedFindings((prev) => {
      const next = new Set(prev);
      next.add(anchorId);
      return next;
    });
    persistFindingActions();
  }, [persistFindingActions]);

  const markFindingApplied = useCallback((anchorId: string) => {
    setAppliedFindings((prev) => {
      const next = new Set(prev);
      next.add(anchorId);
      return next;
    });
    persistFindingActions();
  }, [persistFindingActions]);

  const reopenFinding = useCallback((key: string) => {
    setDismissedFindings((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setAppliedFindings((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    persistFindingActions();
  }, [persistFindingActions]);

  // ── Reset ─────────────────────────────────────────────────────────────────

  const reset = useCallback(() => {
    triageAbortRef.current?.abort();
    reviewAbortRef.current?.abort();
    if (persistTimeoutRef.current) clearTimeout(persistTimeoutRef.current);
    setStatus("idle");
    setResults([]);
    setErrors([]);
    setErrorMessage(null);
    setTriageMap(new Map());
    setTriageCounts({ needsReview: 0, standard: 0, cosmetic: 0, total: 0 });
    setReviewStatus("idle");
    setReviewResult(null);
    setAnchorMap(null);
    setReviewErrorMessage(null);
    setDismissedFindings(new Set());
    setAppliedFindings(new Set());
    setStale(false);
    setAnalysisCreatedAt(null);
    setAnalysisId(null);
    setShowCompletionCard(false);
  }, []);

  return {
    // Triage
    status,
    triageMap,
    triageCounts,
    results,
    errors,
    errorMessage,
    analyze,
    reset,
    // Review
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
    // Staleness
    stale,
    analysisCreatedAt,
    // Completion card
    showCompletionCard,
    dismissCompletionCard,
  };
}
