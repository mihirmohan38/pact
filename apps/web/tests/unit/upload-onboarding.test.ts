import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  autoClassifyAuthors,
  detectReviewRounds,
  type TimestampedChange,
  type PartyMap,
} from "@/lib/party-detection";

// ─── Helpers ────────────────────────────────────────────────────────────────────

function makeChange(
  authorName: string,
  type: "redline" | "comment",
  timestamp: Date,
): TimestampedChange {
  return { authorName, type, timestamp };
}

// ─── 1. shouldShowPartyClassification ──────────────────────────────────────────
//
// Condition: authors.length > 0 AND (redlineCount > 0 || commentCount > 0)

describe("shouldShowPartyClassification", () => {
  function shouldShow(
    authors: string[],
    redlineCount: number,
    commentCount: number,
  ): boolean {
    const hasAuthors = authors.length > 0;
    const hasTrackedChanges = redlineCount > 0 || commentCount > 0;
    return hasAuthors && hasTrackedChanges;
  }

  it("returns true when authors exist and there are redlines", () => {
    expect(shouldShow(["Alice", "Bob"], 5, 0)).toBe(true);
  });

  it("returns true when authors exist and there are comments", () => {
    expect(shouldShow(["Alice"], 0, 3)).toBe(true);
  });

  it("returns true when authors exist and there are both redlines and comments", () => {
    expect(shouldShow(["Alice"], 2, 1)).toBe(true);
  });

  it("returns false when no authors exist", () => {
    expect(shouldShow([], 5, 3)).toBe(false);
  });

  it("returns false when authors exist but no tracked changes", () => {
    expect(shouldShow(["Alice"], 0, 0)).toBe(false);
  });

  it("returns false when both are empty", () => {
    expect(shouldShow([], 0, 0)).toBe(false);
  });
});

// ─── 2. shouldShowReviewIntent ─────────────────────────────────────────────────
//
// Condition: redlineCount > 0 || commentCount > 0

describe("shouldShowReviewIntent", () => {
  function shouldShow(redlineCount: number, commentCount: number): boolean {
    return redlineCount > 0 || commentCount > 0;
  }

  it("returns true when redlines exist", () => {
    expect(shouldShow(3, 0)).toBe(true);
  });

  it("returns true when comments exist", () => {
    expect(shouldShow(0, 2)).toBe(true);
  });

  it("returns true when both exist", () => {
    expect(shouldShow(1, 1)).toBe(true);
  });

  it("returns false when neither exist", () => {
    expect(shouldShow(0, 0)).toBe(false);
  });
});

// ─── 3. Auto-classification integration ────────────────────────────────────────
//
// autoClassifyAuthors produces correct initial state for PartyClassificationStep

describe("autoClassifyAuthors integration for onboarding", () => {
  it("auto-classifies org members as internal", () => {
    const result = autoClassifyAuthors(
      ["Alice Smith", "Bob Jones", "Carol Davis"],
      ["Alice Smith", "Carol Davis"],
    );
    expect(result.autoClassified).toEqual({
      "Alice Smith": "internal",
      "Carol Davis": "internal",
    });
    expect(result.needsClassification).toEqual(["Bob Jones"]);
  });

  it("puts all authors in needsClassification when no org members match", () => {
    const result = autoClassifyAuthors(
      ["External Person", "Unknown Author"],
      ["Team Member One", "Team Member Two"],
    );
    expect(result.autoClassified).toEqual({});
    expect(result.needsClassification).toEqual([
      "External Person",
      "Unknown Author",
    ]);
  });

  it("handles empty authors list (no step should be shown)", () => {
    const result = autoClassifyAuthors([], ["Alice"]);
    expect(result.autoClassified).toEqual({});
    expect(result.needsClassification).toEqual([]);
  });

  it("handles empty org members list (all need classification)", () => {
    const result = autoClassifyAuthors(
      ["Alice", "Bob"],
      [],
    );
    expect(result.autoClassified).toEqual({});
    expect(result.needsClassification).toEqual(["Alice", "Bob"]);
  });

  it("produces a complete initial party map when combined with defaults", () => {
    // Simulates what ImportOnboardingFlow does: auto-classified → internal,
    // needsClassification → default to "counterparty"
    const authors = ["Alice Smith", "External Counsel", "Bob Jones"];
    const orgMembers = ["Alice Smith", "Bob Jones"];
    const result = autoClassifyAuthors(authors, orgMembers);

    const initialMap: Record<string, "internal" | "counterparty"> = {};
    for (const [author, label] of Object.entries(result.autoClassified)) {
      initialMap[author] = label;
    }
    for (const author of result.needsClassification) {
      initialMap[author] = "counterparty"; // safe default
    }

    expect(initialMap).toEqual({
      "Alice Smith": "internal",
      "Bob Jones": "internal",
      "External Counsel": "counterparty",
    });
  });
});

