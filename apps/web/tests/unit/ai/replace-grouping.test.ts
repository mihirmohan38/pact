/**
 * Unit tests for Replace redline grouping logic.
 *
 * Tests the data flow for grouped replace redlines (delete + insert pairs
 * sharing a groupId) across annotation cards and panels.
 *
 * Edge cases tested:
 *   1. Group with multiple delete+insert pairs (diff-based replace)
 *   2. Text aggregation order matches document order
 *   3. Group with single delete+insert pair (simple replace)
 *   4. Standalone insert (no groupId) — unchanged behavior
 *   5. Standalone delete (no groupId) — unchanged behavior
 *   6. Group where insertion text is updated (extendInsertion)
 *   7. Group where all insertion members are resolved — degrades gracefully
 *   8. Mixed: grouped and standalone redlines in same list
 *   9. redlineToAnnotation still works for ungrouped redlines
 */

import { describe, it, expect } from "vitest";
import { redlineToAnnotation } from "../../../components/editor/AnnotationCard";
import type { AnnotationItem } from "../../../components/editor/AnnotationCard";
import type { Redline } from "../../../components/editor/hooks/useRedlines";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeRedline(overrides: Partial<Redline> = {}): Redline {
  return {
    id: "r-001",
    contractId: "c-001",
    markId: "mark-aaa",
    groupId: null,
    changeType: "insert",
    authorId: "u-001",
    authorDisplayName: "Alice",
    party: "internal",
    status: "pending",
    source: "manual",
    originalText: null,
    proposedText: "New clause text here",
    resolvedBy: null,
    resolvedAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    statusLabel: "Pending their review",
    availableActions: ["accept", "reject"],
    threads: [],
    ...overrides,
  };
}

/**
 * Simulate the grouping logic from AnnotationsPanel.
 * This mirrors the useMemo in AnnotationsPanel that builds grouped items.
 */
