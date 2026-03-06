/**
 * enforceOppositeParty — pure function for opposite-party accept/reject enforcement.
 *
 * The core rule: a redline can only be accepted or rejected by the party that
 * did NOT propose it. This eliminates self-dealing and enforces genuine negotiation.
 *
 * This is a pure function — no DB calls, no side effects. All inputs are passed
 * in explicitly so every case is trivially unit-testable.
 *
 * Cases for accept/reject:
 *   1. Owner override: contract owner can always accept/reject (admin escape hatch).
 *   2. Internal-only exception: if no external users have ever been added to this
 *      contract, any internal user can accept/reject internal redlines. This covers
 *      the drafting phase before a counterparty is involved.
 *   3. Same-party block: internal caller + internal redline → blocked.
 *   4. Same-party block: counterparty caller + counterparty redline → blocked.
 *   5. Cross-party allow: internal caller + counterparty redline → allowed.
 *   6. Cross-party allow: counterparty caller + internal redline → allowed.
 *
 * Cases for withdraw:
 *   1. Internal caller + internal redline → allowed (withdraw your own).
 *   2. Counterparty caller + counterparty redline → allowed (withdraw your own).
 *   3. Any other combination → blocked.
 */
import type { RedlineParty } from "@pact/types";

export type EnforceResult =
  | { allowed: true }
  | { allowed: false; reason: string };

export function enforceOppositeParty(params: {
  redlineParty: RedlineParty;
  callerParty: "internal" | "counterparty";
  isContractOwner: boolean;
  hasExternalUsers: boolean;
  action: "accept" | "reject" | "withdraw";
}): EnforceResult {
  const { redlineParty, callerParty, isContractOwner, hasExternalUsers, action } =
    params;

  if (action === "withdraw") {
    // Withdraw: caller can only withdraw their own party's redlines.
    if (callerParty === "internal" && redlineParty === "internal") {
      return { allowed: true };
    }
    if (callerParty === "counterparty" && redlineParty === "counterparty") {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "Can only withdraw your own redlines",
    };
  }

  // Accept / reject:

  // Rule 1: contract owner override — always allowed.
  if (isContractOwner) {
    return { allowed: true };
  }

  // Rule 2: internal-only exception — no counterparty has been added yet.
  // During drafting, internal users can accept/reject each other's redlines.
  if (!hasExternalUsers && callerParty === "internal") {
    return { allowed: true };
  }

  // Rule 3-6: opposite-party enforcement.
  if (callerParty === "internal" && redlineParty === "internal") {
    return {
      allowed: false,
      reason: "Cannot accept or reject your own redline",
    };
  }
  if (callerParty === "counterparty" && redlineParty === "counterparty") {
    return {
      allowed: false,
      reason: "Cannot accept or reject your own redline",
    };
  }

  // Cross-party: allowed.
  return { allowed: true };
}
