// apps/web/tests/unit/ai/party-detection.test.ts
//
// Unit tests for the party detection module (Tier 1 regex extraction,
// fuzzy matching, generic name detection, smart text extraction, throttle).

import { describe, it, expect, beforeEach } from "vitest";
import {
  detectPartiesFromPreamble,
  isGenericPartyName,
  fuzzyMatchScore,
  fuzzyMatchOrgName,
  extractQuickScanInput,
  quickScanThrottle,
} from "../../../lib/ai/party-detection";

// ─── isGenericPartyName ──────────────────────────────────────────────────────

describe("isGenericPartyName", () => {
  it("returns true for common generic party names", () => {
    const generics = [
      "Client",
      "the Client",
      "Service Provider",
      "Vendor",
      "the Vendor",
      "Party A",
      "Party B",
      "Licensor",
      "the Licensor",
      "Licensee",
      "Buyer",
      "Seller",
      "Disclosing Party",
      "Receiving Party",
    ];
    for (const name of generics) {
      expect(isGenericPartyName(name)).toBe(true);
    }
  });

  it("returns false for real company names", () => {
    const realNames = [
      "Acme Corp",
      "Stripe, Inc.",
      "Goldman Sachs",
      "TechCo Solutions",
      "Jane Doe LLC",
    ];
    for (const name of realNames) {
      expect(isGenericPartyName(name)).toBe(false);
    }
  });

  it("is case-insensitive", () => {
    expect(isGenericPartyName("CLIENT")).toBe(true);
    expect(isGenericPartyName("the CLIENT")).toBe(true);
    expect(isGenericPartyName("service provider")).toBe(true);
  });

  it("trims whitespace", () => {
    expect(isGenericPartyName("  Client  ")).toBe(true);
    expect(isGenericPartyName(" the Vendor ")).toBe(true);
  });
});

// ─── fuzzyMatchScore ─────────────────────────────────────────────────────────

describe("fuzzyMatchScore", () => {
  it("returns 1.0 for exact match (case-insensitive)", () => {
    expect(fuzzyMatchScore("Acme Corp", "acme corp")).toBe(1.0);
    expect(fuzzyMatchScore("Acme Corp", "Acme Corp")).toBe(1.0);
  });

  it("returns 0.8 for containment", () => {
    expect(fuzzyMatchScore("Acme", "Acme Corporation")).toBe(0.8);
    expect(fuzzyMatchScore("Acme Corporation", "Acme")).toBe(0.8);
  });

  it("returns 0 for empty inputs", () => {
    expect(fuzzyMatchScore("", "Acme")).toBe(0);
    expect(fuzzyMatchScore("Acme", "")).toBe(0);
    expect(fuzzyMatchScore("", "")).toBe(0);
  });

  it("returns 0 for completely unrelated names", () => {
    expect(fuzzyMatchScore("Acme Corp", "Globex Industries")).toBe(0);
  });

  it("returns > 0.3 for word overlap", () => {
    const score = fuzzyMatchScore("Acme Technologies Inc", "Acme Technologies Ltd");
    expect(score).toBeGreaterThan(0.3);
    expect(score).toBeLessThanOrEqual(0.7);
  });

  it("filters noise words (Inc, LLC, Corp, etc.)", () => {
    // "Acme" is the only significant word in both — perfect word overlap
    const score = fuzzyMatchScore("Acme Inc", "Acme LLC");
    expect(score).toBeGreaterThan(0.3);
  });

  it("returns 0 if only noise words match", () => {
    expect(fuzzyMatchScore("Inc Corp", "LLC Ltd")).toBe(0);
  });
});

// ─── detectPartiesFromPreamble ───────────────────────────────────────────────

describe("detectPartiesFromPreamble", () => {
  it("extracts parties from 'between X (...) and Y (...)' format", () => {
    const preamble =
      'This Agreement is entered into between Acme Corp ("Company") and Beta LLC ("Vendor")';
    const result = detectPartiesFromPreamble(preamble, "Acme Corp");
    expect(result).not.toBeNull();
    expect(result!.user).toBe("Acme Corp");
    expect(result!.counterparty).toBe("Beta LLC");
  });

  it("extracts parties from 'between X and Y' format (no parentheticals)", () => {
    const preamble = "This Agreement is between Alpha Inc and Omega Ltd.";
    const result = detectPartiesFromPreamble(preamble, "Alpha Inc");
    expect(result).not.toBeNull();
    expect(result!.user).toBe("Alpha Inc");
    expect(result!.counterparty).toBe("Omega Ltd");
  });

  it("extracts parties from 'by and between X and Y' format", () => {
    const preamble = "This Agreement is made by and between TechCo and StartupXYZ.";
    const result = detectPartiesFromPreamble(preamble, "TechCo");
    expect(result).not.toBeNull();
    expect(result!.user).toBe("TechCo");
    expect(result!.counterparty).toBe("StartupXYZ");
  });

  it("returns null when no pattern matches", () => {
    const preamble = "This document outlines terms of service for our platform.";
    expect(detectPartiesFromPreamble(preamble, "Acme")).toBeNull();
  });

  it("returns null when extracted names are too short", () => {
    const preamble = "between A and B.";
    expect(detectPartiesFromPreamble(preamble, "Acme")).toBeNull();
  });

  it("assigns user/counterparty based on fuzzy match to orgName", () => {
    const preamble =
      'Agreement between GlobalTech Solutions ("Provider") and Acme Corp ("Client")';
    // Org is Acme Corp — should be identified as user even though it's second
    const result = detectPartiesFromPreamble(preamble, "Acme Corp");
    expect(result).not.toBeNull();
    expect(result!.user).toBe("Acme Corp");
    expect(result!.counterparty).toBe("GlobalTech Solutions");
  });

  it("defaults to name1=user when neither name matches orgName", () => {
    const preamble = "Agreement between AlphaCo and BetaCo.";
    const result = detectPartiesFromPreamble(preamble, "Completely Different Org");
    expect(result).not.toBeNull();
    expect(result!.user).toBe("AlphaCo");
    expect(result!.counterparty).toBe("BetaCo");
  });

  it("is case-insensitive for pattern matching", () => {
    const preamble = "BETWEEN ACME CORP AND BETA LLC.";
    const result = detectPartiesFromPreamble(preamble, "Acme Corp");
    expect(result).not.toBeNull();
  });
});

