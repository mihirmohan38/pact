/**
 * Unit tests for party-scoped visibility model.
 *
 * Tests:
 *   1. Party-scoped comment visibility filtering logic
 *   2. Party-scoped thread reply filtering logic
 *   3. Comment resolution guards (who can resolve what)
 *   4. Reply authorship / visibility enforcement
 *   5. Bulk redline action with mixed-party redlines
 *   6. New Zod schemas (CreateThreadReplySchema, BulkRedlineActionSchema)
 *
 * These are pure function / schema validation tests — no DB, no HTTP.
 */

import { describe, it, expect } from "vitest";
import {
  CreateThreadReplySchema,
  BulkRedlineActionSchema,
  CreateCommentSchema,
} from "@pact/types";
import { enforceOppositeParty } from "@/lib/enforce-opposite-party";

// ── CreateThreadReplySchema ──────────────────────────────────────────────────

describe("CreateThreadReplySchema", () => {
  it("accepts valid reply with explicit visibility", () => {
    const result = CreateThreadReplySchema.safeParse({
      body: "I agree with this.",
      visibility: "external",
    });
    expect(result.success).toBe(true);
    expect(result.data!.visibility).toBe("external");
  });

  it("defaults visibility to 'internal' when omitted", () => {
    const result = CreateThreadReplySchema.safeParse({
      body: "Internal note for our team.",
    });
    expect(result.success).toBe(true);
    expect(result.data!.visibility).toBe("internal");
  });

  it("rejects empty body", () => {
    const result = CreateThreadReplySchema.safeParse({
      body: "",
      visibility: "internal",
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid visibility value", () => {
    const result = CreateThreadReplySchema.safeParse({
      body: "Hello",
      visibility: "group",
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing body", () => {
    const result = CreateThreadReplySchema.safeParse({
      visibility: "internal",
    });
    expect(result.success).toBe(false);
  });
});

// ── BulkRedlineActionSchema ──────────────────────────────────────────────────

describe("BulkRedlineActionSchema", () => {
  it("accepts 'accept' action without redlineIds (targets all pending)", () => {
    const result = BulkRedlineActionSchema.safeParse({
      action: "accept",
    });
    expect(result.success).toBe(true);
    expect(result.data!.redlineIds).toBeUndefined();
  });

  it("accepts 'reject' action with specific redlineIds", () => {
    const result = BulkRedlineActionSchema.safeParse({
      action: "reject",
      redlineIds: [
        "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        "b2c3d4e5-f6a7-8901-bcde-f12345678901",
      ],
    });
    expect(result.success).toBe(true);
    expect(result.data!.redlineIds).toHaveLength(2);
  });

  it("rejects invalid action", () => {
    const result = BulkRedlineActionSchema.safeParse({
      action: "withdraw",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty redlineIds array", () => {
    const result = BulkRedlineActionSchema.safeParse({
      action: "accept",
      redlineIds: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-UUID redlineIds", () => {
    const result = BulkRedlineActionSchema.safeParse({
      action: "accept",
      redlineIds: ["not-a-uuid"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing action", () => {
    const result = BulkRedlineActionSchema.safeParse({
      redlineIds: ["a1b2c3d4-e5f6-7890-abcd-ef1234567890"],
    });
    expect(result.success).toBe(false);
  });
});

// ── Party-scoped visibility: comment filtering logic ─────────────────────────
//
// These tests verify the filtering predicate used by the comments GET route.
// The actual SQL filter is: (visibility='external') OR (visibility='internal' AND party=callerParty)
// We test the equivalent JS predicate to ensure correctness.

type CommentRow = {
  id: string;
  visibility: "internal" | "external";
  party: "internal" | "counterparty";
};

function filterCommentsForParty(
  comments: CommentRow[],
  callerParty: "internal" | "counterparty"
): CommentRow[] {
  return comments.filter(
    (c) =>
      c.visibility === "external" ||
      (c.visibility === "internal" && c.party === callerParty)
  );
}

describe("Party-scoped comment visibility filtering", () => {
  const allComments: CommentRow[] = [
    { id: "c1", visibility: "internal", party: "internal" },
    { id: "c2", visibility: "internal", party: "counterparty" },
    { id: "c3", visibility: "external", party: "internal" },
    { id: "c4", visibility: "external", party: "counterparty" },
  ];

  it("internal caller sees own internal + all external comments", () => {
    const visible = filterCommentsForParty(allComments, "internal");
    const ids = visible.map((c) => c.id);
    expect(ids).toContain("c1"); // own internal
    expect(ids).toContain("c3"); // external from internal
    expect(ids).toContain("c4"); // external from counterparty
    expect(ids).not.toContain("c2"); // counterparty's internal — MUST NOT see
  });

  it("counterparty caller sees own internal + all external comments", () => {
    const visible = filterCommentsForParty(allComments, "counterparty");
    const ids = visible.map((c) => c.id);
    expect(ids).toContain("c2"); // own internal
    expect(ids).toContain("c3"); // external from internal
    expect(ids).toContain("c4"); // external from counterparty
    expect(ids).not.toContain("c1"); // internal party's internal — MUST NOT see
  });

  it("internal caller CANNOT see counterparty internal (critical security)", () => {
    const visible = filterCommentsForParty(allComments, "internal");
    const counterpartyInternal = visible.filter(
      (c) => c.visibility === "internal" && c.party === "counterparty"
    );
    expect(counterpartyInternal).toHaveLength(0);
  });

  it("counterparty caller CANNOT see org internal (critical security)", () => {
    const visible = filterCommentsForParty(allComments, "counterparty");
    const orgInternal = visible.filter(
      (c) => c.visibility === "internal" && c.party === "internal"
    );
    expect(orgInternal).toHaveLength(0);
  });

  it("empty comment list returns empty for any party", () => {
    expect(filterCommentsForParty([], "internal")).toEqual([]);
    expect(filterCommentsForParty([], "counterparty")).toEqual([]);
  });

  it("all-external comments are visible to both parties", () => {
    const externalOnly: CommentRow[] = [
      { id: "e1", visibility: "external", party: "internal" },
      { id: "e2", visibility: "external", party: "counterparty" },
    ];
    expect(filterCommentsForParty(externalOnly, "internal")).toHaveLength(2);
    expect(filterCommentsForParty(externalOnly, "counterparty")).toHaveLength(2);
  });

  it("all-internal comments: each party sees only their own", () => {
    const internalOnly: CommentRow[] = [
      { id: "i1", visibility: "internal", party: "internal" },
      { id: "i2", visibility: "internal", party: "counterparty" },
    ];
    const forInternal = filterCommentsForParty(internalOnly, "internal");
    expect(forInternal.map((c) => c.id)).toEqual(["i1"]);

    const forCounterparty = filterCommentsForParty(internalOnly, "counterparty");
    expect(forCounterparty.map((c) => c.id)).toEqual(["i2"]);
  });
});

// ── Party-scoped thread reply filtering ──────────────────────────────────────
// Same predicate applied to thread replies.

type ThreadRow = {
  id: string;
  visibility: "internal" | "external";
  party: "internal" | "counterparty";
};

function filterThreadsForParty(
  threads: ThreadRow[],
  callerParty: "internal" | "counterparty"
): ThreadRow[] {
  return threads.filter(
    (t) =>
      t.visibility === "external" ||
      (t.visibility === "internal" && t.party === callerParty)
  );
}

describe("Party-scoped thread reply filtering", () => {
  const mixedThread: ThreadRow[] = [
    { id: "t1", visibility: "internal", party: "internal" },     // org's internal discussion
    { id: "t2", visibility: "external", party: "internal" },     // shared reply from org
    { id: "t3", visibility: "internal", party: "counterparty" }, // counterparty's internal
    { id: "t4", visibility: "external", party: "counterparty" }, // shared reply from counterparty
  ];

  it("internal caller sees own internal + all shared replies", () => {
    const visible = filterThreadsForParty(mixedThread, "internal");
    const ids = visible.map((t) => t.id);
    expect(ids).toEqual(["t1", "t2", "t4"]); // own internal, both externals
    expect(ids).not.toContain("t3"); // counterparty internal hidden
  });

  it("counterparty caller sees own internal + all shared replies", () => {
    const visible = filterThreadsForParty(mixedThread, "counterparty");
    const ids = visible.map((t) => t.id);
    expect(ids).toEqual(["t2", "t3", "t4"]); // both externals, own internal
    expect(ids).not.toContain("t1"); // org internal hidden
  });
});

// ── Comment resolution guards ────────────────────────────────────────────────
// Tests for the rule: internal-visibility comments can only be resolved by the
// authoring party; external-visibility comments can be resolved by either party.

type ResolveCheck = {
  commentVisibility: "internal" | "external";
  commentParty: "internal" | "counterparty";
  callerParty: "internal" | "counterparty";
};

function canResolveComment(check: ResolveCheck): boolean {
  if (check.commentVisibility === "external") return true;
  return check.commentParty === check.callerParty;
}

describe("Comment resolution guards", () => {
  it("either party can resolve an external comment", () => {
    expect(canResolveComment({
      commentVisibility: "external", commentParty: "internal", callerParty: "counterparty",
    })).toBe(true);
    expect(canResolveComment({
      commentVisibility: "external", commentParty: "counterparty", callerParty: "internal",
    })).toBe(true);
  });

  it("internal party can resolve their own internal comment", () => {
    expect(canResolveComment({
      commentVisibility: "internal", commentParty: "internal", callerParty: "internal",
    })).toBe(true);
  });

  it("counterparty can resolve their own internal comment", () => {
    expect(canResolveComment({
      commentVisibility: "internal", commentParty: "counterparty", callerParty: "counterparty",
    })).toBe(true);
  });

  it("internal party CANNOT resolve counterparty's internal comment", () => {
    expect(canResolveComment({
      commentVisibility: "internal", commentParty: "counterparty", callerParty: "internal",
    })).toBe(false);
  });

  it("counterparty CANNOT resolve org's internal comment", () => {
    expect(canResolveComment({
      commentVisibility: "internal", commentParty: "internal", callerParty: "counterparty",
    })).toBe(false);
  });
});

// ── Reply visibility enforcement ─────────────────────────────────────────────
// Tests for the rule: callers can only reply to comments they can see.
// Internal comments: only the authoring party can reply.
// External comments: any party can reply.

type ReplyCheck = {
  commentVisibility: "internal" | "external";
  commentParty: "internal" | "counterparty";
  callerParty: "internal" | "counterparty";
};

function canReplyToComment(check: ReplyCheck): boolean {
  if (check.commentVisibility === "external") return true;
  return check.commentParty === check.callerParty;
}

describe("Reply visibility enforcement", () => {
  it("any party can reply to an external comment", () => {
    expect(canReplyToComment({
      commentVisibility: "external", commentParty: "internal", callerParty: "counterparty",
    })).toBe(true);
  });

  it("internal party can reply to their own internal comment", () => {
    expect(canReplyToComment({
      commentVisibility: "internal", commentParty: "internal", callerParty: "internal",
    })).toBe(true);
  });

  it("counterparty CANNOT reply to org's internal comment", () => {
    expect(canReplyToComment({
      commentVisibility: "internal", commentParty: "internal", callerParty: "counterparty",
    })).toBe(false);
  });
});

// ── Bulk redline: partial success with mixed-party redlines ──────────────────
// Tests that enforceOppositeParty correctly partitions redlines when called
// in a bulk context (some resolvable, some skipped).

describe("Bulk redline mixed-party enforcement", () => {
  const redlines = [
    { id: "r1", party: "internal" as const },      // own redline — can't accept
    { id: "r2", party: "counterparty" as const },   // other party's — can accept
    { id: "r3", party: "internal" as const },        // own — can't accept
    { id: "r4", party: "counterparty" as const },   // other party's — can accept
  ];

  it("internal caller: can only accept counterparty redlines", () => {
    const resolvable: string[] = [];
    const skipped: string[] = [];

    for (const r of redlines) {
      const result = enforceOppositeParty({
        redlineParty: r.party,
        callerParty: "internal",
        isContractOwner: false,
        hasExternalUsers: true,
        action: "accept",
      });
      if (result.allowed) resolvable.push(r.id);
      else skipped.push(r.id);
    }

    expect(resolvable).toEqual(["r2", "r4"]);
    expect(skipped).toEqual(["r1", "r3"]);
  });

  it("counterparty caller: can only accept internal redlines", () => {
    const resolvable: string[] = [];
    const skipped: string[] = [];

    for (const r of redlines) {
      const result = enforceOppositeParty({
        redlineParty: r.party,
        callerParty: "counterparty",
        isContractOwner: false,
        hasExternalUsers: true,
        action: "accept",
      });
      if (result.allowed) resolvable.push(r.id);
      else skipped.push(r.id);
    }

    expect(resolvable).toEqual(["r1", "r3"]);
    expect(skipped).toEqual(["r2", "r4"]);
  });

  it("drafting mode (no external users): internal caller can accept all", () => {
    const resolvable: string[] = [];

    for (const r of redlines) {
      const result = enforceOppositeParty({
        redlineParty: r.party,
        callerParty: "internal",
        isContractOwner: false,
        hasExternalUsers: false,
        action: "accept",
      });
      if (result.allowed) resolvable.push(r.id);
    }

    // In draft mode, internal users can accept any redline (no counterparty constraint).
    // Note: counterparty redlines don't exist in drafting mode in practice,
    // but the logic allows it for edge-case safety.
    expect(resolvable).toEqual(["r1", "r2", "r3", "r4"]);
  });

  it("owner override: can accept all regardless of party", () => {
    const resolvable: string[] = [];

    for (const r of redlines) {
      const result = enforceOppositeParty({
        redlineParty: r.party,
        callerParty: "internal",
        isContractOwner: true,
        hasExternalUsers: true,
        action: "accept",
      });
      if (result.allowed) resolvable.push(r.id);
    }

    expect(resolvable).toEqual(["r1", "r2", "r3", "r4"]);
  });
});

// ── CreateCommentSchema: visibility field validation ─────────────────────────

describe("CreateCommentSchema visibility", () => {
  it("accepts 'internal' visibility", () => {
    const result = CreateCommentSchema.safeParse({
      anchorMarkId: "550e8400-e29b-41d4-a716-446655440000",
      visibility: "internal",
      body: "Internal note.",
    });
    expect(result.success).toBe(true);
  });

  it("accepts 'external' visibility", () => {
    const result = CreateCommentSchema.safeParse({
      anchorMarkId: "550e8400-e29b-41d4-a716-446655440000",
      visibility: "external",
      body: "Shared note.",
    });
    expect(result.success).toBe(true);
  });

  it("rejects unknown visibility value", () => {
    const result = CreateCommentSchema.safeParse({
      anchorMarkId: "550e8400-e29b-41d4-a716-446655440000",
      visibility: "private",
      body: "Hello",
    });
    expect(result.success).toBe(false);
  });
});
