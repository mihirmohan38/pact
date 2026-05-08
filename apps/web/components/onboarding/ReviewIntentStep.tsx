"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { ArrowRight } from "lucide-react";
import type { RoundDetectionResult, ReviewRound } from "@/lib/party-detection";

// ─── Props ──────────────────────────────────────────────────────────────────────

interface ReviewIntentStepProps {
  hasTrackedChanges: boolean;
  roundDetection: RoundDetectionResult;
  onSelect: (intent: "full" | "delta", baselineDate?: Date) => void;
  onSkip: () => void;
}

// ─── Date formatting ────────────────────────────────────────────────────────────

const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short" });
const dayFormat = new Intl.DateTimeFormat("en-US", { day: "numeric" });

function formatDateRange(start: Date, end: Date): string {
  const startMonth = shortMonth.format(start);
  const startDay = dayFormat.format(start);
  const endMonth = shortMonth.format(end);
  const endDay = dayFormat.format(end);

  if (startMonth === endMonth && startDay === endDay) {
    return `${startMonth} ${startDay}`;
  }
  if (startMonth === endMonth) {
    return `${startMonth} ${startDay}\u2013${endDay}`;
  }
  return `${startMonth} ${startDay}\u2013${endMonth} ${endDay}`;
}

function formatShortDate(date: Date): string {
  return `${shortMonth.format(date)} ${dayFormat.format(date)}`;
}

// ─── Stats label ────────────────────────────────────────────────────────────────

