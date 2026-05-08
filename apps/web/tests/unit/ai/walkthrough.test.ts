// apps/web/tests/unit/ai/walkthrough.test.ts
//
// Unit tests for the walkthrough module: composite keys, anchor sorting,
// finding action normalization, walkthrough builder, issues counter.

import { describe, it, expect } from "vitest";
import {
  anchorSortKey,
  compositeKey,
  parseCompositeKey,
  normalizeFindingActions,
  buildWalkthroughItems,
  countIssuesRemaining,
} from "../../../lib/ai/walkthrough";
import type { FindingAction } from "../../../lib/ai/walkthrough";
import type { ReviewFinding, PreSigningAlert } from "../../../lib/ai/schemas";
import type { ReviewAcceptable } from "../../../lib/ai/walkthrough";

// ─── Fixtures ────────────────────────────────────────────────────────────────

function makeFinding(anchorId: string, category: "risk" | "one_sided" | "vague" | "consistency" = "risk"): ReviewFinding {
  return {
    category,
    anchorId,
    clause: `Clause at ${anchorId}`,
    severity: "critical",
    finding: "Test finding",
    rationale: "Test rationale",
    negotiability: "high",
    customerData: false,
    escalateTo: [],
    suggestedLanguage: "Suggested text",
    currentLanguage: "Current text",
    insertAfter: null,
    linkedMarkId: null,
  } as ReviewFinding;
}

function makeAcceptable(anchorId: string): ReviewAcceptable {
  return { anchorId, clause: `Clause at ${anchorId}`, summary: "Looks good" };
}

function makeAlert(anchorId: string | null, alertType: "blank_field" | "missing_exhibit" | "executed" | "consistency" = "blank_field"): PreSigningAlert {
  return { anchorId, alertType, description: "Test alert" };
}

// ─── anchorSortKey ───────────────────────────────────────────────────────────

describe("anchorSortKey", () => {
  it("extracts numeric key from ¶N format", () => {
    expect(anchorSortKey("¶1")).toBe(1);
    expect(anchorSortKey("¶13")).toBe(13);
    expect(anchorSortKey("¶100")).toBe(100);
  });

  it("returns Infinity for null", () => {
    expect(anchorSortKey(null)).toBe(Infinity);
  });

  it("returns Infinity for non-matching strings", () => {
    expect(anchorSortKey("abc")).toBe(Infinity);
    expect(anchorSortKey("")).toBe(Infinity);
  });
});

// ─── compositeKey / parseCompositeKey ────────────────────────────────────────

describe("compositeKey", () => {
  it("creates review keys", () => {
    expect(compositeKey("review", "¶7")).toBe("review:¶7");
  });

  it("creates pre_signing keys", () => {
    expect(compositeKey("pre_signing", "¶22")).toBe("pre_signing:¶22");
  });
});

describe("parseCompositeKey", () => {
  it("parses review keys", () => {
    expect(parseCompositeKey("review:¶7")).toEqual({ source: "review", anchorId: "¶7" });
  });

  it("parses pre_signing keys", () => {
    expect(parseCompositeKey("pre_signing:¶22")).toEqual({ source: "pre_signing", anchorId: "¶22" });
  });

  it("returns null for keys without colon", () => {
    expect(parseCompositeKey("¶7")).toBeNull();
  });

  it("returns null for unknown sources", () => {
    expect(parseCompositeKey("triage:¶7")).toBeNull();
  });

  it("roundtrips correctly", () => {
    const key = compositeKey("review", "¶13");
    const parsed = parseCompositeKey(key);
    expect(parsed).toEqual({ source: "review", anchorId: "¶13" });
  });
});

// ─── normalizeFindingActions ─────────────────────────────────────────────────

describe("normalizeFindingActions", () => {
  it("passes through v2 keys and values unchanged", () => {
    const actions = {
      "review:¶7": { action: "dismissed" },
      "pre_signing:¶22": { action: "accepted_risk", note: "Low priority" },
    };
    const result = normalizeFindingActions(actions);
    expect(result).toEqual({
      "review:¶7": { action: "dismissed" },
      "pre_signing:¶22": { action: "accepted_risk", note: "Low priority" },
    });
  });

  it("adds review: prefix to bare anchor keys (v1 format)", () => {
    const actions = { "¶7": { action: "dismissed" } };
    const result = normalizeFindingActions(actions);
    expect(result["review:¶7"]).toEqual({ action: "dismissed" });
    expect(result["¶7"]).toBeUndefined();
  });

  it("converts string values to object format (v1 format)", () => {
    const actions = { "review:¶5": "applied" };
    const result = normalizeFindingActions(actions);
    expect(result["review:¶5"]).toEqual({ action: "applied" });
  });

  it("handles combined v1 legacy: bare key + string value", () => {
    const actions = { "¶3": "dismissed" };
    const result = normalizeFindingActions(actions);
    expect(result["review:¶3"]).toEqual({ action: "dismissed" });
  });

  it("skips invalid values silently", () => {
    const actions = {
      "review:¶1": { action: "dismissed" },
      "review:¶2": 42,
      "review:¶3": null,
      "review:¶4": true,
    };
    const result = normalizeFindingActions(actions);
    expect(Object.keys(result)).toEqual(["review:¶1"]);
  });

  it("returns empty object for empty input", () => {
    expect(normalizeFindingActions({})).toEqual({});
  });
});

