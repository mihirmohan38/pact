/**
 * Integration test: Comment visibility isolation.
 *
 * Verifies the core security invariant of the commenting system:
 *   "Internal comments must never leak to external users."
 *
 * Strategy:
 *   1. Seed a user, org, membership, and contract directly in the DB.
 *   2. Insert comments with different visibility scopes (internal, external).
 *   3. Query the comments table with the same filter the API uses.
 *   4. Assert that the external-scoped query returns zero internal comments
 *      and does not reveal internal comment IDs, counts, or metadata.
 *
 * This tests the data layer directly (not HTTP) because the API route
 * depends on Better-Auth session middleware which is hard to mock in
 * integration tests. The SQL filter tested here is the exact same filter
 * the API route will use in Phase 5.
 *
 * Requires: DATABASE_URL pointing to pact_test database.
 */

import { describe, test, expect, beforeEach } from "vitest";
import { randomUUID } from "node:crypto";
import {
  db,
  user,
  organization,
  member,
  contracts,
  comments,
  commentThreads,
  truncateTables,
} from "@pact/db";
import { eq, and } from "drizzle-orm";
import type { CommentVisibility } from "@pact/types";

// ── Test data factories ────────────────────────────────────────────────────

function createTestUser(overrides?: Partial<typeof user.$inferInsert>) {
  const id = randomUUID();
  return {
    id,
    name: `Test User ${id.slice(0, 6)}`,
    email: `${id.slice(0, 8)}@test.pact.dev`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function createTestOrg(overrides?: Partial<typeof organization.$inferInsert>) {
  const id = randomUUID();
  return {
    id,
    name: `Test Org ${id.slice(0, 6)}`,
    slug: `test-org-${id.slice(0, 8)}`,
    createdAt: new Date(),
    ...overrides,
  };
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** Insert a comment + initial thread entry, matching what the API POST does. */
async function insertComment(opts: {
  contractId: string;
  authorId: string;
  authorDisplayName: string;
  visibility: CommentVisibility;
  body: string;
}) {
  const anchorMarkId = randomUUID();

  const [comment] = await db
    .insert(comments)
    .values({
      contractId: opts.contractId,
      anchorMarkId,
      visibility: opts.visibility,
      authorId: opts.authorId,
      authorDisplayName: opts.authorDisplayName,
    })
    .returning();

  await db.insert(commentThreads).values({
    commentId: comment!.id,
    authorId: opts.authorId,
    authorDisplayName: opts.authorDisplayName,
    body: opts.body,
  });

  return comment!;
}

/**
 * Simulates the external-user query the API will use in Phase 5:
 * only return comments with visibility = 'external'.
 */
async function fetchCommentsAsExternalUser(contractId: string) {
  return db.query.comments.findMany({
    where: and(
      eq(comments.contractId, contractId),
      eq(comments.visibility, "external")
    ),
    with: {
      threads: true,
    },
  });
}

/**
 * Simulates the internal-user query (what the current API does):
 * return all comments for the contract.
 */
async function fetchCommentsAsInternalUser(contractId: string) {
  return db.query.comments.findMany({
    where: eq(comments.contractId, contractId),
    with: {
      threads: true,
    },
  });
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("Comment visibility isolation", () => {
  let orgId: string;
  let internalUserId: string;
  let contractId: string;

  beforeEach(async () => {
    await truncateTables([
      "comment_threads",
      "comments",
      "contracts",
      "member",
      "organization",
      "user",
    ]);

    // Seed: user → org → membership → contract
    const testUser = createTestUser();
    internalUserId = testUser.id;
    await db.insert(user).values(testUser);

    const testOrg = createTestOrg();
    orgId = testOrg.id;
    await db.insert(organization).values(testOrg);

    await db.insert(member).values({
      id: randomUUID(),
      organizationId: orgId,
      userId: internalUserId,
      role: "owner",
      createdAt: new Date(),
    });

    const [contract] = await db
      .insert(contracts)
      .values({
        orgId,
        title: "Test Contract",
        createdBy: internalUserId,
      })
      .returning();
    contractId = contract!.id;
  });

  test("external query returns zero internal comments", async () => {
    // Insert 3 internal comments
    await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "This is a confidential internal note.",
    });
    await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "Do NOT accept this clause.",
    });
    await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "Legal flagged this.",
    });

    const externalResult = await fetchCommentsAsExternalUser(contractId);

    // Zero internal comments should be visible
    expect(externalResult).toHaveLength(0);
  });

  test("external query returns only external comments", async () => {
    // Insert 2 internal + 1 external
    const internalComment = await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "Secret internal discussion.",
    });
    await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "Another secret note.",
    });
    const externalComment = await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "external",
      body: "This comment is visible to counterparties.",
    });

    const externalResult = await fetchCommentsAsExternalUser(contractId);

    // Only the external comment should appear
    expect(externalResult).toHaveLength(1);
    expect(externalResult[0]!.id).toBe(externalComment.id);
    expect(externalResult[0]!.visibility).toBe("external");

    // Verify no internal comment IDs leak in the result
    const returnedIds = externalResult.map((c) => c.id);
    expect(returnedIds).not.toContain(internalComment.id);
  });

  test("internal query returns all comments regardless of visibility", async () => {
    await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "Internal note.",
    });
    await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "external",
      body: "External note.",
    });

    const internalResult = await fetchCommentsAsInternalUser(contractId);

    // Internal users see everything
    expect(internalResult).toHaveLength(2);
    const visibilities = internalResult.map((c) => c.visibility);
    expect(visibilities).toContain("internal");
    expect(visibilities).toContain("external");
  });

  test("external query does not reveal internal comment count or metadata", async () => {
    // Insert 5 internal comments
    for (let i = 0; i < 5; i++) {
      await insertComment({
        contractId,
        authorId: internalUserId,
        authorDisplayName: "Internal User",
        visibility: "internal",
        body: `Secret note ${i + 1}`,
      });
    }

    const externalResult = await fetchCommentsAsExternalUser(contractId);

    // The result should be empty — no count, no IDs, no metadata
    expect(externalResult).toHaveLength(0);
    expect(externalResult).toEqual([]);
  });

  test("threads on internal comments are not returned to external query", async () => {
    // Insert an internal comment with a reply thread
    const internalComment = await insertComment({
      contractId,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      visibility: "internal",
      body: "Main internal comment.",
    });

    // Add a reply
    await db.insert(commentThreads).values({
      commentId: internalComment.id,
      authorId: internalUserId,
      authorDisplayName: "Internal User",
      body: "Reply with sensitive info.",
    });

    const externalResult = await fetchCommentsAsExternalUser(contractId);

    // Zero comments means zero threads
    expect(externalResult).toHaveLength(0);

    // Double-check: no thread data from any returned comment
    for (const comment of externalResult) {
      expect(comment.threads).toHaveLength(0);
    }
  });
});
