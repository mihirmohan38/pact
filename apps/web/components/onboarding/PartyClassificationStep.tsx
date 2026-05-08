"use client";

import { useState, useMemo, useCallback } from "react";
import { Check } from "lucide-react";

interface PartyClassificationStepProps {
  authors: string[];
  orgMembers: string[];
  onClassify: (partyMap: Record<string, "internal" | "counterparty">) => void;
  onSkip: () => void;
}

type PartyValue = "internal" | "counterparty";

/**
 * PartyClassificationStep — onboarding step that lets users classify
 * document authors as "Your team" or "Counterparty" before delta review.
 *
 * Auto-classifies org members (read-only with checkmark).
 * Unknown authors default to "Counterparty" (safer for legal context).
 *
 * Personality level: HIGH (onboarding context — Caveat font for hints).
 */
export function PartyClassificationStep({
  authors,
  orgMembers,
  onClassify,
  onSkip,
}: PartyClassificationStepProps) {
  // Normalize org member names for case-insensitive matching
  const orgMemberSet = useMemo(
    () => new Set(orgMembers.map((m) => m.toLowerCase())),
    [orgMembers]
  );

  const isOrgMember = useCallback(
    (author: string) => orgMemberSet.has(author.toLowerCase()),
    [orgMemberSet]
  );

  // Unknown authors default to "counterparty" (safer default for legal)
  const [selections, setSelections] = useState<Record<string, PartyValue>>(
    () => {
      const initial: Record<string, PartyValue> = {};
      for (const author of authors) {
        initial[author] = isOrgMember(author) ? "internal" : "counterparty";
      }
      return initial;
    }
  );

  const handleToggle = useCallback(
    (author: string, value: PartyValue) => {
      if (isOrgMember(author)) return; // Auto-classified — not editable
      setSelections((prev) => ({ ...prev, [author]: value }));
    },
    [isOrgMember]
  );

  const handleContinue = useCallback(() => {
    onClassify(selections);
  }, [onClassify, selections]);

  return (
    <div
      className="bg-white rounded-2xl max-w-[420px] w-full p-6"
      style={{ boxShadow: "0 16px 50px rgba(120, 100, 80, 0.14)" }}
    >
      {/* Header */}
      <div className="mb-6">
        <h4
          className="font-serif text-[22px] font-semibold leading-[1.25] tracking-[-0.005em]"
          style={{ color: "var(--text-primary)" }}
        >
          Who made these changes?
        </h4>
        <p
          className="font-sans text-sm mt-2 leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          We found tracked changes and comments from these people.
        </p>
      </div>

      {/* Author list */}
      <div className="mb-6">
        {authors.map((author, index) => {
          const autoClassified = isOrgMember(author);
          const isLast = index === authors.length - 1;

          return (
            <div
              key={author}
              className={`py-4 ${!isLast ? "border-b" : ""}`}
              style={{
                borderColor: isLast ? undefined : "var(--border-subtle)",
              }}
            >
              {autoClassified ? (
                <AutoClassifiedRow author={author} />
              ) : (
                <EditableRow
                  author={author}
                  value={selections[author] ?? "counterparty"}
                  onToggle={handleToggle}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={handleContinue}
          className="w-full bg-primary text-primary-foreground hover:bg-primary-hover rounded-lg px-5 py-2.5 text-sm font-medium transition-all duration-150 ease-out"
          style={{
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = "var(--primary-hover, #15372a)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = "var(--primary)";
          }}
        >
          Continue
        </button>

        <button
          type="button"
          onClick={onSkip}
          className="text-sm transition-colors duration-150 ease-out hover:underline"
          style={{ color: "var(--text-tertiary)" }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = "var(--text-primary)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = "var(--text-tertiary)";
          }}
        >
          Skip for now
        </button>

        <p
          className="text-base leading-[1.4]"
          style={{
            fontFamily: "var(--font-caveat, Caveat, cursive)",
            fontSize: "16px",
            color: "var(--text-tertiary)",
          }}
        >
          you can always do this later
        </p>
      </div>
    </div>
  );
}

// ── Auto-classified row (org member — read-only) ──────────────────────────

function AutoClassifiedRow({ author }: { author: string }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span
          className="font-sans text-base font-medium"
          style={{ color: "var(--text-primary)" }}
        >
          {author}
        </span>
        <Check
          size={16}
          strokeWidth={2.5}
          style={{ color: "var(--color-sage)" }}
          aria-label="Auto-classified as your team"
        />
      </div>
      <div className="flex items-center gap-1.5">
        <span
          className="text-xs"
          style={{ color: "var(--text-tertiary)" }}
        >
          Part of your team
        </span>
        <div
          className="rounded-lg h-8 flex items-center px-3 text-[13px] font-medium"
          style={{
            backgroundColor: "var(--primary)",
            color: "var(--primary-foreground)",
            opacity: 0.6,
          }}
        >
          Your team
        </div>
      </div>
    </div>
  );
}

// ── Editable row (unknown author — segmented toggle) ──────────────────────

function EditableRow({
  author,
  value,
  onToggle,
}: {
  author: string;
  value: PartyValue;
  onToggle: (author: string, value: PartyValue) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <span
        className="font-sans text-base font-medium"
        style={{ color: "var(--text-primary)" }}
      >
        {author}
      </span>
      <SegmentedToggle
        value={value}
        onChange={(v) => onToggle(author, v)}
      />
    </div>
  );
}

// ── Segmented control ─────────────────────────────────────────────────────

function SegmentedToggle({
  value,
  onChange,
}: {
  value: PartyValue;
  onChange: (value: PartyValue) => void;
}) {
  return (
    <div
      className="flex rounded-lg h-8 overflow-hidden"
      style={{ backgroundColor: "var(--bg-surface, #FDFBF7)" }}
      role="radiogroup"
      aria-label="Party classification"
    >
      <button
        type="button"
        role="radio"
        aria-checked={value === "internal"}
        onClick={() => onChange("internal")}
        className="px-3 text-[13px] font-medium transition-all duration-150 ease-out rounded-l-lg"
        style={{
          backgroundColor:
            value === "internal" ? "var(--primary)" : "transparent",
          color:
            value === "internal"
              ? "var(--primary-foreground)"
              : "var(--text-secondary)",
        }}
      >
        Your team
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={value === "counterparty"}
        onClick={() => onChange("counterparty")}
        className="px-3 text-[13px] font-medium transition-all duration-150 ease-out rounded-r-lg"
        style={{
          backgroundColor:
            value === "counterparty" ? "var(--color-coral)" : "transparent",
          color:
            value === "counterparty" ? "#FFFFFF" : "var(--text-secondary)",
        }}
      >
        Counterparty
      </button>
    </div>
  );
}