function roundStats(round: ReviewRound): string {
  const parts: string[] = [];
  if (round.redlineCount > 0) {
    parts.push(`${round.redlineCount} redline${round.redlineCount !== 1 ? "s" : ""}`);
  }
  if (round.commentCount > 0) {
    parts.push(`${round.commentCount} comment${round.commentCount !== 1 ? "s" : ""}`);
  }
  return parts.join(" \u00B7 ");
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function ReviewIntentStep({
  roundDetection,
  onSelect,
  onSkip,
}: ReviewIntentStepProps) {
  const [intent, setIntent] = useState<"yes" | "no" | null>(null);
  const [selectedRoundIndex, setSelectedRoundIndex] = useState<number | null>(null);
  const expandRef = useRef<HTMLDivElement>(null);

  // Pre-select the last round when "yes" is chosen in clean mode.
  // All rounds are selectable — the user's mental model is "review this and after."
  const lastRoundIndex = roundDetection.rounds.length > 0
    ? roundDetection.rounds.length - 1
    : null;

  const handleIntentChange = useCallback(
    (value: "yes" | "no") => {
      setIntent(value);
      if (value === "yes" && roundDetection.isClean && lastRoundIndex !== null) {
        setSelectedRoundIndex(lastRoundIndex);
      }
    },
    [roundDetection.isClean, lastRoundIndex],
  );

  // Animate expand/collapse height
  useEffect(() => {
    const el = expandRef.current;
    if (!el) return;

    if (intent === "yes") {
      // Expand: measure scrollHeight, set it, then transition
      el.style.height = "0px";
      el.style.opacity = "0";
      // Force reflow
      void el.offsetHeight;
      el.style.height = `${el.scrollHeight}px`;
      el.style.opacity = "1";

      const onEnd = () => {
        el.style.height = "auto";
      };
      el.addEventListener("transitionend", onEnd, { once: true });
      return () => el.removeEventListener("transitionend", onEnd);
    } else {
      el.style.height = "0px";
      el.style.opacity = "0";
    }
  }, [intent]);

  const isMessy = !roundDetection.isClean;
  const canContinue =
    intent === "no" ||
    (intent === "yes" && isMessy) ||
    (intent === "yes" && !isMessy && selectedRoundIndex !== null);

  const handleContinue = () => {
    if (!canContinue) return;

    if (intent === "no" || (intent === "yes" && isMessy)) {
      onSelect("full");
    } else if (intent === "yes" && selectedRoundIndex !== null) {
      const round = roundDetection.rounds[selectedRoundIndex];
      if (round) onSelect("delta", round.startDate);
    }
  };

  return (
    <div className="bg-white rounded-2xl max-w-[420px] p-6" style={{ boxShadow: "var(--shadow-warm-xl)" }}>
      {/* Header */}
      <h4
        className="font-serif text-[22px] font-semibold leading-[1.25] tracking-[-0.005em]"
        style={{ color: "var(--text-primary)" }}
      >
        How should we review?
      </h4>
      <p
        className="font-sans text-sm mt-1.5"
        style={{ color: "var(--text-secondary)" }}
      >
        Have you already reviewed this contract?
      </p>

      {/* Radio options */}
      <div className="mt-5 flex flex-col gap-3">
        {/* "Yes" option */}
        <label
          className="rounded-xl p-4 cursor-pointer block"
          style={{
            border:
              intent === "yes"
                ? "1px solid var(--primary)"
                : "1px solid var(--border-default)",
            boxShadow:
              intent === "yes" ? "0 0 0 3px oklch(0.32 0.10 145 / 0.10)" : "none",
            transition: "border-color 150ms ease-out, box-shadow 150ms ease-out",
          }}
          onClick={() => handleIntentChange("yes")}
        >
          <div className="flex items-start gap-3">
            {/* Radio circle */}
            <div className="mt-0.5 flex-shrink-0">
              <div
                className="w-[18px] h-[18px] rounded-full flex items-center justify-center"
                style={{
                  border:
                    intent === "yes"
                      ? "2px solid var(--primary)"
                      : "2px solid var(--border-default)",
                  transition: "border-color 150ms ease-out",
                }}
              >
                {intent === "yes" && (
                  <div
                    className="w-[10px] h-[10px] rounded-full"
                    style={{ backgroundColor: "var(--primary)" }}
                  />
                )}
              </div>
            </div>
            <div>
              <span
                className="font-sans text-base font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                Yes — review only new changes
              </span>
              <p
                className="font-sans text-sm mt-1"
                style={{ color: "var(--text-secondary)" }}
              >
                We&rsquo;ll focus on what changed since your last review.
              </p>
            </div>
          </div>

          {/* Expanded content */}
          <div
            ref={expandRef}
            className="overflow-hidden"
            style={{
              height: "0px",
              opacity: "0",
              transition: "height 200ms ease-out, opacity 200ms ease-out",
            }}
          >
            {roundDetection.isClean ? (
              /* Clean rounds timeline */
              <div className="mt-3" onClick={(e) => e.stopPropagation()}>
                <span
                  className="font-sans text-[13px]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Review from:
                </span>
                <div
                  className="relative rounded-lg p-3 mt-2"
                  style={{ border: "1px solid var(--border-default)" }}
                >
                  {/* Continuous vertical line behind all dots */}
                  {roundDetection.rounds.length > 1 && (
                    <div
                      className="absolute w-[2px]"
                      style={{
                        backgroundColor: "var(--border-default)",
                        left: "15px",
                        top: "20px",
                        bottom: "20px",
                      }}
                    />
                  )}

                  {roundDetection.rounds.map((round, i) => {
                    const isInternal = round.party === "internal";
                    const isSelected = selectedRoundIndex === i;
                    const stats = roundStats(round);
                    const partyLabel = isInternal ? "Your team" : "Counterparty";

                    return (
                      <label
                        key={i}
                        className="relative flex items-start gap-3 cursor-pointer py-1.5"
                        onClick={() => setSelectedRoundIndex(i)}
                      >
                        {/* Party-colored dot (centered on the vertical line) */}
                        <div
                          className="w-2 h-2 rounded-full flex-shrink-0 relative z-10 mt-[5px]"
                          style={{
                            backgroundColor: isInternal
                              ? "var(--primary)"
                              : "var(--color-coral)",
                          }}
                        />

                        {/* Radio button */}
                        <div className="flex-shrink-0 mt-[1px]">
                          <div
                            className="w-[14px] h-[14px] rounded-full flex items-center justify-center"
                            style={{
                              border: isSelected
                                ? "2px solid var(--primary)"
                                : "2px solid var(--border-default)",
                              transition: "border-color 150ms ease-out",
                            }}
                          >
                            {isSelected && (
                              <div
                                className="w-[7px] h-[7px] rounded-full"
                                style={{ backgroundColor: "var(--primary)" }}
                              />
                            )}
                          </div>
                        </div>

                        {/* Text content */}
                        <div>
                          <span
                            className="font-sans text-sm font-medium"
                            style={{ color: "var(--text-primary)" }}
                          >
                            {formatDateRange(round.startDate, round.endDate)}{" "}
                            <span
                              className="font-normal"
                              style={{ color: "var(--text-secondary)" }}
                            >
                              &middot; {partyLabel}
                            </span>
                          </span>
                          {stats && (
                            <p
                              className="font-sans text-xs mt-0.5"
                              style={{ color: "var(--text-tertiary)" }}
                            >
                              {stats}
                            </p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>

                {/* Selection hint */}
                {selectedRoundIndex !== null && roundDetection.rounds[selectedRoundIndex] && (
                  <p
                    className="font-sans text-xs mt-2"
                    style={{ color: "var(--text-primary)" }}
                  >
                    <ArrowRight className="inline w-3 h-3 -mt-px mr-1" />
                    review from{" "}
                    {formatShortDate(roundDetection.rounds[selectedRoundIndex]!.startDate)}{" "}
                    onward
                  </p>
                )}
              </div>
            ) : (
              /* Messy data banner */
              <div
                className="rounded-lg px-4 py-2.5 mt-3 flex"
                style={{ backgroundColor: "var(--color-gold-light)" }}
              >
                <div
                  className="w-1 rounded-full flex-shrink-0 mr-3"
                  style={{ backgroundColor: "var(--color-gold)" }}
                />
                <p className="font-sans text-sm" style={{ color: "#92680B" }}>
                  Changes from both sides overlap. We recommend a full review.
                </p>
              </div>
            )}
          </div>
        </label>

        {/* "No" option */}
        <label
          className="rounded-xl p-4 cursor-pointer block"
          style={{
            border:
              intent === "no"
                ? "1px solid var(--primary)"
                : "1px solid var(--border-default)",
            boxShadow:
              intent === "no" ? "0 0 0 3px oklch(0.32 0.10 145 / 0.10)" : "none",
            transition: "border-color 150ms ease-out, box-shadow 150ms ease-out",
          }}
          onClick={() => setIntent("no")}
        >
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex-shrink-0">
              <div
                className="w-[18px] h-[18px] rounded-full flex items-center justify-center"
                style={{
                  border:
                    intent === "no"
                      ? "2px solid var(--primary)"
                      : "2px solid var(--border-default)",
                  transition: "border-color 150ms ease-out",
                }}
              >
                {intent === "no" && (
                  <div
                    className="w-[10px] h-[10px] rounded-full"
                    style={{ backgroundColor: "var(--primary)" }}
                  />
                )}
              </div>
            </div>
            <div>
              <span
                className="font-sans text-base font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                No — review the full contract
                {isMessy && (
                  <span
                    className="font-normal text-sm ml-1"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    (recommended)
                  </span>
                )}
              </span>
              <p
                className="font-sans text-sm mt-1"
                style={{ color: "var(--text-secondary)" }}
              >
                We&rsquo;ll analyze everything from scratch.
              </p>
            </div>
          </div>
        </label>
      </div>

      {/* Footer */}
      <div className="mt-6 flex items-center justify-between">
        <button
          type="button"
          onClick={onSkip}
          className="text-sm transition-colors duration-150 hover:underline"
          style={{ color: "var(--text-secondary)" }}
        >
          Skip for now
        </button>
        <button
          type="button"
          disabled={!canContinue}
          onClick={handleContinue}
          className="bg-primary text-primary-foreground rounded-lg px-5 py-2.5 text-sm font-medium transition-all duration-150 hover:scale-[1.01] active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none"
          style={{
            boxShadow: canContinue ? "var(--shadow-warm-sm)" : "none",
          }}
        >
          Continue
        </button>
      </div>

      {/* Caveat hint */}
      <p
        className="text-center mt-3 text-base"
        style={{
          fontFamily: "var(--font-caveat), cursive",
          color: "var(--text-tertiary)",
        }}
      >
        you can always switch later
      </p>
    </div>
  );
}