function buildGroupedAnnotations(redlines: Redline[]): AnnotationItem[] {
  const processedGroups = new Set<string>();
  const items: AnnotationItem[] = [];

  for (const r of redlines) {
    if (r.groupId && processedGroups.has(r.groupId)) continue;
    if (r.groupId) {
      processedGroups.add(r.groupId);
      const members = redlines.filter((s) => s.groupId === r.groupId);
      if (members.length > 1) {
        const dels = members.filter((m) => m.changeType === "delete");
        const inss = members.filter((m) => m.changeType === "insert");
        const delText = dels
          .map((d) => d.originalText ?? d.proposedText)
          .join("");
        const insText = inss.map((i) => i.proposedText).join("");
        const representative = dels[0] ?? members[0]!;
        items.push({
          type: "redline",
          id: representative.id,
          markId: representative.markId,
          authorDisplayName: representative.authorDisplayName,
          createdAt: representative.createdAt,
          body: `Replace: "${delText}" → "${insText}"`,
          isResolved: representative.status !== "pending",
          redline: representative,
          groupMembers: members,
        });
        continue;
      }
    }
    items.push(redlineToAnnotation(r));
  }

  return items;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("Replace redline grouping", () => {
  const GROUP_ID = "group-abc-123";

  // ── Edge case 1: Multiple delete+insert pairs in one group ──────────

  it("aggregates text from multiple delete+insert pairs in a group", () => {
    // Simulates a diff that produced three changes in one sentence:
    // "within 30 business days" → "within 15 calendar days"
    // Diff ops: equal("within "), delete("30"), insert("15"),
    //           equal(" "), delete("business"), insert("calendar"),
    //           equal(" days")
    const redlines: Redline[] = [
      makeRedline({
        id: "del-1",
        markId: "m-del-1",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "30",
        proposedText: "30",
        createdAt: "2026-01-01T00:00:00Z",
      }),
      makeRedline({
        id: "ins-1",
        markId: "m-ins-1",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "15",
        createdAt: "2026-01-01T00:00:01Z",
      }),
      makeRedline({
        id: "del-2",
        markId: "m-del-2",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "business",
        proposedText: "business",
        createdAt: "2026-01-01T00:00:02Z",
      }),
      makeRedline({
        id: "ins-2",
        markId: "m-ins-2",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "calendar",
        createdAt: "2026-01-01T00:00:03Z",
      }),
    ];

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(1);
    expect(items[0]!.body).toBe('Replace: "30business" → "15calendar"');
    expect(items[0]!.groupMembers).toHaveLength(4);
  });

  // ── Edge case 2: Text aggregation preserves order ───────────────────

  it("aggregates delete and insert texts in array order", () => {
    const redlines: Redline[] = [
      makeRedline({
        id: "del-a",
        markId: "m-del-a",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "AAA",
        proposedText: "AAA",
      }),
      makeRedline({
        id: "del-b",
        markId: "m-del-b",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "BBB",
        proposedText: "BBB",
      }),
      makeRedline({
        id: "ins-a",
        markId: "m-ins-a",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "XXX",
      }),
      makeRedline({
        id: "ins-b",
        markId: "m-ins-b",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "YYY",
      }),
    ];

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(1);
    expect(items[0]!.body).toContain("AAABBB");
    expect(items[0]!.body).toContain("XXXYYY");
  });

  // ── Edge case 3: Simple replace (one delete + one insert) ───────────

  it("groups a simple delete+insert pair", () => {
    const redlines: Redline[] = [
      makeRedline({
        id: "del-1",
        markId: "m-del",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "old text",
        proposedText: "old text",
      }),
      makeRedline({
        id: "ins-1",
        markId: "m-ins",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "new text",
      }),
    ];

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(1);
    expect(items[0]!.body).toBe('Replace: "old text" → "new text"');
    expect(items[0]!.groupMembers).toHaveLength(2);
    expect(items[0]!.redline?.changeType).toBe("delete"); // representative is deletion
  });

  // ── Edge case 4: Standalone insert (no groupId) ─────────────────────

  it("does not group standalone inserts", () => {
    const redline = makeRedline({
      id: "ins-solo",
      markId: "m-solo",
      groupId: null,
      changeType: "insert",
      proposedText: "standalone text",
    });

    const items = buildGroupedAnnotations([redline]);

    expect(items).toHaveLength(1);
    expect(items[0]!.body).toContain("Insert");
    expect(items[0]!.body).toContain("standalone text");
    expect(items[0]!.groupMembers).toBeUndefined();
  });

  // ── Edge case 5: Standalone delete (no groupId) ─────────────────────

  it("does not group standalone deletes", () => {
    const redline = makeRedline({
      id: "del-solo",
      markId: "m-solo",
      groupId: null,
      changeType: "delete",
      originalText: "removed text",
      proposedText: "removed text",
    });

    const items = buildGroupedAnnotations([redline]);

    expect(items).toHaveLength(1);
    expect(items[0]!.body).toContain("Delete");
    expect(items[0]!.body).toContain("removed text");
    expect(items[0]!.groupMembers).toBeUndefined();
  });

  // ── Edge case 6: Insertion text updated (extendInsertion) ───────────

  it("reflects updated proposedText after extendInsertion", () => {
    const redlines: Redline[] = [
      makeRedline({
        id: "del-1",
        markId: "m-del",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "old",
        proposedText: "old",
      }),
      makeRedline({
        id: "ins-1",
        markId: "m-ins",
        groupId: GROUP_ID,
        changeType: "insert",
        // Simulates extendInsertion having updated the text from "ne" to "new text"
        proposedText: "new text",
      }),
    ];

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(1);
    expect(items[0]!.body).toBe('Replace: "old" → "new text"');

    // Simulate another keystroke extending the insertion
    redlines[1]!.proposedText = "new text extended";
    const updated = buildGroupedAnnotations(redlines);
    expect(updated[0]!.body).toBe('Replace: "old" → "new text extended"');
  });

  // ── Edge case 7: Group where some members are resolved ──────────────

  it("still shows group when some members are resolved", () => {
    const redlines: Redline[] = [
      makeRedline({
        id: "del-1",
        markId: "m-del",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "old",
        proposedText: "old",
        status: "accepted", // already accepted
      }),
      makeRedline({
        id: "ins-1",
        markId: "m-ins",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "new",
        status: "accepted",
      }),
    ];

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(1);
    expect(items[0]!.isResolved).toBe(true);
  });

  // ── Edge case 8: Mixed grouped and standalone redlines ──────────────

  it("handles mixed grouped and standalone redlines", () => {
    const redlines: Redline[] = [
      // Standalone insert
      makeRedline({
        id: "solo-ins",
        markId: "m-solo-ins",
        groupId: null,
        changeType: "insert",
        proposedText: "solo insert",
        createdAt: "2026-01-01T00:00:00Z",
      }),
      // Grouped replace
      makeRedline({
        id: "grp-del",
        markId: "m-grp-del",
        groupId: GROUP_ID,
        changeType: "delete",
        originalText: "old",
        proposedText: "old",
        createdAt: "2026-01-02T00:00:00Z",
      }),
      makeRedline({
        id: "grp-ins",
        markId: "m-grp-ins",
        groupId: GROUP_ID,
        changeType: "insert",
        proposedText: "new",
        createdAt: "2026-01-02T00:00:01Z",
      }),
      // Standalone delete
      makeRedline({
        id: "solo-del",
        markId: "m-solo-del",
        groupId: null,
        changeType: "delete",
        originalText: "solo delete",
        proposedText: "solo delete",
        createdAt: "2026-01-03T00:00:00Z",
      }),
    ];

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(3);
    expect(items[0]!.body).toContain("Insert");
    expect(items[1]!.body).toContain("Replace");
    expect(items[2]!.body).toContain("Delete");
  });

  // ── Edge case 9: redlineToAnnotation for ungrouped ──────────────────

  it("redlineToAnnotation produces correct structure for ungrouped insert", () => {
    const redline = makeRedline({
      changeType: "insert",
      proposedText: "some new text",
    });

    const item = redlineToAnnotation(redline);

    expect(item.type).toBe("redline");
    expect(item.body).toBe('Insert: "some new text"');
    expect(item.groupMembers).toBeUndefined();
  });

  it("redlineToAnnotation produces correct structure for ungrouped delete", () => {
    const redline = makeRedline({
      changeType: "delete",
      originalText: "deleted text",
      proposedText: "deleted text",
    });

    const item = redlineToAnnotation(redline);

    expect(item.body).toBe('Delete: "deleted text"');
    expect(item.groupMembers).toBeUndefined();
  });

  // ── Edge case 10: Group deduplication — same groupId only one item ──

  it("deduplicates: multiple members with same groupId produce one item", () => {
    // 6 members (3 delete + 3 insert) all in one group
    const redlines: Redline[] = [];
    for (let i = 0; i < 3; i++) {
      redlines.push(
        makeRedline({
          id: `del-${i}`,
          markId: `m-del-${i}`,
          groupId: GROUP_ID,
          changeType: "delete",
          originalText: `D${i}`,
          proposedText: `D${i}`,
        }),
      );
      redlines.push(
        makeRedline({
          id: `ins-${i}`,
          markId: `m-ins-${i}`,
          groupId: GROUP_ID,
          changeType: "insert",
          proposedText: `I${i}`,
        }),
      );
    }

    const items = buildGroupedAnnotations(redlines);

    expect(items).toHaveLength(1);
    expect(items[0]!.groupMembers).toHaveLength(6);
    expect(items[0]!.body).toContain("D0D1D2");
    expect(items[0]!.body).toContain("I0I1I2");
  });

  // ── Edge case 11: Single member with groupId (orphaned) ─────────────

  it("treats a single member with groupId as standalone (no partner)", () => {
    const redline = makeRedline({
      id: "orphan",
      markId: "m-orphan",
      groupId: "orphan-group",
      changeType: "delete",
      originalText: "orphaned",
      proposedText: "orphaned",
    });

    const items = buildGroupedAnnotations([redline]);

    // Single member group falls through to redlineToAnnotation
    expect(items).toHaveLength(1);
    expect(items[0]!.body).toContain("Delete");
    expect(items[0]!.groupMembers).toBeUndefined();
  });
});
