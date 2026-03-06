/**
 * Unit tests for Phase 5 sharing logic.
 *
 * Tests pure functions only — no database, no HTTP.
 * For HTTP/DB integration tests, see tests/integration/sharing.test.ts.
 *
 * Functions under test:
 *   - enforceOppositeParty() from @/lib/enforce-opposite-party
 *     Created by the foundation agent as part of Phase 5, Step 4.
 *     Pure function; no DB calls, no side effects.
 *
 * Test coverage:
 *   1. Accept/reject: blocked when caller's party matches the redline's party
 *   2. Accept/reject: allowed when caller's party differs from the redline's party
 *   3. Withdraw: only allowed for the party that owns the redline
 *   4. Internal-only exception: no external users exist yet → internal can accept internal
 *   5. Owner override: contract owner bypasses opposite-party check
 *   6. Edge cases: exception does NOT fire when external users exist
 *
 * These 13 tests map 1-to-1 with TDD Section 12.1 (enforceOppositeParty cases).
 */

import { describe, it, expect } from "vitest";
import { enforceOppositeParty } from "@/lib/enforce-opposite-party";

describe("enforceOppositeParty", () => {
  // Base params reused across tests. hasExternalUsers: true represents the
  // normal negotiating phase where at least one counterparty has been invited.
  const baseParams = {
    isContractOwner: false,
    hasExternalUsers: true,
  };

  // ── Accept / Reject ──────────────────────────────────────────────────────

  it("blocks internal caller from accepting internal redline", () => {
    // An internal user proposed this change. Another internal user should NOT
    // be able to accept it — they are on the same party.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "internal",
      callerParty: "internal",
      action: "accept",
    });
    expect(result.allowed).toBe(false);
    // The reason message must convey that you cannot accept your own redline.
    expect("reason" in result && result.reason).toContain("own redline");
  });

  it("blocks counterparty caller from accepting counterparty redline", () => {
    // Mirror case: a counterparty user cannot accept their own counterparty redline.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "counterparty",
      callerParty: "counterparty",
      action: "accept",
    });
    expect(result.allowed).toBe(false);
  });

  it("blocks internal caller from rejecting internal redline", () => {
    // Reject has the same opposite-party constraint as accept.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "internal",
      callerParty: "internal",
      action: "reject",
    });
    expect(result.allowed).toBe(false);
  });

  it("allows counterparty caller to accept internal redline", () => {
    // The counterparty reviews an internal (our side's) proposed change and
    // accepts it. This is the normal cross-party negotiation flow.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "internal",
      callerParty: "counterparty",
      action: "accept",
    });
    expect(result.allowed).toBe(true);
  });

  it("allows internal caller to accept counterparty redline", () => {
    // Internal user accepts a change proposed by the counterparty.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "counterparty",
      callerParty: "internal",
      action: "accept",
    });
    expect(result.allowed).toBe(true);
  });

  it("allows internal caller to reject counterparty redline", () => {
    // Internal user rejects a counterparty's proposed change.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "counterparty",
      callerParty: "internal",
      action: "reject",
    });
    expect(result.allowed).toBe(true);
  });

  // ── Internal-only exception ──────────────────────────────────────────────

  it("allows internal caller to accept internal redline when no external users exist (drafting phase)", () => {
    // During the drafting phase, before any counterparty has been invited, the
    // opposite-party constraint would block all internal accept/reject actions
    // because both the redline and the caller are 'internal'. The exception lets
    // internal users freely review each other's tracked changes before sharing.
    const result = enforceOppositeParty({
      ...baseParams,
      hasExternalUsers: false, // no counterparty has been invited yet
      redlineParty: "internal",
      callerParty: "internal",
      action: "accept",
    });
    expect(result.allowed).toBe(true);
  });

  // ── Owner override ────────────────────────────────────────────────────────

  it("allows contract owner to accept their own internal redline (owner override)", () => {
    // The contract owner (isContractOwner: true) always has the authority to
    // accept or reject any redline, including their own party's. This prevents
    // the contract from getting stuck if the opposite party is unresponsive.
    const result = enforceOppositeParty({
      ...baseParams,
      isContractOwner: true,
      redlineParty: "internal",
      callerParty: "internal",
      action: "accept",
    });
    expect(result.allowed).toBe(true);
  });

  // ── Withdraw ──────────────────────────────────────────────────────────────

  it("allows internal caller to withdraw their own internal redline", () => {
    // Withdraw is a retraction of your own proposal. Internal user can withdraw
    // an internal (their own party's) redline at any time.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "internal",
      callerParty: "internal",
      action: "withdraw",
    });
    expect(result.allowed).toBe(true);
  });

  it("allows counterparty caller to withdraw their own counterparty redline", () => {
    // Same as above but for the counterparty party.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "counterparty",
      callerParty: "counterparty",
      action: "withdraw",
    });
    expect(result.allowed).toBe(true);
  });

  it("blocks internal caller from withdrawing a counterparty redline", () => {
    // You cannot withdraw someone else's redline — only the proposing party
    // has the right to retract it.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "counterparty",
      callerParty: "internal",
      action: "withdraw",
    });
    expect(result.allowed).toBe(false);
    expect("reason" in result && result.reason).toContain("own redlines");
  });

  it("blocks counterparty caller from withdrawing an internal redline", () => {
    // Mirror of the above: counterparty cannot retract the internal party's redline.
    const result = enforceOppositeParty({
      ...baseParams,
      redlineParty: "internal",
      callerParty: "counterparty",
      action: "withdraw",
    });
    expect(result.allowed).toBe(false);
  });

  // ── Edge cases ────────────────────────────────────────────────────────────

  it("internal-only exception does NOT apply when external users exist", () => {
    // The drafting-phase exception is only active when hasExternalUsers is false.
    // Once a counterparty has been invited, the full opposite-party rule applies.
    // This test verifies the exception is correctly scoped.
    const result = enforceOppositeParty({
      ...baseParams,
      hasExternalUsers: true, // a counterparty has been invited → full rule applies
      redlineParty: "internal",
      callerParty: "internal",
      action: "accept",
    });
    expect(result.allowed).toBe(false);
  });
});