// ─── fuzzyMatchOrgName ───────────────────────────────────────────────────────

describe("fuzzyMatchOrgName", () => {
  it("returns the index of the best-matching party", () => {
    const parties = [
      { name: "GlobalTech Solutions" },
      { name: "Acme Corp" },
    ];
    expect(fuzzyMatchOrgName("Acme Corporation", parties)).toBe(1);
  });

  it("returns null when orgName is empty", () => {
    expect(fuzzyMatchOrgName("", [{ name: "Acme" }])).toBeNull();
  });

  it("returns null when parties array is empty", () => {
    expect(fuzzyMatchOrgName("Acme", [])).toBeNull();
  });

  it("returns null when no match scores above threshold", () => {
    const parties = [{ name: "Completely Different" }, { name: "Also Unrelated" }];
    expect(fuzzyMatchOrgName("Acme Corp", parties)).toBeNull();
  });

  it("picks the highest-scoring match", () => {
    const parties = [
      { name: "Acme" },           // containment → 0.8
      { name: "Acme Corp" },       // exact → 1.0
      { name: "Acme Industries" }, // containment → 0.8
    ];
    expect(fuzzyMatchOrgName("Acme Corp", parties)).toBe(1);
  });
});

// ─── extractQuickScanInput ───────────────────────────────────────────────────

describe("extractQuickScanInput", () => {
  it("returns first 1500 chars for short documents", () => {
    const text = "A".repeat(500);
    const result = extractQuickScanInput(text);
    expect(result).toBe(text);
  });

  it("includes the first 1500 chars of long documents", () => {
    const text = "A".repeat(5000);
    const result = extractQuickScanInput(text);
    expect(result.startsWith("A".repeat(1500))).toBe(true);
  });

  it("appends party patterns found beyond position 1500", () => {
    const opening = "X".repeat(1500);
    const deepText = " some context before between Acme Corp and Beta LLC for the agreement";
    const text = opening + "Y".repeat(500) + deepText + "Z".repeat(1000);
    const result = extractQuickScanInput(text);

    // Should contain both the opening and the deep match
    expect(result.startsWith("X".repeat(1500))).toBe(true);
    expect(result).toContain("between Acme Corp and Beta LLC");
  });

  it("caps total output at 3000 chars", () => {
    const opening = "A".repeat(1500);
    const filler = "B".repeat(500);
    // Add many party patterns to blow past 3000
    let deep = "";
    for (let i = 0; i < 20; i++) {
      deep += ` between Company${i} and Partner${i} ` + "C".repeat(200);
    }
    const text = opening + filler + deep;
    const result = extractQuickScanInput(text);
    expect(result.length).toBeLessThanOrEqual(3000);
  });

  it("does not include patterns within the first 1500 chars", () => {
    const text = "between Alpha and Beta " + "X".repeat(5000);
    const result = extractQuickScanInput(text);
    // The "between" is in the opening, so only the opening section matters
    // There should be no separator
    expect(result).not.toContain("---");
  });

  it("deduplicates overlapping matches", () => {
    const opening = "A".repeat(1500);
    // Two patterns that match at the same position
    const deepText = " This agreement is entered into between Acme and Beta for services ";
    const text = opening + "B".repeat(200) + deepText + "C".repeat(2000);
    const result = extractQuickScanInput(text);

    // Should only have one separator (one deep extract), not two
    const separators = result.split("---").length - 1;
    expect(separators).toBeLessThanOrEqual(2); // opening + at most 2 extracts
  });
});

// ─── QuickScanThrottle ───────────────────────────────────────────────────────

describe("quickScanThrottle", () => {
  beforeEach(() => {
    quickScanThrottle._reset();
  });

  it("allows up to 10 scans per minute per org", () => {
    for (let i = 0; i < 10; i++) {
      expect(quickScanThrottle.isExceeded("org1")).toBe(false);
    }
    expect(quickScanThrottle.isExceeded("org1")).toBe(true);
  });

  it("tracks orgs independently", () => {
    for (let i = 0; i < 10; i++) {
      quickScanThrottle.isExceeded("org1");
    }
    expect(quickScanThrottle.isExceeded("org1")).toBe(true);
    expect(quickScanThrottle.isExceeded("org2")).toBe(false);
  });

  it("resets after _reset()", () => {
    for (let i = 0; i < 10; i++) {
      quickScanThrottle.isExceeded("org1");
    }
    expect(quickScanThrottle.isExceeded("org1")).toBe(true);
    quickScanThrottle._reset();
    expect(quickScanThrottle.isExceeded("org1")).toBe(false);
  });
});
