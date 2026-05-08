// apps/web/lib/party-detection.ts
//
// Pure functions for party detection in the AI Delta Review feature.
// No database or API dependencies — these operate on in-memory data only.
//
// Used by the delta review pipeline to:
//   1. Auto-classify document authors as internal vs. needing manual classification
//   2. Detect review rounds (alternating party edits) from timestamped changes
//   3. Determine whether a change is post-baseline for filtering

// ─── Types ───────────────────────────────────────────────────────────────────────

export type PartyLabel = "internal" | "counterparty";

export type PartyMap = Record<string, PartyLabel>;

export interface ClassificationResult {
  /** Authors matched to org members — automatically classified as internal */
  autoClassified: Record<string, "internal">;
  /** Authors not matched to any org member — need manual classification */
  needsClassification: string[];
}

export interface ReviewRound {
  party: PartyLabel;
  startDate: Date;
  endDate: Date;
  redlineCount: number;
  commentCount: number;
}

export interface RoundDetectionResult {
  rounds: ReviewRound[];
  /** End dates of internal rounds that precede a counterparty round */
  suggestedBaselines: Date[];
  /** True when there are at least two rounds from different parties */
  isClean: boolean;
}

export interface TimestampedChange {
  timestamp: Date;
  authorName: string;
  type: "redline" | "comment";
}

// ─── autoClassifyAuthors ─────────────────────────────────────────────────────────

/**
 * Matches document authors against org member names using case-insensitive,
 * trimmed comparison. Authors that match are classified as `internal`;
 * the rest are returned in `needsClassification` for the user to label.
 *
 * Does NOT assign `counterparty` — that requires user confirmation.
 */
export function autoClassifyAuthors(
  authors: string[],
  orgMemberNames: string[],
): ClassificationResult {
  const normalized = new Map(
    orgMemberNames.map((name) => [name.toLowerCase().trim(), name]),
  );

  const autoClassified: Record<string, "internal"> = {};
  const needsClassification: string[] = [];

  for (const author of authors) {
    const key = author.toLowerCase().trim();
    if (normalized.has(key)) {
      autoClassified[author] = "internal";
    } else {
      needsClassification.push(author);
    }
  }

  return { autoClassified, needsClassification };
}

// ─── detectReviewRounds ──────────────────────────────────────────────────────────

/**
 * Groups timestamped changes into consecutive same-party "rounds" and identifies
 * natural baseline points (where internal edits hand off to counterparty).
 *
 * Changes with missing timestamps or authors not in `partyMap` are filtered out.
 * Remaining changes are sorted chronologically and grouped by consecutive party.
 *
 * A result is "clean" when at least two rounds from different parties exist,
 * indicating a genuine back-and-forth negotiation pattern.
 */
export function detectReviewRounds(
  changes: TimestampedChange[],
  partyMap: PartyMap,
): RoundDetectionResult {
  // 1. Filter out changes with no timestamp or unclassified authors
  const classified = changes
    .filter((c) => c.timestamp && partyMap[c.authorName])
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  if (classified.length === 0) {
    return { rounds: [], suggestedBaselines: [], isClean: false };
  }

  // 2. Group consecutive same-party changes into rounds
  const rounds: ReviewRound[] = [];
  const first = classified[0]!;
  let current: ReviewRound = {
    party: partyMap[first.authorName]!,
    startDate: first.timestamp,
    endDate: first.timestamp,
    redlineCount: first.type === "redline" ? 1 : 0,
    commentCount: first.type === "comment" ? 1 : 0,
  };

  for (let i = 1; i < classified.length; i++) {
    const change = classified[i]!;
    const party = partyMap[change.authorName]!;

    if (party === current.party) {
      current.endDate = change.timestamp;
      if (change.type === "redline") current.redlineCount++;
      else current.commentCount++;
    } else {
      rounds.push(current);
      current = {
        party,
        startDate: change.timestamp,
        endDate: change.timestamp,
        redlineCount: change.type === "redline" ? 1 : 0,
        commentCount: change.type === "comment" ? 1 : 0,
      };
    }
  }
  rounds.push(current);

  // 3. Determine if rounds are "clean" (genuine back-and-forth)
  const hasPartyTransition =
    rounds.length >= 2 && new Set(rounds.map((r) => r.party)).size > 1;
  const isClean = hasPartyTransition;

  // 4. Extract suggested baselines: end of each internal round before a counterparty round
  const suggestedBaselines: Date[] = [];
  for (let i = 0; i < rounds.length - 1; i++) {
    if (
      rounds[i]!.party === "internal" &&
      rounds[i + 1]!.party === "counterparty"
    ) {
      suggestedBaselines.push(rounds[i]!.endDate);
    }
  }

  return { rounds, suggestedBaselines, isClean };
}

// ─── isPostBaseline ──────────────────────────────────────────────────────────────

/**
 * Returns true if a change occurred at or after the baseline date.
 * Null timestamps are treated as post-baseline (conservative — include rather
 * than silently drop changes with missing dates).
 */
export const isPostBaseline = (
  createdAt: Date | null,
  baseline: Date,
): boolean => createdAt === null || createdAt >= baseline;
