// party-confirmation.ts
//
// Pure helpers for the party confirmation dialog in the editor.
// Extracted for testability — no React imports.

import type { QuickScanResult } from "./schemas";

// ─── Helpers ────────────────────────────────────────────────────────────────────

/**
 * Resolves party names from the quick scan result.
 * Returns null if both names are empty (Haiku couldn't identify parties).
 */
export function resolvePartyNames(
  quickScan: QuickScanResult
): { user: string; counterparty: string } | null {
  if (quickScan.userPartyName && quickScan.counterpartyName) {
    return {
      user: quickScan.userPartyName,
      counterparty: quickScan.counterpartyName,
    };
  }
  return null;
}

/**
 * Swaps user and counterparty names.
 */
export function swapParties(parties: { user: string; counterparty: string }): {
  user: string;
  counterparty: string;
} {
  return { user: parties.counterparty, counterparty: parties.user };
}

/**
 * Builds the PATCH payload for confirming parties on the contract.
 * Only includes fields that need updating.
 */
export function buildConfirmPayload(
  parties: { user: string; counterparty: string } | null,
  quickScan: QuickScanResult | null,
  existingContractType: string | null
): Record<string, string | boolean | undefined> {
  const payload: Record<string, string | boolean | undefined> = {};

  if (parties) {
    payload.userPartyName = parties.user;
    payload.counterpartyName = parties.counterparty;
  }

  if (!existingContractType && quickScan?.contractType) {
    payload.contractType = quickScan.contractType;
  }

  // Mark parties as user-confirmed so the dialog doesn't re-appear
  payload.partiesConfirmed = true;

  return payload;
}
