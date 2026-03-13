// apps/web/tests/unit/ai/party-confirmation.test.ts
//
// Unit tests for party confirmation helpers.
// Tests the pure functions that power the editor-side party confirmation dialog.

import { describe, it, expect } from "vitest";
import {
  resolvePartyNames,
  swapParties,
  buildConfirmPayload,
} from "../../../lib/ai/party-confirmation";
import type { QuickScanResult } from "../../../lib/ai/schemas";

// ─── Helpers ────────────────────────────────────────────────────────────────────

function makeQuickScan(
  overrides: Partial<QuickScanResult> = {}
): QuickScanResult {
  return {
    userPartyName: "",
    counterpartyName: "",
    userDefinedTerm: "",
    counterpartyDefinedTerm: "",
    contractType: "MSA",
    overallRisk: "medium",
    executiveSummary: ["Summary"],
    topRedFlags: [],
    ...overrides,
  };
}

// ─── resolvePartyNames ───────────────────────────────────────────────────────

describe("resolvePartyNames", () => {
  it("returns party names when both are present", () => {
    const qs = makeQuickScan({
      userPartyName: "Acme Corp",
      counterpartyName: "Beta LLC",
    });
    expect(resolvePartyNames(qs)).toEqual({
      user: "Acme Corp",
      counterparty: "Beta LLC",
    });
  });

  it("returns null when userPartyName is empty", () => {
    const qs = makeQuickScan({
      userPartyName: "",
      counterpartyName: "Beta LLC",
    });
    expect(resolvePartyNames(qs)).toBeNull();
  });

  it("returns null when counterpartyName is empty", () => {
    const qs = makeQuickScan({
      userPartyName: "Acme Corp",
      counterpartyName: "",
    });
    expect(resolvePartyNames(qs)).toBeNull();
  });

  it("returns null when both names are empty", () => {
    const qs = makeQuickScan();
    expect(resolvePartyNames(qs)).toBeNull();
  });
});

// ─── swapParties ─────────────────────────────────────────────────────────────

describe("swapParties", () => {
  it("swaps user and counterparty", () => {
    const result = swapParties({ user: "Acme", counterparty: "Beta" });
    expect(result).toEqual({ user: "Beta", counterparty: "Acme" });
  });

  it("is its own inverse", () => {
    const original = { user: "A", counterparty: "B" };
    const swapped = swapParties(original);
    const restored = swapParties(swapped);
    expect(restored).toEqual(original);
  });
});

// ─── buildConfirmPayload ─────────────────────────────────────────────────────

describe("buildConfirmPayload", () => {
  it("includes party names when provided", () => {
    const payload = buildConfirmPayload(
      { user: "Acme", counterparty: "Beta" },
      null,
      null
    );
    expect(payload.userPartyName).toBe("Acme");
    expect(payload.counterpartyName).toBe("Beta");
  });

  it("includes contract type from quick scan when contract has none", () => {
    const qs = makeQuickScan({ contractType: "NDA" });
    const payload = buildConfirmPayload(null, qs, null);
    expect(payload.contractType).toBe("NDA");
  });

  it("does NOT override existing contract type with quick scan", () => {
    const qs = makeQuickScan({ contractType: "NDA" });
    const payload = buildConfirmPayload(null, qs, "MSA");
    expect(payload.contractType).toBeUndefined();
  });

  it("omits party names when null", () => {
    const payload = buildConfirmPayload(null, null, null);
    expect(payload.userPartyName).toBeUndefined();
    expect(payload.counterpartyName).toBeUndefined();
  });

  it("includes both parties and contract type together", () => {
    const qs = makeQuickScan({ contractType: "SOW" });
    const payload = buildConfirmPayload(
      { user: "Acme", counterparty: "Beta" },
      qs,
      null
    );
    expect(payload).toEqual({
      userPartyName: "Acme",
      counterpartyName: "Beta",
      contractType: "SOW",
      partiesConfirmed: true,
    });
  });

  it("always sets partiesConfirmed to true", () => {
    const payload = buildConfirmPayload(null, null, null);
    expect(payload.partiesConfirmed).toBe(true);
  });
});
