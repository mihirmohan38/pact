// party-detection.ts
//
// Two-tier party detection for contract documents:
//   Tier 1: Regex extraction from contract preamble (~0ms, synchronous)
//   Tier 2: Haiku quick scan fallback (~3-5s, async — handled separately)
//
// Also provides smart text extraction for the quick scan input and
// in-memory rate limiting for the fire-and-forget quick scan during import.

// ─── Types ──────────────────────────────────────────────────────────────────────

export interface DetectedParties {
  /** The party name identified as the user's organization */
  user: string;
  /** The other contracting party */
  counterparty: string;
}

// ─── Regex Party Detection (Tier 1) ─────────────────────────────────────────────

/**
 * Common preamble patterns in contracts. Ordered by frequency.
 * Each pattern captures two party names.
 */
const PREAMBLE_PATTERNS = [
  // "between X (...) and Y (...)"
  /between\s+(.+?)\s*\(.*?\)\s*and\s+(.+?)\s*\(/i,
  // "between X and Y" (no parentheticals)
  /between\s+(.+?)\s+and\s+(.+?)(?:\s*[.,;(]|$)/i,
  // "by and between X and Y"
  /by\s+and\s+between\s+(.+?)\s+and\s+(.+?)(?:\s*[.,;(]|$)/i,
];

/**
 * Names that appear in contracts as placeholders or defined terms rather
 * than actual company names. If regex extracts one of these, we should
 * fall through to the Haiku quick scan for real names.
 */
const GENERIC_PARTY_NAMES = new Set([
  "client",
  "the client",
  "customer",
  "the customer",
  "service provider",
  "the service provider",
  "provider",
  "the provider",
  "company",
  "the company",
  "vendor",
  "the vendor",
  "contractor",
  "the contractor",
  "consultant",
  "the consultant",
  "party a",
  "party b",
  "first party",
  "second party",
  "licensor",
  "the licensor",
  "licensee",
  "the licensee",
  "buyer",
  "the buyer",
  "seller",
  "the seller",
  "recipient",
  "the recipient",
  "disclosing party",
  "the disclosing party",
  "receiving party",
  "the receiving party",
]);

/**
 * Returns true if the name is a generic defined term (e.g. "Client",
 * "Service Provider") rather than an actual company name.
 */
export function isGenericPartyName(name: string): boolean {
  return GENERIC_PARTY_NAMES.has(name.trim().toLowerCase());
}

/**
 * Attempts to extract the two main contracting parties from the first ~1000
 * characters of a contract using regex. Returns null if no pattern matches
 * or if the extracted names are too short to be real.
 *
 * This is Tier 1 of party detection — instant, synchronous, zero API cost.
 * If it fails or returns generic names, the caller should fall back to
 * the Haiku quick scan (Tier 2).
 */
export function detectPartiesFromPreamble(
  preambleText: string,
  orgName: string
): DetectedParties | null {
  for (const pattern of PREAMBLE_PATTERNS) {
    const match = pattern.exec(preambleText);
    if (!match || !match[1] || !match[2]) continue;

    const name1 = match[1].trim();
    const name2 = match[2].trim();

    // Skip implausibly short names (likely partial matches)
    if (name1.length < 2 || name2.length < 2) continue;

    // Skip names containing bracket placeholders like [CLIENT NAME], [COMPANY], etc.
    if (/\[.*?\]/.test(name1) || /\[.*?\]/.test(name2)) continue;

    // Determine which party is the user's org via fuzzy match
    const score1 = fuzzyMatchScore(orgName, name1);
    const score2 = fuzzyMatchScore(orgName, name2);

    if (score1 > score2 && score1 > 0) {
      return { user: name1, counterparty: name2 };
    } else if (score2 > score1 && score2 > 0) {
      return { user: name2, counterparty: name1 };
    }

    // Neither name matches the org — still return them (user will confirm
    // in the party confirmation dialog), with name1 as a default guess
    return { user: name1, counterparty: name2 };
  }

  return null;
}

// ─── Fuzzy Matching ─────────────────────────────────────────────────────────────

/**
 * Computes a fuzzy match score between an org name and a candidate party name.
 * Returns 0 (no match) to 1 (exact match). Used to determine which extracted
 * party corresponds to the user's organization.
 *
 * Match strategies (highest-scoring first):
 * 1. Exact match (case-insensitive) → 1.0
 * 2. One contains the other → 0.8
 * 3. Significant word overlap → 0.3–0.7 based on overlap ratio
 */
export function fuzzyMatchScore(orgName: string, candidate: string): number {
  if (!orgName || !candidate) return 0;

  const orgLower = orgName.toLowerCase().trim();
  const candLower = candidate.toLowerCase().trim();

  // Exact match
  if (orgLower === candLower) return 1.0;

  // Containment (either direction)
  if (orgLower.includes(candLower) || candLower.includes(orgLower)) return 0.8;

  // Word overlap
  const orgWords = significantWords(orgLower);
  const candWords = significantWords(candLower);

  if (orgWords.length === 0 || candWords.length === 0) return 0;

  const intersection = orgWords.filter((w) => candWords.includes(w));
  if (intersection.length === 0) return 0;

  // Overlap ratio: proportion of the shorter word list that matches
  const minLen = Math.min(orgWords.length, candWords.length);
  return 0.3 + (0.4 * intersection.length) / minLen;
}

/** Words that don't help distinguish company names */
const NOISE_WORDS = new Set([
  "the",
  "of",
  "and",
  "inc",
  "llc",
  "ltd",
  "limited",
  "corp",
  "corporation",
  "co",
  "company",
  "group",
  "holdings",
  "plc",
  "sa",
  "gmbh",
  "ag",
  "pty",
  "pvt",
]);

/** Extract meaningful words from a name, excluding legal suffixes and noise */
function significantWords(name: string): string[] {
  return name
    .replace(/[.,()]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !NOISE_WORDS.has(w));
}

/**
 * Finds the best-matching party index in a list of party objects.
 * Used to verify/override Claude's `suggestedUserPartyIndex` with a
 * deterministic fuzzy match. Returns null if no match scores above threshold.
 */
export function fuzzyMatchOrgName(
  orgName: string,
  parties: Array<{ name: string }>
): number | null {
  if (!orgName || parties.length === 0) return null;

  let bestIndex = -1;
  let bestScore = 0;

  for (let i = 0; i < parties.length; i++) {
    const score = fuzzyMatchScore(orgName, parties[i]!.name);
    if (score > bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  // Require at least containment-level match (0.3+) to be confident
  return bestScore >= 0.3 ? bestIndex : null;
}

// ─── Smart Text Extraction ──────────────────────────────────────────────────────

/**
 * Extracts text for the Haiku quick scan input. Includes the first ~1500
 * characters (catches most party clauses in preambles) plus any party
 * identification patterns found deeper in the document.
 *
 * This avoids the problem where a blind `slice(0, 3000)` misses parties
 * in contracts that start with long definitions or table-of-contents sections.
 *
 * Total output capped at ~3000 chars to stay well within Haiku's sweet spot.
 */
export function extractQuickScanInput(plainText: string): string {
  // 1. Always include the opening section
  const opening = plainText.slice(0, 1500);

  // 2. Scan full text for party identification patterns beyond the opening
  const partyPatterns = [
    /between\s+.{5,100}\s+and\s+.{5,100}/gi,
    /by and between\s+.{5,100}/gi,
    /parties?\s*:/gi,
    /this agreement is entered into/gi,
    // Definition patterns: "Provider" means XYZ Corp, "Client" shall mean...
    /[""\u201c]\w+[""\u201d]\s+(?:means?|shall mean|refers? to)\s+.{5,100}/gi,
    // Signature block patterns: often contain full legal names
    /(?:signed|executed)\s+by\s*:\s*.{5,80}/gi,
    /(?:authorized\s+(?:signatory|representative))\s*:\s*.{5,80}/gi,
  ];

  const extracts: string[] = [];
  const seen = new Set<string>(); // deduplicate overlapping matches

  for (const pattern of partyPatterns) {
    // Reset lastIndex for global patterns
    pattern.lastIndex = 0;
    let match;
    while ((match = pattern.exec(plainText)) !== null) {
      if (match.index > 1500) {
        // Only add if beyond the opening
        const start = Math.max(0, match.index - 100);
        const end = Math.min(
          plainText.length,
          match.index + match[0].length + 100
        );
        const extract = plainText.slice(start, end);

        // Simple dedup: skip if we've seen text starting at the same position
        const key = `${start}`;
        if (!seen.has(key)) {
          seen.add(key);
          extracts.push(extract);
        }
      }
    }
  }

  // 3. Combine and cap at ~3000 chars
  if (extracts.length === 0) return opening;
  return [opening, ...extracts].join("\n---\n").slice(0, 3000);
}

// ─── Quick Scan Rate Limiting ───────────────────────────────────────────────────

/**
 * In-memory sliding-window rate limiter for fire-and-forget quick scans.
 * Max 10 scans per minute per org. If exceeded, quick scan is skipped
 * (import still succeeds without it).
 *
 * This is a simple guard against Anthropic RPM exhaustion during bulk imports.
 * Real rate limiting (with persistence) comes in Phase 7b with pg-boss.
 */
class QuickScanThrottle {
  private windows = new Map<string, number[]>();
  private readonly maxPerMinute = 10;
  private readonly windowMs = 60_000;

  isExceeded(orgId: string): boolean {
    const now = Date.now();
    const timestamps = this.windows.get(orgId) ?? [];

    // Prune expired entries
    const active = timestamps.filter((t) => now - t < this.windowMs);
    this.windows.set(orgId, active);

    if (active.length >= this.maxPerMinute) return true;

    // Record this usage
    active.push(now);
    return false;
  }

  /** Visible for testing */
  _reset(): void {
    this.windows.clear();
  }
}

export const quickScanThrottle = new QuickScanThrottle();

// ─── Defined Term Extraction ────────────────────────────────────────────────────

/**
 * Extract defined terms (e.g. "Client" / "Provider") from the quickScan JSONB
 * column. Returns null if either term is missing or empty.
 */
export function extractDefinedTerms(
  quickScan: unknown,
): { user: string; counterparty: string } | null {
  const qs = quickScan as
    | { userDefinedTerm?: string; counterpartyDefinedTerm?: string }
    | null
    | undefined;
  if (!qs?.userDefinedTerm || !qs?.counterpartyDefinedTerm) return null;
  return { user: qs.userDefinedTerm, counterparty: qs.counterpartyDefinedTerm };
}
