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
  /**
   * UUID of the redline or comment mark this finding references.
   * Post-processed after Claude returns — Claude doesn't know mark UUIDs.
   * Null for findings that don't map to a specific mark (e.g. missing clauses).
   */
  linkedMarkId: string | null;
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

// ─── Analysis History types ──────────────────────────────────────────────────

export interface AnalysisHistoryEntry {
  id: string;
  analysisType: "full" | "delta";
  createdAt: string;
  findingCount: number;
  baselineDate: string | null;
  partyFilter: "counterparty" | "internal" | null;
  changeSummary: { redlinesAdded: number; commentsAdded: number; wordsChanged: number } | null;
  findingActions: Record<string, unknown>;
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

  // ── Analysis History & Delta Review ────────────────────────────────────────
  /** List of all past analyses for this contract, newest first */
  analysisHistory: AnalysisHistoryEntry[];
  /** ID of the currently selected historical analysis (null = current/latest) */
  selectedAnalysisId: string | null;
  /** True when viewing a historical analysis (not the latest). Finding actions should be read-only. */
  isViewingHistory: boolean;
  /** Fetch the analysis history list from the server */
  fetchHistory: () => Promise<void>;
  /** Select a historical analysis to view its results */
  selectAnalysis: (analysisId: string) => Promise<void>;
  /** Return to viewing the current (latest) analysis */
  clearHistorySelection: () => void;
  /** Run a delta review (incremental analysis of changes since a baseline) */
  runDeltaReview: (opts: { baselineDate?: Date; partyFilter?: "counterparty" | "internal" }) => Promise<void>;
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

// ─── Batch Polling ───────────────────────────────────────────────────────────────

/**
 * Poll GET /api/ai/jobs/[jobId] until the job reaches a terminal state.
 *
 * The batch API processes analysis asynchronously (minutes-scale). This
 * polls every 10 seconds and returns when status is "complete" or "failed".
 *
 * The polling endpoint itself checks Anthropic's batch status lazily —
 * no background process needed.
 */
async function pollForResults(
  jobId: string,
  options: {
    interval: number;
    clientTimeout: number;
    signal?: AbortSignal;
    onStatusChange?: (status: string, warning?: string) => void;
  },
): Promise<{
  status: "complete" | "failed";
  docVersion?: string;
  results?: AiAnalysisResult[];
  errors?: AiAnalysisError[];
  anchorMap?: AnchorMap;
  error?: string;
  warning?: string;
}> {
  const deadline = Date.now() + options.clientTimeout;

  while (Date.now() < deadline) {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");

    const res = await fetch(`/api/ai/jobs/${jobId}`, {
      ...(options.signal ? { signal: options.signal } : {}),
    });
    if (!res.ok) throw new Error(`Poll failed: ${res.status}`);

    const data = await res.json();

    if (data.status === "complete" || data.status === "failed") {
      return data;
    }

    // Notify caller of status changes (for UI updates).
    options.onStatusChange?.(data.status, data.warning);

    // Wait before next poll, respecting abort signal.
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, options.interval);
      options.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
    });
  }

  return { status: "failed", error: "Analysis timed out" };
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

  // ── Analysis history state ───────────────────────────────────────────────
  const [analysisHistory, setAnalysisHistory] = useState<AnalysisHistoryEntry[]>([]);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
  const [isViewingHistory, setIsViewingHistory] = useState(false);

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

  // ── Auto-load cached results on mount + resume polling for in-flight jobs ──

  useEffect(() => {
    const controller = new AbortController();

    (async () => {
      try {
        // Step 1: Load cached results (triage + review).
        const res = await fetch(`/api/contracts/${contractId}/ai/cached?includeAnchors=true`, {
          signal: controller.signal,
        });
        if (!res.ok) return;

        const data = await res.json();
        const cachedResults: AiAnalysisResult[] = data.results ?? [];

        if (cachedResults.length > 0) {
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

            // Don't show completion card for cached results — it's an
            // onboarding nudge that should only appear after a *fresh*
            // analysis completes (handleReviewResults sets it there).

            // Review is cached — no need to check for in-flight jobs.
            return;
          }
        }

        // Step 2: Check for in-flight jobs (user may have closed tab during analysis).
        // Only check if review is not already cached.
        const jobRes = await fetch(`/api/contracts/${contractId}/ai/active-job`, {
          signal: controller.signal,
        });
        if (!jobRes.ok) return;

        const jobData = await jobRes.json();
        if (!jobData.jobId) return;

        // Resume polling for this job.
        setReviewStatus("loading");
        const result = await pollForResults(jobData.jobId, {
          interval: 60_000,
          clientTimeout: 1_800_000,
          signal: controller.signal,
        });

        if (result.status === "complete") {
          handleReviewResults(result);
        } else {
          setReviewStatus("error");
          setReviewErrorMessage(result.error ?? "Analysis failed");
        }
      } catch {
        // Silently ignore — cache miss, network error, or aborted.
      }
    })();

    return () => controller.abort();
  }, [contractId]);

  // ── Fetch analysis history ───────────────────────────────────────────────
  // Defined here (before analyzeReview and the history useEffect) because
  // both depend on it. Must be a stable callback to avoid re-render loops.

  const fetchHistory = useCallback(async () => {
    try {
      const res = await fetch(`/api/contracts/${contractId}/ai/history`);
      if (!res.ok) return;
      const data = await res.json();
      setAnalysisHistory(data.analyses ?? []);
    } catch {
      // Silently ignore — history is non-critical UI enhancement.
    }
  }, [contractId]);

  // ── Fetch analysis history when review results are available ────────────
  // History is fetched lazily — only after we know the contract has at least
  // one review result (from cache or fresh analysis). This avoids an
  // unnecessary API call for contracts that have never been analyzed.

  useEffect(() => {
    if (reviewStatus === "success" && reviewResult) {
      void fetchHistory();
    }
  }, [reviewStatus, reviewResult, fetchHistory]);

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

      // Analyze route now always returns JSON (inline features complete on Vercel).
      const data = await res.json();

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

      const data = await res.json();

      // Cache hit (200) — handle immediately.
      if (!data.jobId) {
        handleReviewResults(data);
        // Refresh history to include the new analysis.
        void fetchHistory();
        return;
      }

      // Batch dispatch (202) — render any cached results, then poll for batch.
      if (data.anchorMap) setAnchorMap(data.anchorMap);

      const result = await pollForResults(data.jobId, {
        interval: 60_000,
        clientTimeout: 1_800_000, // 30 min UI-side safety net
        signal: controller.signal,
        onStatusChange: (status, warning) => {
          // Update UI status text during polling.
          if (status === "processing") {
            setReviewErrorMessage(null);
          }
          // Warning is informational only — keep polling.
          if (warning) {
            console.warn(`[ai-review] ${warning}`);
          }
        },
      });

      if (result.status === "complete") {
        handleReviewResults(result);
        // Refresh history to include the new analysis.
        void fetchHistory();
      } else {
        setReviewStatus("error");
        setReviewErrorMessage(result.error ?? "Analysis failed. Please try again.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setReviewStatus("error");
      setReviewErrorMessage(err instanceof Error ? err.message : "Unknown error");
    }
  }, [contractId, fetchHistory]);

  /** Shared handler for review results — used by both cache hit and poll completion. */
  function handleReviewResults(data: {
    results?: AiAnalysisResult[];
    errors?: AiAnalysisError[];
    anchorMap?: AnchorMap;
  }) {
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
  }

  // ── Completion card dismiss ──────────────────────────────────────────────

  const dismissCompletionCard = useCallback(() => {
    setShowCompletionCard(false);
  }, []);

  // ── Analysis history methods ────────────────────────────────────────────

  /**
   * Select a historical analysis to view its full results. Fetches the
   * analysis by ID and populates the review state with its findings.
   * Sets `isViewingHistory = true` so the UI can make finding actions
   * read-only (historical analyses shouldn't be mutated).
   */
  const selectAnalysis = useCallback(async (targetAnalysisId: string) => {
    if (targetAnalysisId === selectedAnalysisId) return;

    try {
      const res = await fetch(
        `/api/contracts/${contractId}/ai/analyses/${targetAnalysisId}`,
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        console.error("[select-analysis] Failed:", res.status, errData);
        return;
      }

      const data: AiAnalysisResult & {
        analysisType?: string;
        baselineDate?: string | null;
        partyFilter?: string | null;
        changeSummary?: Record<string, unknown> | null;
      } = await res.json();

      // Populate review state from the historical analysis.
      const review = data.result as ContractReviewResult | null;
      if (review) {
        setReviewResult(review);
      }

      // Restore finding actions from the historical analysis.
      if (data.findingActions) {
        const dismissed = new Set<string>();
        const applied = new Set<string>();
        for (const [rawKey, value] of Object.entries(data.findingActions)) {
          const key = rawKey.replace(/^(review|pre_signing):/, "");
          const action = typeof value === "string" ? value : (value as { action: string })?.action;
          if (action === "dismissed") dismissed.add(key);
          if (action === "applied") applied.add(key);
        }
        setDismissedFindings(dismissed);
        setAppliedFindings(applied);
      } else {
        setDismissedFindings(new Set());
        setAppliedFindings(new Set());
      }

      setSelectedAnalysisId(targetAnalysisId);
      setAnalysisCreatedAt(data.createdAt ?? null);
      setAnalysisId(data.analysisId ?? null);
      setStale(false); // Historical analyses are always "as-was"

      // Mark as viewing history if this isn't the current (latest) analysis.
      const isHistorical = targetAnalysisId !== analysisId;
      setIsViewingHistory(isHistorical);
    } catch (err) {
      console.error("[select-analysis] Network error:", err);
    }
  }, [contractId, selectedAnalysisId, analysisId]);

  /**
   * Return to viewing the current (latest) analysis. Clears the history
   * selection and reloads cached results to restore the latest state.
   */
  const clearHistorySelection = useCallback(() => {
    setSelectedAnalysisId(null);
    setIsViewingHistory(false);
    // Reload the current analysis from cache to restore latest state.
    // This re-triggers the mount effect logic without a full remount.
    (async () => {
      try {
        const res = await fetch(
          `/api/contracts/${contractId}/ai/cached?includeAnchors=true`,
        );
        if (!res.ok) return;
        const data = await res.json();
        const cachedResults: AiAnalysisResult[] = data.results ?? [];
        const cachedReview = extractReviewResult(cachedResults);
        if (cachedReview) {
          setReviewResult(cachedReview);
          const reviewEntry = cachedResults.find((r) => r.feature === "review");
          if (data.anchorMap) setAnchorMap(data.anchorMap);
          setStale(reviewEntry?.stale ?? false);
          setAnalysisCreatedAt(reviewEntry?.createdAt ?? null);
          setAnalysisId(reviewEntry?.analysisId ?? null);

          // Restore finding actions from the current analysis.
          if (reviewEntry?.findingActions) {
            const dismissed = new Set<string>();
            const applied = new Set<string>();
            for (const [rawKey, value] of Object.entries(reviewEntry.findingActions)) {
              const key = rawKey.replace(/^(review|pre_signing):/, "");
              const action = typeof value === "string" ? value : (value as { action: string })?.action;
              if (action === "dismissed") dismissed.add(key);
              if (action === "applied") applied.add(key);
            }
            setDismissedFindings(dismissed);
            setAppliedFindings(applied);
          } else {
            setDismissedFindings(new Set());
            setAppliedFindings(new Set());
          }
        }
      } catch {
        // Silently ignore — worst case user sees stale data until refresh.
      }
    })();
  }, [contractId]);

  /**
   * Run a delta review — incremental analysis that only examines changes
   * since a baseline date. Supports party filtering to scope findings to
   * a specific party's changes (e.g., only counterparty redlines).
   *
   * Uses the same analyze endpoint with additional parameters.
   */
  const runDeltaReview = useCallback(async (opts: {
    baselineDate?: Date;
    partyFilter?: "counterparty" | "internal";
  }) => {
    reviewAbortRef.current?.abort();
    const controller = new AbortController();
    reviewAbortRef.current = controller;

    setReviewStatus("loading");
    setReviewErrorMessage(null);

    try {
      const body: Record<string, unknown> = {
        features: ["review"],
        analysisType: "delta",
      };
      if (opts.baselineDate) {
        body.baselineDate = opts.baselineDate.toISOString();
      }
      if (opts.partyFilter) {
        body.partyFilter = opts.partyFilter;
      }

      const res = await fetch(`/api/contracts/${contractId}/ai/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        setReviewStatus("error");
        setReviewErrorMessage(data.error ?? `Delta review failed (${res.status})`);
        return;
      }

      const data = await res.json();

      // Cache hit (200) — handle immediately.
      if (!data.jobId) {
        handleReviewResults(data);
        // Refresh history to include the new delta analysis.
        void fetchHistory();
        return;
      }

      // Batch dispatch (202) — poll for results.
      if (data.anchorMap) setAnchorMap(data.anchorMap);

      const result = await pollForResults(data.jobId, {
        interval: 60_000,
        clientTimeout: 1_800_000,
        signal: controller.signal,
        onStatusChange: (pollStatus, warning) => {
          if (pollStatus === "processing") {
            setReviewErrorMessage(null);
          }
          if (warning) {
            console.warn(`[ai-delta-review] ${warning}`);
          }
        },
      });

      if (result.status === "complete") {
        handleReviewResults(result);
        // Refresh history to include the new delta analysis.
        void fetchHistory();
      } else {
        setReviewStatus("error");
        setReviewErrorMessage(result.error ?? "Delta review failed. Please try again.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setReviewStatus("error");
      setReviewErrorMessage(err instanceof Error ? err.message : "Unknown error");
    }
  }, [contractId, fetchHistory]);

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
    setAnalysisHistory([]);
    setSelectedAnalysisId(null);
    setIsViewingHistory(false);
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
    // Analysis history & delta review
    analysisHistory,
    selectedAnalysisId,
    isViewingHistory,
    fetchHistory,
    selectAnalysis,
    clearHistorySelection,
    runDeltaReview,
  };
}
