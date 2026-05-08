"use client";

/**
 * ImportOnboardingFlow — post-upload step flow that asks the user to:
 *   1. Classify document authors as "Your team" or "Counterparty"
 *   2. Choose a review intent (full vs. delta/incremental)
 *
 * Mounted as a modal overlay between import completion and editor redirect.
 * Both steps are skippable — defaulting to full review is always safe.
 *
 * Step determination:
 *   - Authors exist AND tracked changes exist → start at "party"
 *   - Only tracked changes (no authors)       → start at "intent"
 *   - No tracked changes                      → skip all (null)
 *
 * Data flow:
 *   - Party classification → PATCH /api/contracts/[id]/party-map
 *   - Review intent + baseline → same PATCH endpoint (extended schema)
 *   - onComplete callback signals the parent to proceed to the editor
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import { PartyClassificationStep } from "./PartyClassificationStep";
import { ReviewIntentStep } from "./ReviewIntentStep";
import {
  autoClassifyAuthors,
  detectReviewRounds,
  type TimestampedChange,
  type PartyMap,
} from "@/lib/party-detection";

// ─── Types ──────────────────────────────────────────────────────────────────────

export interface ImportOnboardingResult {
  partyMap: PartyMap | undefined;
  reviewIntent: "full" | "delta";
  baselineDate: Date | undefined;
}

interface ImportedChangeData {
  authorName: string;
  createdAt: string | null;
  type: "redline" | "comment";
}

export interface ImportOnboardingFlowProps {
  contractId: string;
  /** Unique author names extracted from the imported .docx */
  authors: string[];
  /** Display names of current org members — used for auto-classification */
  orgMemberNames: string[];
  redlineCount: number;
  commentCount: number;
  /** Timestamped change data from the import API (serialized dates) */
  changes: ImportedChangeData[];
  /** Called when the flow completes (all steps done or final skip) */
  onComplete: (result: ImportOnboardingResult) => void;
  /** Called when the user skips the entire flow */
  onSkip: () => void;
}

type Step = "party" | "intent" | null;

// ─── Helpers ────────────────────────────────────────────────────────────────────

/** Determine which step to start on based on import data. */
function determineInitialStep(
  authors: string[],
  redlineCount: number,
  commentCount: number,
): Step {
  const hasTrackedChanges = redlineCount > 0 || commentCount > 0;
  const hasAuthors = authors.length > 0;

  if (hasAuthors && hasTrackedChanges) return "party";
  if (hasTrackedChanges) return "intent";
  return null;
}

/** Convert serialized import change data to TimestampedChange[] for round detection. */
function toTimestampedChanges(data: ImportedChangeData[]): TimestampedChange[] {
  return data
    .filter((d) => d.createdAt !== null)
    .map((d) => ({
      authorName: d.authorName,
      type: d.type,
      timestamp: new Date(d.createdAt!),
    }));
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function ImportOnboardingFlow({
  contractId,
  authors,
  orgMemberNames,
  redlineCount,
  commentCount,
  changes,
  onComplete,
  onSkip,
}: ImportOnboardingFlowProps) {
  const initialStep = useMemo(
    () => determineInitialStep(authors, redlineCount, commentCount),
    [authors, redlineCount, commentCount],
  );

  const [step, setStep] = useState<Step>(initialStep);
  const [partyMap, setPartyMap] = useState<PartyMap | null>(null);
  const [isPersisting, setIsPersisting] = useState(false);

  const timestampedChanges = useMemo(
    () => toTimestampedChanges(changes),
    [changes],
  );

  // If no steps needed, immediately signal completion with defaults.
  useEffect(() => {
    if (initialStep === null) {
      onComplete({ partyMap: undefined, reviewIntent: "full", baselineDate: undefined });
    }
  }, [initialStep, onComplete]);

  // ── Persist party map to the API ──────────────────────────────────────────

  const persistPartyMap = useCallback(
    async (map: PartyMap) => {
      setIsPersisting(true);
      try {
        await fetch(`/api/contracts/${contractId}/party-map`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ partyMap: map }),
        });
      } catch (err) {
        // Non-fatal — the user can always re-classify later.
        console.error("[onboarding] Failed to persist party map:", err);
      } finally {
        setIsPersisting(false);
      }
    },
    [contractId],
  );

  // ── Persist review intent (+ optional baseline) to the API ────────────────

  const persistReviewIntent = useCallback(
    async (
      intent: "full" | "delta",
      currentPartyMap: PartyMap | null,
      baselineDate?: Date,
    ) => {
      setIsPersisting(true);
      try {
        const body: Record<string, unknown> = { reviewIntent: intent };
        if (currentPartyMap) body.partyMap = currentPartyMap;
        if (baselineDate) body.initialBaselineDate = baselineDate.toISOString();

        await fetch(`/api/contracts/${contractId}/party-map`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
      } catch (err) {
        console.error("[onboarding] Failed to persist review intent:", err);
      } finally {
        setIsPersisting(false);
      }
    },
    [contractId],
  );

  // ── Event handlers ────────────────────────────────────────────────────────

  const handleClassify = useCallback(
    async (map: PartyMap) => {
      setPartyMap(map);
      await persistPartyMap(map);
      setStep("intent");
    },
    [persistPartyMap],
  );

  const handleSkipParty = useCallback(() => {
    setStep("intent");
  }, []);

  const handleSelectIntent = useCallback(
    async (intent: "full" | "delta", baselineDate?: Date) => {
      await persistReviewIntent(intent, partyMap, baselineDate);
      onComplete({
        partyMap: partyMap ?? undefined,
        reviewIntent: intent,
        baselineDate: baselineDate ?? undefined,
      });
    },
    [partyMap, persistReviewIntent, onComplete],
  );

  const handleSkipIntent = useCallback(() => {
    onComplete({ partyMap: undefined, reviewIntent: "full", baselineDate: undefined });
  }, [onComplete]);

  // ── Render ────────────────────────────────────────────────────────────────

  if (step === null) return null;

  const hasTrackedChanges = redlineCount > 0 || commentCount > 0;

  // Round detection (only meaningful if we have a party map)
  const roundDetection = partyMap
    ? detectReviewRounds(timestampedChanges, partyMap)
    : { rounds: [], suggestedBaselines: [], isClean: false };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.40)", backdropFilter: "blur(2px)" }}
    >
      {step === "party" && (
        <PartyClassificationStep
          authors={authors}
          orgMembers={orgMemberNames}
          onClassify={handleClassify}
          onSkip={handleSkipParty}
        />
      )}
      {step === "intent" && (
        <ReviewIntentStep
          hasTrackedChanges={hasTrackedChanges}
          roundDetection={roundDetection}
          onSelect={handleSelectIntent}
          onSkip={handleSkipIntent}
        />
      )}
    </div>
  );
}