// ─── buildWalkthroughItems ───────────────────────────────────────────────────

describe("buildWalkthroughItems", () => {
  it("merges findings, acceptable, and alerts into document order", () => {
    const findings = [makeFinding("¶10"), makeFinding("¶5")];
    const acceptable = [makeAcceptable("¶1"), makeAcceptable("¶15")];
    const alerts = [makeAlert("¶3")];
    const actions: Record<string, FindingAction> = {};

    const items = buildWalkthroughItems(findings, acceptable, alerts, actions);

    // Should be sorted by anchor: ¶1, ¶3, ¶5, ¶10, ¶15
    expect(items.map((i) => i.anchorId)).toEqual(["¶1", "¶3", "¶5", "¶10", "¶15"]);
    expect(items[0]!.type).toBe("acceptable");
    expect(items[1]!.type).toBe("alert");
    expect(items[2]!.type).toBe("finding");
    expect(items[3]!.type).toBe("finding");
    expect(items[4]!.type).toBe("acceptable");
  });

  it("excludes dismissed findings", () => {
    const findings = [makeFinding("¶5"), makeFinding("¶10")];
    const actions: Record<string, FindingAction> = {
      "review:¶5": { action: "dismissed" },
    };

    const items = buildWalkthroughItems(findings, [], [], actions);
    expect(items).toHaveLength(1);
    expect(items[0]!.anchorId).toBe("¶10");
  });

  it("includes applied and accepted_risk findings with action data", () => {
    const findings = [makeFinding("¶5"), makeFinding("¶10")];
    const actions: Record<string, FindingAction> = {
      "review:¶5": { action: "applied" },
      "review:¶10": { action: "accepted_risk", note: "Not a concern" },
    };

    const items = buildWalkthroughItems(findings, [], [], actions);
    expect(items).toHaveLength(2);

    const item5 = items[0]!;
    expect(item5.type).toBe("finding");
    if (item5.type === "finding") {
      expect(item5.action).toEqual({ action: "applied" });
    }

    const item10 = items[1]!;
    if (item10.type === "finding") {
      expect(item10.action).toEqual({ action: "accepted_risk", note: "Not a concern" });
    }
  });

  it("does not include action property on findings without actions", () => {
    const findings = [makeFinding("¶5")];
    const items = buildWalkthroughItems(findings, [], [], {});
    expect(items).toHaveLength(1);
    if (items[0]!.type === "finding") {
      expect(items[0]!.action).toBeUndefined();
    }
  });

  it("sorts null-anchor alerts to the end", () => {
    const findings = [makeFinding("¶5")];
    const alerts = [makeAlert(null, "executed")];

    const items = buildWalkthroughItems(findings, [], alerts, {});
    expect(items[0]!.type).toBe("finding");
    expect(items[1]!.type).toBe("alert");
    expect(items[1]!.anchorId).toBeNull();
  });

  it("returns empty array when all inputs are empty", () => {
    expect(buildWalkthroughItems([], [], [], {})).toEqual([]);
  });

  it("handles all findings dismissed", () => {
    const findings = [makeFinding("¶5"), makeFinding("¶10")];
    const actions: Record<string, FindingAction> = {
      "review:¶5": { action: "dismissed" },
      "review:¶10": { action: "dismissed" },
    };

    const items = buildWalkthroughItems(findings, [], [], actions);
    expect(items).toHaveLength(0);
  });
});

// ─── countIssuesRemaining ────────────────────────────────────────────────────

describe("countIssuesRemaining", () => {
  it("counts all findings when no actions exist", () => {
    const findings = [makeFinding("¶5"), makeFinding("¶10"), makeFinding("¶15")];
    expect(countIssuesRemaining(findings, {})).toBe(3);
  });

  it("excludes findings with any action (dismissed, applied, accepted_risk)", () => {
    const findings = [makeFinding("¶5"), makeFinding("¶10"), makeFinding("¶15")];
    const actions: Record<string, FindingAction> = {
      "review:¶5": { action: "dismissed" },
      "review:¶10": { action: "applied" },
    };
    expect(countIssuesRemaining(findings, actions)).toBe(1);
  });

  it("returns 0 when all findings have actions", () => {
    const findings = [makeFinding("¶5")];
    const actions: Record<string, FindingAction> = {
      "review:¶5": { action: "accepted_risk" },
    };
    expect(countIssuesRemaining(findings, actions)).toBe(0);
  });

  it("returns 0 for empty findings array", () => {
    expect(countIssuesRemaining([], {})).toBe(0);
  });
});
