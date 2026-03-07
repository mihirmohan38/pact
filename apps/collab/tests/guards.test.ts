/**
 * Unit tests for apps/collab/src/guards.ts — write guard
 *
 * Tests that role-based write permissions are enforced correctly:
 *   1. Org member (role=null) → allowed
 *   2. Editor role → allowed
 *   3. Reviewer role → allowed
 *   4. Viewer role → rejected
 *   5. Commenter role → rejected (both internal and external)
 */

import { describe, it, expect } from "vitest";
import { checkWritePermission, type WriteGuardContext } from "../src/guards";

// ─── Helper ──────────────────────────────────────────────────────────────────

function makeCtx(overrides: Partial<WriteGuardContext> = {}): WriteGuardContext {
  return {
    userId: "user_1",
    contractId: "contract_1",
    isExternal: false,
    party: "internal",
    role: null,
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("write-guard: checkWritePermission", () => {
  // ── Allowed cases ──

  it("allows org members (role=null)", () => {
    const result = checkWritePermission(makeCtx({ role: null }));
    expect(result.allowed).toBe(true);
    expect(result.reason).toBeUndefined();
  });

  it("allows editor role", () => {
    const result = checkWritePermission(
      makeCtx({ role: "editor", isExternal: true, party: "counterparty" }),
    );
    expect(result.allowed).toBe(true);
  });

  it("allows reviewer role", () => {
    const result = checkWritePermission(
      makeCtx({ role: "reviewer", isExternal: true, party: "counterparty" }),
    );
    expect(result.allowed).toBe(true);
  });

  // ── Rejected cases ──

  it("rejects viewer role (external)", () => {
    const result = checkWritePermission(
      makeCtx({ role: "viewer", isExternal: true, party: "counterparty" }),
    );
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("viewer_role_cannot_write");
  });

  it("rejects viewer role (internal team member with viewer access)", () => {
    const result = checkWritePermission(
      makeCtx({ role: "viewer", isExternal: false, party: "internal" }),
    );
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("viewer_role_cannot_write");
  });

  it("rejects commenter role (external)", () => {
    const result = checkWritePermission(
      makeCtx({ role: "commenter", isExternal: true, party: "counterparty" }),
    );
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("commenter_role_cannot_edit_document");
  });

  it("rejects commenter role (internal team member)", () => {
    const result = checkWritePermission(
      makeCtx({ role: "commenter", isExternal: false, party: "internal" }),
    );
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("commenter_role_cannot_edit_document");
  });
});
