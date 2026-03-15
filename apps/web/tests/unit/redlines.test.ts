/**
 * Unit tests for redline extensions and annotation card types.
 *
 * Tests the InsertionMark and DeletionMark Tiptap extensions, the
 * annotation type converters, and the Zod validation schemas.
 */

import { describe, it, expect } from "vitest";
import { CreateRedlineSchema, ResolveRedlineSchema } from "@pact/types";

// ─── Zod schema validation tests ──────────────────────────────────────────────

describe("CreateRedlineSchema", () => {
  it("accepts a valid insert redline", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "insert",
      party: "internal",
      proposedText: "new clause text",
    });
    expect(result.success).toBe(true);
  });

  it("accepts a valid delete redline with originalText", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "delete",
      party: "counterparty",
      proposedText: "deleted text",
      originalText: "original clause",
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing markId", () => {
    const result = CreateRedlineSchema.safeParse({
      changeType: "insert",
      party: "internal",
      proposedText: "text",
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid changeType", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "replace",
      party: "internal",
      proposedText: "text",
    });
    expect(result.success).toBe(false);
  });

  it("ignores party field (server-derived in Phase 5)", () => {
    // party was removed from CreateRedlineSchema — it is now derived
    // server-side from ContractAccessContext.party. Any party value sent
    // by the client is silently stripped by Zod (no .strict()).
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "insert",
      party: "external", // unknown field — stripped, not rejected
      proposedText: "text",
    });
    expect(result.success).toBe(true);
    // Confirm party was stripped from parsed output
    expect("party" in (result.data ?? {})).toBe(false);
  });

  it("rejects empty proposedText", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "insert",
      proposedText: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-UUID markId", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "not-a-uuid",
      changeType: "insert",
      party: "internal",
      proposedText: "text",
    });
    expect(result.success).toBe(false);
  });

  it("defaults source to 'manual' when omitted", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "insert",
      proposedText: "text",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.source).toBe("manual");
    }
  });

  it("accepts source 'ai' for AI-suggested redlines", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "insert",
      proposedText: "text",
      source: "ai",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.source).toBe("ai");
    }
  });

  it("rejects invalid source value", () => {
    const result = CreateRedlineSchema.safeParse({
      markId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      changeType: "insert",
      proposedText: "text",
      source: "import",
    });
    expect(result.success).toBe(false);
  });
});

describe("ResolveRedlineSchema", () => {
  it("accepts 'accepted' status", () => {
    const result = ResolveRedlineSchema.safeParse({ status: "accepted" });
    expect(result.success).toBe(true);
  });

  it("accepts 'rejected' status", () => {
    const result = ResolveRedlineSchema.safeParse({ status: "rejected" });
    expect(result.success).toBe(true);
  });

  it("rejects 'pending' status", () => {
    const result = ResolveRedlineSchema.safeParse({ status: "pending" });
    expect(result.success).toBe(false);
  });

  it("rejects empty object", () => {
    const result = ResolveRedlineSchema.safeParse({});
    expect(result.success).toBe(false);
  });
});

// ─── Annotation type converter tests ──────────────────────────────────────────

describe("Annotation converters", () => {
  // We test the converter functions by importing them dynamically
  // (they're client-side modules, but the pure functions work in Node).

  it("commentToAnnotation maps fields correctly", async () => {
    const { commentToAnnotation } = await import(
      "../../components/editor/AnnotationCard"
    );

    const comment = {
      id: "c1",
      contractId: "contract-1",
      anchorMarkId: "mark-1",
      visibility: "internal" as const,
      party: "internal" as const,
      authorId: "user-1",
      authorDisplayName: "Alice",
      isImported: false,
      resolvedAt: null,
      resolvedBy: null,
      createdAt: "2026-01-01T00:00:00Z",
      threads: [
        {
          id: "t1",
          commentId: "c1",
          authorId: "user-1",
          authorDisplayName: "Alice",
          body: "This needs review",
          visibility: "internal" as const,
          party: "internal" as const,
          createdAt: "2026-01-01T00:00:00Z",
          editedAt: null,
        },
      ],
    };

    const annotation = commentToAnnotation(comment);
    expect(annotation.type).toBe("comment");
    expect(annotation.id).toBe("c1");
    expect(annotation.markId).toBe("mark-1");
    expect(annotation.body).toBe("This needs review");
    expect(annotation.isResolved).toBe(false);
    expect(annotation.comment).toBe(comment);
    expect(annotation.redline).toBeUndefined();
  });

  it("redlineToAnnotation maps insert correctly", async () => {
    const { redlineToAnnotation } = await import(
      "../../components/editor/AnnotationCard"
    );

    const redline = {
      id: "r1",
      contractId: "contract-1",
      markId: "mark-2",
      groupId: null,
      changeType: "insert" as const,
      authorId: "user-1",
      authorDisplayName: "Bob",
      party: "internal" as const,
      status: "pending" as const,
      source: "manual" as const,
      originalText: null,
      proposedText: "new indemnity clause",
      resolvedBy: null,
      resolvedAt: null,
      createdAt: "2026-01-02T00:00:00Z",
      statusLabel: "Pending their review",
      availableActions: [] as ("accept" | "reject" | "withdraw")[],
      threads: [],
    };

    const annotation = redlineToAnnotation(redline);
    expect(annotation.type).toBe("redline");
    expect(annotation.id).toBe("r1");
    expect(annotation.body).toContain("Insert");
    expect(annotation.body).toContain("new indemnity clause");
    expect(annotation.isResolved).toBe(false);
    expect(annotation.redline).toBe(redline);
  });

  it("redlineToAnnotation marks accepted redline as resolved", async () => {
    const { redlineToAnnotation } = await import(
      "../../components/editor/AnnotationCard"
    );

    const redline = {
      id: "r2",
      contractId: "contract-1",
      markId: "mark-3",
      groupId: null,
      changeType: "delete" as const,
      authorId: "user-1",
      authorDisplayName: "Charlie",
      party: "counterparty" as const,
      status: "accepted" as const,
      source: "manual" as const,
      originalText: "old clause",
      proposedText: "old clause",
      resolvedBy: "user-2",
      resolvedAt: "2026-01-03T00:00:00Z",
      createdAt: "2026-01-02T00:00:00Z",
      statusLabel: "Accepted",
      availableActions: [] as ("accept" | "reject" | "withdraw")[],
      threads: [],
    };

    const annotation = redlineToAnnotation(redline);
    expect(annotation.isResolved).toBe(true);
    expect(annotation.body).toContain("Delete");
    expect(annotation.body).toContain("old clause");
  });
});