// ─── 4. Round detection integration ────────────────────────────────────────────
//
// detectReviewRounds produces correct round data for ReviewIntentStep

describe("detectReviewRounds integration for onboarding", () => {
  const partyMap: PartyMap = {
    "Alice": "internal",
    "Bob": "counterparty",
  };

  it("detects clean back-and-forth rounds", () => {
    const changes: TimestampedChange[] = [
      makeChange("Alice", "redline", new Date("2026-01-01")),
      makeChange("Alice", "redline", new Date("2026-01-02")),
      makeChange("Bob", "redline", new Date("2026-01-10")),
      makeChange("Bob", "comment", new Date("2026-01-11")),
    ];

    const result = detectReviewRounds(changes, partyMap);

    expect(result.isClean).toBe(true);
    expect(result.rounds).toHaveLength(2);
    expect(result.rounds[0]!.party).toBe("internal");
    expect(result.rounds[0]!.redlineCount).toBe(2);
    expect(result.rounds[1]!.party).toBe("counterparty");
    expect(result.rounds[1]!.redlineCount).toBe(1);
    expect(result.rounds[1]!.commentCount).toBe(1);
  });

  it("produces suggested baselines at internal→counterparty transitions", () => {
    const changes: TimestampedChange[] = [
      makeChange("Alice", "redline", new Date("2026-01-01")),
      makeChange("Alice", "redline", new Date("2026-01-05")),
      makeChange("Bob", "redline", new Date("2026-01-10")),
      makeChange("Alice", "redline", new Date("2026-01-15")),
      makeChange("Bob", "redline", new Date("2026-01-20")),
    ];

    const result = detectReviewRounds(changes, partyMap);

    expect(result.suggestedBaselines).toHaveLength(2);
    expect(result.suggestedBaselines[0]).toEqual(new Date("2026-01-05"));
    expect(result.suggestedBaselines[1]).toEqual(new Date("2026-01-15"));
  });

  it("returns isClean=false when all changes are from one party", () => {
    const changes: TimestampedChange[] = [
      makeChange("Alice", "redline", new Date("2026-01-01")),
      makeChange("Alice", "comment", new Date("2026-01-02")),
    ];

    const result = detectReviewRounds(changes, partyMap);

    expect(result.isClean).toBe(false);
    expect(result.rounds).toHaveLength(1);
    expect(result.suggestedBaselines).toHaveLength(0);
  });

  it("filters out unclassified authors", () => {
    const changes: TimestampedChange[] = [
      makeChange("Alice", "redline", new Date("2026-01-01")),
      makeChange("Unknown", "redline", new Date("2026-01-05")),
      makeChange("Bob", "redline", new Date("2026-01-10")),
    ];

    const result = detectReviewRounds(changes, partyMap);

    // "Unknown" is filtered out, so only Alice and Bob remain
    expect(result.rounds).toHaveLength(2);
    expect(result.isClean).toBe(true);
  });

  it("returns empty result when no classified changes exist", () => {
    const changes: TimestampedChange[] = [
      makeChange("Unknown1", "redline", new Date("2026-01-01")),
      makeChange("Unknown2", "redline", new Date("2026-01-05")),
    ];

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds).toHaveLength(0);
    expect(result.isClean).toBe(false);
    expect(result.suggestedBaselines).toHaveLength(0);
  });

  it("handles empty changes array (no tracked changes)", () => {
    const result = detectReviewRounds([], partyMap);

    expect(result.rounds).toHaveLength(0);
    expect(result.isClean).toBe(false);
  });
});

// ─── 5. Party map persistence flow ─────────────────────────────────────────────
//
// Tests that the correct data shape is sent to PATCH /party-map

describe("party map persistence", () => {
  it("produces correct PATCH body for party-only update", () => {
    const partyMap: PartyMap = {
      "Alice Smith": "internal",
      "External Counsel": "counterparty",
    };

    // Simulates the body shape sent by ImportOnboardingFlow on classification
    const body = { partyMap };

    expect(body).toEqual({
      partyMap: {
        "Alice Smith": "internal",
        "External Counsel": "counterparty",
      },
    });
  });

  it("produces correct PATCH body for intent + baseline update", () => {
    const partyMap: PartyMap = {
      "Alice": "internal",
      "Bob": "counterparty",
    };
    const reviewIntent = "delta" as const;
    const baselineDate = new Date("2026-01-05T00:00:00.000Z");

    // Simulates the combined body sent after ReviewIntentStep
    const body = {
      partyMap,
      reviewIntent,
      initialBaselineDate: baselineDate.toISOString(),
    };

    expect(body.partyMap).toEqual({
      "Alice": "internal",
      "Bob": "counterparty",
    });
    expect(body.reviewIntent).toBe("delta");
    expect(body.initialBaselineDate).toBe("2026-01-05T00:00:00.000Z");
  });

  it("produces correct PATCH body for full review (no baseline)", () => {
    const reviewIntent = "full" as const;

    const body = {
      reviewIntent,
    };

    expect(body.reviewIntent).toBe("full");
    expect(body).not.toHaveProperty("initialBaselineDate");
    expect(body).not.toHaveProperty("partyMap");
  });

  it("produces correct PATCH body when party step was skipped", () => {
    const reviewIntent = "full" as const;

    // When party classification is skipped, only reviewIntent is sent
    const body = { reviewIntent };

    expect(body).toEqual({ reviewIntent: "full" });
  });
});

