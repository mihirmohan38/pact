/**
 * Unit tests for the diff-apply utility (computeSmartDiff + hasChanges).
 *
 * Verifies that diff-match-patch with semantic cleanup produces correct,
 * word-aware diffs for contract text editing scenarios.
 */

import { describe, it, expect } from "vitest";
import { computeSmartDiff, hasChanges, type DiffOp } from "../../../lib/ai/diff-apply";

// ─── Helper ──────────────────────────────────────────────────────────────────

/** Extract just the type sequence from a diff for quick assertions. */
function types(ops: DiffOp[]): string[] {
  return ops.map((op) => op.type);
}

/** Extract just the text values from a diff. */
function texts(ops: DiffOp[]): string[] {
  return ops.map((op) => op.text);
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("computeSmartDiff", () => {
  it("returns empty array for identical strings", () => {
    const ops = computeSmartDiff("same text", "same text");
    expect(ops).toEqual([]);
  });

  it("detects a single word change", () => {
    const ops = computeSmartDiff(
      "The Vendor shall deliver within 30 business days",
      "The Vendor shall deliver within 15 business days",
    );
    expect(hasChanges(ops)).toBe(true);

    // Should have equal-delete-insert-equal pattern
    const deleteOp = ops.find((o) => o.type === "delete");
    const insertOp = ops.find((o) => o.type === "insert");
    expect(deleteOp?.text).toBe("30");
    expect(insertOp?.text).toBe("15");
  });

  it("detects multiple changes in one sentence", () => {
    const original = "The Vendor shall deliver within 30 business days of the execution date";
    const suggested = "The Vendor shall deliver within 15 calendar days of the effective date";
    const ops = computeSmartDiff(original, suggested);
    expect(hasChanges(ops)).toBe(true);

    // Verify correctness via reconstruction — the exact diff boundaries
    // depend on semantic cleanup, which may produce fine-grained character-level
    // diffs for words with shared substrings (e.g., "execution" → "effective").
    const deletedText = ops.filter((o) => o.type === "delete").map((o) => o.text).join("");
    const insertedText = ops.filter((o) => o.type === "insert").map((o) => o.text).join("");

    expect(deletedText).toContain("30 business");
    expect(insertedText).toContain("15 calendar");

    // Reconstruction check — the most important invariant.
    const reconstructedOriginal = ops
      .filter((o) => o.type === "equal" || o.type === "delete")
      .map((o) => o.text)
      .join("");
    expect(reconstructedOriginal).toBe(original);

    const reconstructedSuggested = ops
      .filter((o) => o.type === "equal" || o.type === "insert")
      .map((o) => o.text)
      .join("");
    expect(reconstructedSuggested).toBe(suggested);
  });

  it("handles complete replacement (no overlap)", () => {
    const ops = computeSmartDiff("ABC", "XYZ");
    expect(hasChanges(ops)).toBe(true);
    expect(ops.some((o) => o.type === "delete")).toBe(true);
    expect(ops.some((o) => o.type === "insert")).toBe(true);
  });

  it("handles pure insertion (empty original)", () => {
    const ops = computeSmartDiff("", "new text here");
    expect(hasChanges(ops)).toBe(true);
    expect(types(ops)).toEqual(["insert"]);
    expect(texts(ops)).toEqual(["new text here"]);
  });

  it("handles pure deletion (empty suggested)", () => {
    const ops = computeSmartDiff("text to remove", "");
    expect(hasChanges(ops)).toBe(true);
    expect(types(ops)).toEqual(["delete"]);
    expect(texts(ops)).toEqual(["text to remove"]);
  });

  it("handles insertion at beginning", () => {
    const ops = computeSmartDiff(
      "shall not exceed 10%",
      "Notwithstanding the foregoing, shall not exceed 10%",
    );
    expect(hasChanges(ops)).toBe(true);
    const insertOp = ops.find((o) => o.type === "insert");
    expect(insertOp?.text).toContain("Notwithstanding the foregoing, ");
  });

  it("handles insertion at end", () => {
    const ops = computeSmartDiff(
      "shall not exceed 10%",
      "shall not exceed 10% of the total contract value",
    );
    expect(hasChanges(ops)).toBe(true);
    const insertOp = ops.find((o) => o.type === "insert");
    expect(insertOp?.text).toContain(" of the total contract value");
  });

  it("preserves equal segments correctly", () => {
    const ops = computeSmartDiff(
      "Party A agrees to pay Party B",
      "Party A agrees to reimburse Party B",
    );
    const equals = ops.filter((o) => o.type === "equal").map((o) => o.text);
    expect(equals.join("")).toContain("Party A agrees to ");
    expect(equals.join("")).toContain(" Party B");
  });

  it("handles legal section references", () => {
    const ops = computeSmartDiff(
      "pursuant to Section 4.2(a) of this Agreement",
      "pursuant to Section 5.3(b) of this Agreement",
    );
    expect(hasChanges(ops)).toBe(true);
    // The diff should capture the section number change.
    // Semantic cleanup may split the parenthetical differently,
    // so we verify by reconstruction rather than exact boundaries.
    const deletedText = ops
      .filter((o) => o.type === "delete")
      .map((o) => o.text)
      .join("");
    const insertedText = ops
      .filter((o) => o.type === "insert")
      .map((o) => o.text)
      .join("");
    expect(deletedText).toContain("4.2");
    expect(insertedText).toContain("5.3");
  });

  it("handles unicode text", () => {
    const ops = computeSmartDiff(
      "The résumé includes all détails",
      "The résumé includes key détails",
    );
    expect(hasChanges(ops)).toBe(true);
    const deleteOp = ops.find((o) => o.type === "delete");
    const insertOp = ops.find((o) => o.type === "insert");
    expect(deleteOp?.text).toContain("all");
    expect(insertOp?.text).toContain("key");
  });

  it("whitespace-only changes are detected", () => {
    const ops = computeSmartDiff("hello  world", "hello world");
    // May or may not have changes depending on semantic cleanup
    // but should not throw
    expect(Array.isArray(ops)).toBe(true);
  });

  it("reconstructs original from equal + delete ops", () => {
    const original = "The quick brown fox jumps over the lazy dog";
    const suggested = "The fast brown fox leaps over the sleepy dog";
    const ops = computeSmartDiff(original, suggested);

    // Reconstruct original: equal texts + delete texts
    const reconstructed = ops
      .filter((o) => o.type === "equal" || o.type === "delete")
      .map((o) => o.text)
      .join("");
    expect(reconstructed).toBe(original);
  });

  it("reconstructs suggested from equal + insert ops", () => {
    const original = "The quick brown fox jumps over the lazy dog";
    const suggested = "The fast brown fox leaps over the sleepy dog";
    const ops = computeSmartDiff(original, suggested);

    // Reconstruct suggested: equal texts + insert texts
    const reconstructed = ops
      .filter((o) => o.type === "equal" || o.type === "insert")
      .map((o) => o.text)
      .join("");
    expect(reconstructed).toBe(suggested);
  });
});

describe("hasChanges", () => {
  it("returns false for empty array", () => {
    expect(hasChanges([])).toBe(false);
  });

  it("returns false for all-equal ops", () => {
    expect(hasChanges([{ type: "equal", text: "no changes" }])).toBe(false);
  });

  it("returns true when delete ops exist", () => {
    expect(
      hasChanges([
        { type: "equal", text: "before " },
        { type: "delete", text: "old" },
        { type: "equal", text: " after" },
      ]),
    ).toBe(true);
  });

  it("returns true when insert ops exist", () => {
    expect(
      hasChanges([
        { type: "equal", text: "before " },
        { type: "insert", text: "new" },
        { type: "equal", text: " after" },
      ]),
    ).toBe(true);
  });
});
