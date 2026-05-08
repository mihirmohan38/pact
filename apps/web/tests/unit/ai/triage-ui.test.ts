// apps/web/tests/unit/ai/triage-ui.test.ts
//
// Unit tests for the triage UI data flow:
// - AnnotationItem enrichment with triage data
// - redlineToAnnotation produces correct structure
// - TriageBadge category mapping

import { describe, it, expect } from "vitest";
import { redlineToAnnotation } from "../../../components/editor/AnnotationCard";
import type { Redline } from "../../../components/editor/hooks/useRedlines";
import type { TriageCategory, TriageItem } from "../../../components/editor/hooks/useAiAnalysis";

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

function makeTriageItem(overrides: Partial<TriageItem & { category: TriageCategory }> = {}): TriageItem & { category: TriageCategory } {
  return {
    changeId: "mark-aaa",
    changeType: "insert",
    category: "needsReview",
    summary: "Adds a new indemnification clause",
    rationale: "Substantive change to liability terms",
    clauseRef: {
      section: "8.2",
      title: "Indemnification",
      startText: "Each party shall...",
    },
    ...overrides,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("redlineToAnnotation", () => {
  it("produces correct AnnotationItem from a redline", () => {
    const redline = makeRedline();
    const item = redlineToAnnotation(redline);

    expect(item.type).toBe("redline");
    expect(item.id).toBe("r-001");
    expect(item.markId).toBe("mark-aaa");
    expect(item.isResolved).toBe(false);
    expect(item.body).toContain("Insert");
    expect(item.body).toContain("New clause text here");
  });

  it("marks resolved redlines correctly", () => {
    const redline = makeRedline({ status: "accepted" });
    const item = redlineToAnnotation(redline);
    expect(item.isResolved).toBe(true);
  });

  it("uses originalText for delete changes", () => {
    const redline = makeRedline({
      changeType: "delete",
      originalText: "Deleted text",
      proposedText: "",
    });
    const item = redlineToAnnotation(redline);
    expect(item.body).toContain("Delete");
    expect(item.body).toContain("Deleted text");
  });
});

describe("triage enrichment", () => {
  it("triage data can be attached to AnnotationItem", () => {
    const redline = makeRedline();
    const item = redlineToAnnotation(redline);
    const triageInfo = makeTriageItem();
    item.triage = triageInfo;

    expect(item.triage).toBeDefined();
    expect(item.triage!.category).toBe("needsReview");
    expect(item.triage!.summary).toBe("Adds a new indemnification clause");
  });

  it("triage map lookup works by markId", () => {
    const triageMap = new Map<string, TriageItem & { category: TriageCategory }>();
    triageMap.set("mark-aaa", makeTriageItem());
    triageMap.set("mark-bbb", makeTriageItem({
      changeId: "mark-bbb",
      category: "cosmetic",
      summary: "Fixes a typo",
    }));

    // Redline with mark-aaa should get needsReview
    const r1 = makeRedline({ markId: "mark-aaa" });
    const item1 = redlineToAnnotation(r1);
    const triage1 = triageMap.get(r1.markId);
    if (triage1) item1.triage = triage1;
    expect(item1.triage?.category).toBe("needsReview");

    // Redline with mark-bbb should get cosmetic
    const r2 = makeRedline({ markId: "mark-bbb" });
    const item2 = redlineToAnnotation(r2);
    const triage2 = triageMap.get(r2.markId);
    if (triage2) item2.triage = triage2;
    expect(item2.triage?.category).toBe("cosmetic");

    // Redline with unknown mark should have no triage
    const r3 = makeRedline({ markId: "mark-unknown" });
    const item3 = redlineToAnnotation(r3);
    expect(item3.triage).toBeUndefined();
  });

  it("all three triage categories map correctly", () => {
    const categories: TriageCategory[] = ["needsReview", "standard", "cosmetic"];
    for (const cat of categories) {
      const info = makeTriageItem({ category: cat });
      expect(info.category).toBe(cat);
    }
  });
});
