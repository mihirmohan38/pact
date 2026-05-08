import { describe, it, expect } from "vitest";
import {
  autoClassifyAuthors,
  detectReviewRounds,
  isPostBaseline,
  type TimestampedChange,
  type PartyMap,
} from "@/lib/party-detection";

// ─── autoClassifyAuthors ─────────────────────────────────────────────────────────

describe("autoClassifyAuthors", () => {
  it("classifies exact matches as internal", () => {
    const result = autoClassifyAuthors(
      ["Alice Smith", "Bob Jones"],
      ["Alice Smith"],
    );
    expect(result.autoClassified).toEqual({ "Alice Smith": "internal" });
    expect(result.needsClassification).toEqual(["Bob Jones"]);
  });

  it("matches case-insensitively", () => {
    const result = autoClassifyAuthors(
      ["alice smith"],
      ["Alice Smith"],
    );
    expect(result.autoClassified).toEqual({ "alice smith": "internal" });
    expect(result.needsClassification).toEqual([]);
  });

  it("trims whitespace before matching", () => {
    const result = autoClassifyAuthors(
      ["  Alice Smith  "],
      ["Alice Smith"],
    );
    expect(result.autoClassified).toEqual({ "  Alice Smith  ": "internal" });
    expect(result.needsClassification).toEqual([]);
  });

  it("trims whitespace on org member names too", () => {
    const result = autoClassifyAuthors(
      ["Alice Smith"],
      ["  Alice Smith  "],
    );
    expect(result.autoClassified).toEqual({ "Alice Smith": "internal" });
    expect(result.needsClassification).toEqual([]);
  });

  it("returns all authors as needsClassification when no org members provided", () => {
    const result = autoClassifyAuthors(["Alice", "Bob"], []);
    expect(result.autoClassified).toEqual({});
    expect(result.needsClassification).toEqual(["Alice", "Bob"]);
  });

  it("classifies all authors as internal when all match org members", () => {
    const result = autoClassifyAuthors(
      ["Alice", "Bob"],
      ["Alice", "Bob"],
    );
    expect(result.autoClassified).toEqual({
      Alice: "internal",
      Bob: "internal",
    });
    expect(result.needsClassification).toEqual([]);
  });

  it("handles empty authors list", () => {
    const result = autoClassifyAuthors([], ["Alice"]);
    expect(result.autoClassified).toEqual({});
    expect(result.needsClassification).toEqual([]);
  });

  it("handles both lists empty", () => {
    const result = autoClassifyAuthors([], []);
    expect(result.autoClassified).toEqual({});
    expect(result.needsClassification).toEqual([]);
  });

  it("preserves original author key in autoClassified (not normalized form)", () => {
    const result = autoClassifyAuthors(
      ["ALICE SMITH"],
      ["alice smith"],
    );
    expect(result.autoClassified).toEqual({ "ALICE SMITH": "internal" });
  });

  it("handles multiple unclassified authors", () => {
    const result = autoClassifyAuthors(
      ["External Counsel", "Unknown Reviewer", "Alice"],
      ["Alice"],
    );
    expect(result.autoClassified).toEqual({ Alice: "internal" });
    expect(result.needsClassification).toEqual([
      "External Counsel",
      "Unknown Reviewer",
    ]);
  });
});

// ─── detectReviewRounds ──────────────────────────────────────────────────────────