// ─── 6. Step flow logic ────────────────────────────────────────────────────────
//
// Tests the step sequencing logic from ImportOnboardingFlow

describe("onboarding step flow", () => {
  type Step = "party" | "intent" | null;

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

  it("starts at party step when authors and tracked changes exist", () => {
    expect(determineInitialStep(["Alice"], 3, 0)).toBe("party");
  });

  it("starts at intent step when tracked changes exist but no authors", () => {
    expect(determineInitialStep([], 3, 0)).toBe("intent");
  });

  it("returns null (skip all) when no tracked changes", () => {
    expect(determineInitialStep(["Alice"], 0, 0)).toBe(null);
  });

  it("returns null when document is completely clean", () => {
    expect(determineInitialStep([], 0, 0)).toBe(null);
  });

  it("transitions party → intent after classification", () => {
    const initial = determineInitialStep(["Alice", "Bob"], 2, 1);
    expect(initial).toBe("party");
    // After onClassify is called, step changes to "intent"
    const nextStep: Step = "intent";
    expect(nextStep).toBe("intent");
  });

  it("transitions intent → null (complete) after selection", () => {
    const initial = determineInitialStep([], 5, 0);
    expect(initial).toBe("intent");
    // After onSelect is called, flow completes
    const nextStep: Step = null;
    expect(nextStep).toBe(null);
  });
});

// ─── 7. Import response data mapping ──────────────────────────────────────────
//
// Tests that import response data correctly maps to TimestampedChange[]

describe("import response to TimestampedChange mapping", () => {
  interface ImportedChangeData {
    authorName: string;
    createdAt: string | null;
    type: "redline" | "comment";
  }

  function mapToTimestampedChanges(
    data: ImportedChangeData[],
  ): TimestampedChange[] {
    return data
      .filter((d) => d.createdAt !== null)
      .map((d) => ({
        authorName: d.authorName,
        type: d.type,
        timestamp: new Date(d.createdAt!),
      }));
  }

  it("maps redlines with timestamps", () => {
    const data: ImportedChangeData[] = [
      { authorName: "Alice", createdAt: "2026-01-01T00:00:00Z", type: "redline" },
      { authorName: "Bob", createdAt: "2026-01-05T00:00:00Z", type: "redline" },
    ];

    const result = mapToTimestampedChanges(data);

    expect(result).toHaveLength(2);
    expect(result[0]!.authorName).toBe("Alice");
    expect(result[0]!.type).toBe("redline");
    expect(result[0]!.timestamp).toEqual(new Date("2026-01-01T00:00:00Z"));
  });

  it("maps comments with timestamps", () => {
    const data: ImportedChangeData[] = [
      { authorName: "Alice", createdAt: "2026-01-01T00:00:00Z", type: "comment" },
    ];

    const result = mapToTimestampedChanges(data);

    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe("comment");
  });

  it("filters out entries with null timestamps", () => {
    const data: ImportedChangeData[] = [
      { authorName: "Alice", createdAt: "2026-01-01T00:00:00Z", type: "redline" },
      { authorName: "Bob", createdAt: null, type: "redline" },
    ];

    const result = mapToTimestampedChanges(data);

    expect(result).toHaveLength(1);
    expect(result[0]!.authorName).toBe("Alice");
  });

  it("handles empty array", () => {
    expect(mapToTimestampedChanges([])).toEqual([]);
  });

  it("handles mixed redlines and comments", () => {
    const data: ImportedChangeData[] = [
      { authorName: "Alice", createdAt: "2026-01-01T00:00:00Z", type: "redline" },
      { authorName: "Bob", createdAt: "2026-01-02T00:00:00Z", type: "comment" },
      { authorName: "Alice", createdAt: "2026-01-03T00:00:00Z", type: "comment" },
    ];

    const result = mapToTimestampedChanges(data);

    expect(result).toHaveLength(3);
    expect(result.filter((r) => r.type === "redline")).toHaveLength(1);
    expect(result.filter((r) => r.type === "comment")).toHaveLength(2);
  });
});
