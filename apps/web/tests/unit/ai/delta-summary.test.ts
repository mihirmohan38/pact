// apps/web/tests/unit/ai/delta-summary.test.ts
//
// Unit tests for computeChangeSummary — mocks the DB layer.
//
// Test strategy:
//   - Mock @pact/db module to avoid real database calls.
//   - Verify the ChangeSummary shape is returned correctly.
//   - Test all filter combinations and edge cases.

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── DB Mock Setup ──────────────────────────────────────────────────────────

// vi.mock factory is hoisted — cannot reference outer variables.
// Use vi.hoisted() to create the mock functions that both the mock
// factory and the tests can reference.
const { mockWhere, mockFrom, mockSelect } = vi.hoisted(() => {
  const mockWhere = vi.fn();
  const mockFrom = vi.fn().mockImplementation(() => ({ where: mockWhere }));
  const mockSelect = vi.fn().mockImplementation(() => ({ from: mockFrom }));
  return { mockWhere, mockFrom, mockSelect };
});

vi.mock("@pact/db", () => {
  return {
    db: {
      select: mockSelect,
    },
    redlines: {
      contractId: "redlines.contractId",
      createdAt: "redlines.createdAt",
      party: "redlines.party",
      proposedText: "redlines.proposedText",
    },
    comments: {
      contractId: "comments.contractId",
      createdAt: "comments.createdAt",
      party: "comments.party",
    },
  };
});

// Mock drizzle-orm operators — we just need them not to throw.
vi.mock("drizzle-orm", () => ({
  eq: vi.fn((...args: unknown[]) => ({ type: "eq", args })),
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  gte: vi.fn((...args: unknown[]) => ({ type: "gte", args })),
  sql: Object.assign(
    (strings: TemplateStringsArray, ..._values: unknown[]) => ({
      type: "sql",
      strings: [...strings],
    }),
    {
      raw: (s: string) => ({ type: "sql_raw", value: s }),
    },
  ),
}));

// Import AFTER mocks are set up
import { computeChangeSummary } from "../../../lib/ai/delta-summary";

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("computeChangeSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Re-wire the chain after clearAllMocks (which resets implementations)
    mockFrom.mockImplementation(() => ({ where: mockWhere }));
    mockSelect.mockImplementation(() => ({ from: mockFrom }));
  });

  it("returns zero counts when no matching changes exist", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 0, totalChars: 0 }])
      .mockResolvedValueOnce([{ count: 0 }]);

    const result = await computeChangeSummary("contract-1", {});

    expect(result).toEqual({
      redlinesAdded: 0,
      commentsAdded: 0,
      wordsChanged: 0,
    });
  });

  it("counts redlines and comments correctly", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 4, totalChars: 250 }])
      .mockResolvedValueOnce([{ count: 2 }]);

    const result = await computeChangeSummary("contract-1", {});

    expect(result).toEqual({
      redlinesAdded: 4,
      commentsAdded: 2,
      wordsChanged: 50, // 250 / 5
    });
  });

  it("estimates words changed from total character count", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 1, totalChars: 100 }])
      .mockResolvedValueOnce([{ count: 0 }]);

    const result = await computeChangeSummary("contract-1", {});

    expect(result.wordsChanged).toBe(20); // 100 / 5
  });

  it("calls db.select twice (redlines + comments)", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 0, totalChars: 0 }])
      .mockResolvedValueOnce([{ count: 0 }]);

    await computeChangeSummary("contract-1", {});

    expect(mockSelect).toHaveBeenCalledTimes(2);
  });

  it("passes baseline date filter when provided", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 1, totalChars: 50 }])
      .mockResolvedValueOnce([{ count: 1 }]);

    const { gte } = await import("drizzle-orm");

    const baselineDate = new Date("2026-01-10");
    await computeChangeSummary("contract-1", { baselineDate });

    // gte should be called for both redlines and comments queries
    expect(gte).toHaveBeenCalled();
  });

  it("passes party filter when provided", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 3, totalChars: 150 }])
      .mockResolvedValueOnce([{ count: 1 }]);

    const { eq } = await import("drizzle-orm");

    await computeChangeSummary("contract-1", {
      partyFilter: "counterparty",
    });

    // eq should be called with the party filter value
    expect(eq).toHaveBeenCalled();
  });

  it("handles empty DB results gracefully", async () => {
    mockWhere
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const result = await computeChangeSummary("contract-1", {});

    expect(result).toEqual({
      redlinesAdded: 0,
      commentsAdded: 0,
      wordsChanged: 0,
    });
  });

  it("handles combined baseline date + party filter", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 2, totalChars: 80 }])
      .mockResolvedValueOnce([{ count: 1 }]);

    const { eq, gte } = await import("drizzle-orm");

    const result = await computeChangeSummary("contract-1", {
      baselineDate: new Date("2026-01-10"),
      partyFilter: "counterparty",
    });

    // Both eq and gte should be called
    expect(eq).toHaveBeenCalled();
    expect(gte).toHaveBeenCalled();

    expect(result).toEqual({
      redlinesAdded: 2,
      commentsAdded: 1,
      wordsChanged: 16, // 80 / 5
    });
  });

  it("rounds word estimate correctly", async () => {
    mockWhere
      .mockResolvedValueOnce([{ count: 1, totalChars: 7 }])
      .mockResolvedValueOnce([{ count: 0 }]);

    const result = await computeChangeSummary("contract-1", {});

    // 7 / 5 = 1.4, rounded to 1
    expect(result.wordsChanged).toBe(1);
  });
});