describe("detectReviewRounds", () => {
  const d = (iso: string) => new Date(iso);

  it("detects clean two-party alternation with correct boundaries", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "redline" },
      { timestamp: d("2026-01-01T11:00:00Z"), authorName: "Alice", type: "comment" },
      { timestamp: d("2026-01-02T09:00:00Z"), authorName: "Bob", type: "redline" },
      { timestamp: d("2026-01-02T10:00:00Z"), authorName: "Bob", type: "redline" },
    ];
    const partyMap: PartyMap = { Alice: "internal", Bob: "counterparty" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.isClean).toBe(true);
    expect(result.rounds).toHaveLength(2);

    expect(result.rounds[0]).toEqual({
      party: "internal",
      startDate: d("2026-01-01T10:00:00Z"),
      endDate: d("2026-01-01T11:00:00Z"),
      redlineCount: 1,
      commentCount: 1,
    });
    expect(result.rounds[1]).toEqual({
      party: "counterparty",
      startDate: d("2026-01-02T09:00:00Z"),
      endDate: d("2026-01-02T10:00:00Z"),
      redlineCount: 2,
      commentCount: 0,
    });

    expect(result.suggestedBaselines).toEqual([d("2026-01-01T11:00:00Z")]);
  });

  it("detects four rounds with two suggested baselines", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "redline" },
      { timestamp: d("2026-01-02T10:00:00Z"), authorName: "Bob", type: "redline" },
      { timestamp: d("2026-01-03T10:00:00Z"), authorName: "Alice", type: "comment" },
      { timestamp: d("2026-01-04T10:00:00Z"), authorName: "Bob", type: "comment" },
    ];
    const partyMap: PartyMap = { Alice: "internal", Bob: "counterparty" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds).toHaveLength(4);
    expect(result.isClean).toBe(true);
    expect(result.suggestedBaselines).toHaveLength(2);
    expect(result.suggestedBaselines).toEqual([
      d("2026-01-01T10:00:00Z"),
      d("2026-01-03T10:00:00Z"),
    ]);
  });

  it("returns isClean: false when all changes are from one party", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "redline" },
      { timestamp: d("2026-01-01T11:00:00Z"), authorName: "Alice", type: "comment" },
    ];
    const partyMap: PartyMap = { Alice: "internal" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.isClean).toBe(false);
    expect(result.rounds).toHaveLength(1);
    expect(result.suggestedBaselines).toEqual([]);
  });

  it("returns empty rounds when no authors are in partyMap", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Unknown", type: "redline" },
      { timestamp: d("2026-01-02T10:00:00Z"), authorName: "Stranger", type: "comment" },
    ];
    const partyMap: PartyMap = { Alice: "internal" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds).toEqual([]);
    expect(result.suggestedBaselines).toEqual([]);
    expect(result.isClean).toBe(false);
  });

  it("returns empty result for empty changes array", () => {
    const result = detectReviewRounds([], { Alice: "internal" });

    expect(result.rounds).toEqual([]);
    expect(result.suggestedBaselines).toEqual([]);
    expect(result.isClean).toBe(false);
  });

  it("filters out changes with null-ish timestamps", () => {
    const changes = [
      { timestamp: null as unknown as Date, authorName: "Alice", type: "redline" as const },
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "redline" as const },
    ];
    const partyMap: PartyMap = { Alice: "internal" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]!.redlineCount).toBe(1);
  });

  it("sorts changes chronologically regardless of input order", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-03T10:00:00Z"), authorName: "Bob", type: "redline" },
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "redline" },
    ];
    const partyMap: PartyMap = { Alice: "internal", Bob: "counterparty" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds[0]!.party).toBe("internal");
    expect(result.rounds[1]!.party).toBe("counterparty");
  });

  it("groups multiple same-party authors into one round", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "redline" },
      { timestamp: d("2026-01-01T11:00:00Z"), authorName: "Carol", type: "comment" },
      { timestamp: d("2026-01-02T10:00:00Z"), authorName: "Bob", type: "redline" },
    ];
    const partyMap: PartyMap = {
      Alice: "internal",
      Carol: "internal",
      Bob: "counterparty",
    };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds).toHaveLength(2);
    expect(result.rounds[0]!.party).toBe("internal");
    expect(result.rounds[0]!.redlineCount).toBe(1);
    expect(result.rounds[0]!.commentCount).toBe(1);
  });

  it("does not suggest baseline when counterparty round precedes internal", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Bob", type: "redline" },
      { timestamp: d("2026-01-02T10:00:00Z"), authorName: "Alice", type: "redline" },
    ];
    const partyMap: PartyMap = { Alice: "internal", Bob: "counterparty" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.isClean).toBe(true);
    expect(result.suggestedBaselines).toEqual([]);
  });

  it("handles single change", () => {
    const changes: TimestampedChange[] = [
      { timestamp: d("2026-01-01T10:00:00Z"), authorName: "Alice", type: "comment" },
    ];
    const partyMap: PartyMap = { Alice: "internal" };

    const result = detectReviewRounds(changes, partyMap);

    expect(result.rounds).toHaveLength(1);
    expect(result.rounds[0]!.commentCount).toBe(1);
    expect(result.rounds[0]!.redlineCount).toBe(0);
    expect(result.isClean).toBe(false);
  });
});

// ─── isPostBaseline ──────────────────────────────────────────────────────────────

describe("isPostBaseline", () => {
  const baseline = new Date("2026-01-15T00:00:00Z");

  it("returns true when createdAt is null (conservative inclusion)", () => {
    expect(isPostBaseline(null, baseline)).toBe(true);
  });

  it("returns false when createdAt is before baseline", () => {
    expect(isPostBaseline(new Date("2026-01-14T23:59:59Z"), baseline)).toBe(false);
  });

  it("returns true when createdAt is after baseline", () => {
    expect(isPostBaseline(new Date("2026-01-15T00:00:01Z"), baseline)).toBe(true);
  });

  it("returns true when createdAt equals baseline exactly", () => {
    expect(isPostBaseline(new Date("2026-01-15T00:00:00Z"), baseline)).toBe(true);
  });
});
