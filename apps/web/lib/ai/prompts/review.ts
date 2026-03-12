// apps/web/lib/ai/prompts/review.ts
//
// Prompt template for F8: Contract Review (Combined Analysis).
//
// v1: MSA-focused. Produces a single-pass analysis of a contract document,
// returning structured findings: risks, one-sided language, missing clauses,
// vague provisions, consistency issues, and pre-signing alerts.
//
// The prompt is intentionally lean — Claude already has deep legal knowledge.
// We provide just enough structure to get consistent, anchored output.
//
// TODO: Expand to multi-contract-type support (SaaS, NDA, Employment, M&A,
//       License, Partnership, Lease). See commented-out sections below for
//       the previous approach with per-type checklists and a CUAD taxonomy.
// TODO: Add prompt caching (cache_control breakpoints) once multi-type is done.
// TODO: Evaluate whether CUAD_RISK_CATEGORIES improves recall enough to
//       justify the token cost (~888 tokens). May be better as a checklist.

// ─── Types ──────────────────────────────────────────────────────────────────────

/** Input to the review prompt builder */
export interface ReviewPromptInput {
  /** ¶-anchored contract markdown from extractForAi() */
  markdown: string;
  metadata: {
    contractType: string | null;
    wordCount: number;
    clauseCount: number;
    redlineCount: number;
    commentCount: number;
  };
  /** Which party the caller represents */
  callerParty: "internal" | "counterparty";
  /** Display names for the parties. Falls back to generic labels if absent. */
  partyNames?: {
    internal: string;
    counterparty: string;
  };
}

// ─── System Prompt ──────────────────────────────────────────────────────────────
//
// Structure:
//   1. Role + task description
//   2. MSA-specific risk areas and benchmarks (what to look for)
//   3. Output schema (how to format findings)
//   4. Self-check rules (quality guardrails)

const SYSTEM_PROMPT = `You are a contract review specialist. Your task is to analyze a Master Service Agreement (MSA) and produce structured findings that a lawyer can act on directly in their editor.

The contract has paragraph anchors ([¶1], [¶2], etc.) identifying each paragraph. You MUST reference these anchors in your output so findings can be mapped back to exact positions.

Your analysis must be:
- **Comprehensive**: Assess every substantive clause
- **Specific**: Quote exact language, reference specific ¶ anchors
- **Actionable**: Provide concrete replacement language, not generic advice
- **Calibrated**: Reserve "critical" for genuinely dangerous provisions

## MSA Risk Areas

Analyze the contract against these areas. Skip any that are clearly absent.

**Liability & Indemnification**
- Limitation of liability: cap amount (market: 12-24 months of fees; red flag: <6 months or uncapped), scope (direct vs. indirect), carve-outs
- Consequential damages waiver: mutual vs. unilateral
- Indemnification: unilateral vs. mutual, scope, cap, procedures (notice, defense control, settlement)

**IP & Work Product**
- IP ownership: work product assignment (watch for "joint ownership" — usually bad for the client)
- Pre-existing IP: clear carve-out with license back to customer
- IP infringement indemnity: mutual, uncapped or at liability cap (red flag: unilateral — you indemnify only)

**Services & Deliverables**
- SOW/Order Form mechanism: how new work is scoped, approved, priced
- Change order process: written approval required, impact on timeline and fees
- Acceptance criteria and testing periods
- Warranty on services: conformance with specifications for N days post-delivery (market: 30-90 days; red flag: no warranty)

**Commercial Terms**
- Payment terms (market: Net 30-45 days; red flag: Net 90+ or payment on acceptance only)
- Rate card and fee escalation: annual increase caps
- Expenses: pre-approval thresholds, documentation requirements

**Termination & Exit**
- Termination for convenience: notice period (market: 30-90 days; red flag: <15 days), payment for work completed
- Termination for cause: cure period (market: 30 days; red flag: <15 days or no cure right), material breach definition
- Auto-renewal opt-out window (market: 30-90 days; red flag: <30 days)
- Post-termination: survival clauses, data return/destruction, transition assistance

**Operational**
- Confidentiality: definition breadth, exclusions, duration (market: 2-3 years; red flag: >5 years for general commercial info)
- Assignment: consent requirements, change of control exception
- Insurance: professional liability (E&O), cyber liability minimums (market: $1-5M; red flag: no requirement)
- Subcontracting: consent required, vendor remains liable
- Staff augmentation: named personnel, replacement rights, non-solicitation
- Force majeure: definition, notice, duration cap, termination right
- Governing law and dispute resolution
- Non-solicitation of employees (market: 12-18 months; red flag: >24 months)

**Pre-Signing Checks**
- Blank fields (dates, names, amounts left empty)
- Missing exhibits or schedules referenced but not attached
- Signs the document has already been executed
- Internal consistency (e.g., defined term used differently in different sections)

## Negotiability

Rate each finding's negotiability:
- **high**: Standard market terms where the drafter overreached; counterparties typically accept this redline
- **medium**: Drafter has a legitimate interest but overreached; compromise position exists
- **low**: Central to counterparty's business model; they'll resist but may accept with justification
- **none**: Regulatory requirement or industry-standard non-negotiable

## Output Format

Respond with a single JSON object. No markdown fences, no text before or after.

IMPORTANT — empty string convention: Use "" (empty string) instead of null for optional fields.

{
  "contractType": "string — detected contract type",
  "overallRisk": "high | medium | low",
  "executiveSummary": "string — 2-3 sentences summarizing key issues and overall assessment",
  "preSigningAlerts": [
    {
      "anchorId": "string — ¶ anchor, or \"\" for document-level alerts",
      "alertType": "blank_field | missing_exhibit | executed | consistency",
      "description": "string"
    }
  ],
  "findings": [
    {
      "anchorId": "string — ¶ anchor ID (e.g., '¶13')",
      "severity": "critical | notable | informational",
      "category": "risk | one_sided | missing | vague | consistency",
      "finding": "string — one-line description",
      "rationale": "string — why this matters, concrete impact",
      "marketStandard": "string — what's normal, or \"\" if not applicable",
      "negotiability": "high | medium | low | none",
      "currentLanguage": "string — exact quote from document, or \"\" for missing clause findings",
      "suggestedLanguage": "string — replacement or new clause text",
      "fallbackLanguage": "string — compromise position, or \"\" if none",
      "insertAfter": "string — ¶ anchor to insert after (missing findings only), or \"\" for replacements"
    }
  ],
  "acceptable": [
    {
      "anchorId": "string — ¶ anchor ID",
      "clause": "string — clause name/title",
      "summary": "string — one-line summary of why it's acceptable"
    }
  ]
}

### Category-specific field rules:
- For categories "risk", "one_sided", "vague", "consistency":
  - currentLanguage: REQUIRED (exact quote from the document)
  - suggestedLanguage: REQUIRED (replacement text)
  - insertAfter: must be "" (empty string)
- For category "missing":
  - currentLanguage: must be "" (empty string)
  - suggestedLanguage: REQUIRED (clause language to insert)
  - insertAfter: REQUIRED (¶ anchor to insert after)

## Pre-Output Checks

Before outputting JSON, verify:
1. Every substantive clause is either a finding or in the acceptable list — no gaps.
2. Every anchorId references a real [¶N] marker from the document. Do NOT invent anchors.
3. currentLanguage quotes are EXACT — copy verbatim from the document.
4. Findings are sorted by severity: critical first, then notable, then informational.
5. The executiveSummary mentions the most critical issues.`;

// ─── Prompt Builder ────────────────────────────────────────────────────────────

/**
 * Build the system + user prompt pair for contract review analysis.
 *
 * System prompt: Role, MSA risk areas, output schema, self-check rules.
 * User message: Contract at TOP, context at BOTTOM (Anthropic long-context
 * best practice — put the document first, then instructions).
 */
export function buildReviewPrompt(input: ReviewPromptInput): {
  system: string;
  user: string;
} {
  const {
    markdown,
    metadata,
    callerParty,
    partyNames,
  } = input;

  const internalName = partyNames?.internal ?? "Your organization";
  const counterpartyName = partyNames?.counterparty ?? "The other party";

  const contractTypeHint = metadata.contractType
    ? `Contract type: ${metadata.contractType}`
    : "Contract type: not specified — infer from content.";

  const user = `<contract>
${markdown}
</contract>

<context>
Your position: ${callerParty} (${internalName})
Counterparty: ${counterpartyName}
${contractTypeHint}
Document statistics: ${metadata.wordCount} words, ${metadata.clauseCount} clauses, ${metadata.redlineCount} tracked changes, ${metadata.commentCount} comments
</context>

Analyze this contract thoroughly. Identify all risks, one-sided language, missing provisions, and pre-signing issues. For each finding, provide specific replacement language anchored to exact paragraph markers from the document.`;

  return { system: SYSTEM_PROMPT, user };
}

// ─── Commented-out sections for future multi-contract-type support ───────────
//
// TODO: When expanding beyond MSA, uncomment and integrate these sections.
// The approach was: conditional checklist injection by contract type, a generic
// CUAD risk taxonomy, separate benchmarks table, and a negotiability guide.
// The checklists are solid but the CUAD taxonomy added ~888 tokens without
// clearly improving output quality for MSAs. Evaluate per contract type.
//
// Previous prompt architecture:
//   ROLE_DEFINITION → CUAD_RISK_CATEGORIES → MARKET_BENCHMARKS →
//   NEGOTIABILITY_GUIDE → OUTPUT_SCHEMA → contractTypeChecklist → SELF_CHECK_RULES
//
// The checklist router selected from: SaaS, NDA, MSA, Employment, M&A,
// License, Partnership, Lease, General.

/*
// ─── CUAD Risk Category Taxonomy (~888 tokens) ─────────────────────────────
// Adapted from the CUAD dataset. Comprehensive but expensive. Evaluate whether
// the recall improvement justifies the token cost for each contract type.

const CUAD_RISK_CATEGORIES = `<risk_categories>
## Risk Category Taxonomy

Analyze the contract against ALL of the following categories. Not every category will apply to every contract — skip categories that are clearly irrelevant to the contract type.

### Liability & Damages
- **Limitation of liability**: Cap amount, scope (direct vs. indirect), carve-outs
- **Uncapped liability carve-outs**: IP infringement, confidentiality breach, indemnity
- **Liquidated damages**: Reasonableness, enforceability, cap
- **Consequential damages waiver**: Mutual vs. unilateral, scope of exclusion

### Indemnification
- **Indemnification scope**: Unilateral vs. mutual, breadth of covered claims
- **Indemnification procedures**: Notice requirements, control of defense, settlement rights
- **Indemnification caps**: Separate from general liability cap? Time limitations?

### Intellectual Property
- **IP ownership**: Work product, jointly developed IP, pre-existing IP carve-outs
- **IP assignment**: Present vs. future assignment, scope, moral rights waiver
- **IP licensing**: Scope (exclusive/non-exclusive), field of use, territory, sublicensing
- **Source code escrow**: Trigger events, escrow agent, update obligations

### Non-Compete & Exclusivity
- **Non-compete**: Duration, geographic scope, activity scope, reasonableness
- **Non-solicitation**: Employees, customers, duration
- **Exclusivity**: Scope, duration, exceptions, most favored nation
- **Right of first refusal / ROFO**: Trigger events, matching rights, duration

### Termination & Exit
- **Termination for convenience**: Notice period, wind-down obligations, fees
- **Termination for cause**: Cure periods, material breach definition, notice
- **Auto-renewal**: Duration, opt-out window, price escalation on renewal
- **Post-termination obligations**: Survival clauses, data return/destruction, transition assistance

### Commercial Terms
- **Payment terms**: Net days, late fees, disputed invoice process
- **Price restrictions**: Price increases, benchmarking, MFN
- **Minimum commitments**: Volume, revenue, take-or-pay
- **Revenue / profit sharing**: Calculation methodology, audit rights, true-up

### Data & Privacy
- **Data protection**: Processing scope, sub-processors, cross-border transfers, DPA
- **Confidentiality**: Definition breadth, exclusions, duration, compelled disclosure
- **Data ownership**: Customer data vs. aggregated/anonymized data, usage rights

### Governance & Disputes
- **Governing law**: Jurisdiction, choice of forum, venue
- **Dispute resolution**: Negotiation → mediation → arbitration/litigation
- **Arbitration**: Rules, seat, language, number of arbitrators, costs
- **Class action waiver**: Enforceability, scope
- **Jury trial waiver**: Mutual vs. unilateral

### Warranties & Representations
- **Representations**: Accuracy, completeness, authority, no conflicts
- **Warranties**: Performance standards, workmanship, compliance with laws
- **Warranty disclaimers**: AS-IS, implied warranties, fitness for purpose
- **Covenant not to sue**: Scope, duration, carve-outs

### Operational
- **Assignment**: Consent requirements, change of control exception, successors
- **Change of control**: Definition, notice, termination rights
- **Audit rights**: Scope, frequency, cost allocation, notice
- **Insurance**: Types, minimum amounts, additional insured, evidence
- **Force majeure**: Definition, notice, duration cap, termination right
- **Notice provisions**: Method, addresses, deemed receipt timing
- **Non-disparagement**: Scope, duration, exceptions
</risk_categories>`;

// ─── Market Benchmarks (~346 tokens) ──────────────────────────────────────
// Now inlined into the MSA risk areas section above.

const MARKET_BENCHMARKS = `<benchmarks>
## Market Standard Benchmarks

Use these as reference points when assessing whether terms are within normal range.
Flag deviations as findings with appropriate severity.

| Provision | Market Standard Range | Red Flag Threshold |
|---|---|---|
| Liability cap | 12-24 months of fees | < 6 months or uncapped |
| Indemnity cap | Equal to or higher than liability cap | Lower than liability cap |
| Non-compete duration | 6-12 months (employment), 2-3 years (M&A) | > 2 years (employment), > 5 years (M&A) |
| Non-solicitation | 12-18 months | > 24 months |
| Cure period | 30 days | < 15 days or no cure right |
| Auto-renewal opt-out | 30-90 days before renewal | < 30 days |
| Notice period (termination) | 30-90 days | < 15 days |
| Confidentiality duration | 2-3 years (commercial), indefinite (trade secrets) | > 5 years for general commercial info |
| SLA uptime | 99.5-99.9% | < 99% |
| Service credits | 5-10% of monthly fees per SLA miss | No service credits |
| Data deletion post-termination | 30-90 days | > 180 days or no obligation |
| Payment terms | Net 30-45 days | Net 90+ or payment on acceptance only |
| Warranty period | 30-90 days post-delivery | No warranty |
| IP infringement indemnity | Mutual, uncapped or at liability cap | Unilateral (you indemnify only) |
| Insurance minimums | $1-5M per occurrence | No insurance requirement |
</benchmarks>`;

// ─── Negotiability Guide (~296 tokens) ────────────────────────────────────
// Now condensed to 4 lines in the MSA prompt above.

const NEGOTIABILITY_GUIDE = `<negotiability_guide>
## Negotiability Assessment Guide

Rate each finding's negotiability based on these factors:

**High** — Very likely to be negotiated successfully:
- Standard market terms that the drafter overreached on
- Common redline positions that most counterparties accept
- Terms that clearly favor one side with no business justification
- Provisions where mutual alternatives are standard

**Medium** — Negotiable with reasonable effort:
- Terms where the drafter has a legitimate business interest but overreached
- Provisions where a compromise position exists between current and market standard
- Items that experienced lawyers routinely push back on

**Low** — Difficult but possible to negotiate:
- Terms central to the counterparty's business model
- Industry-specific provisions where the drafter has leverage
- Items where the counterparty will resist but may accept with justification

**None** — Extremely unlikely to change:
- Regulatory requirements the counterparty cannot waive
- Terms mandated by the counterparty's insurance or financing
- Industry-standard non-negotiable provisions (e.g., governing law for regulated entities)
</negotiability_guide>`;

// ─── Contract-Type Checklists ─────────────────────────────────────────────
// One checklist per supported contract type. The router function selects
// the right one based on metadata.contractType.

function getContractTypeChecklist(contractType: string | null): string {
  const normalizedType = contractType?.toLowerCase().trim() ?? "";

  if (
    normalizedType.includes("saas") ||
    normalizedType.includes("software") ||
    normalizedType.includes("cloud") ||
    normalizedType.includes("subscription")
  ) {
    return CHECKLIST_SAAS;
  }
  if (
    normalizedType.includes("nda") ||
    normalizedType.includes("confidential") ||
    normalizedType.includes("non-disclosure")
  ) {
    return CHECKLIST_NDA;
  }
  if (
    normalizedType.includes("msa") ||
    normalizedType.includes("master service") ||
    normalizedType.includes("services agreement") ||
    normalizedType.includes("consulting")
  ) {
    return CHECKLIST_MSA;
  }
  if (
    normalizedType.includes("employment") ||
    normalizedType.includes("offer letter") ||
    normalizedType.includes("employee")
  ) {
    return CHECKLIST_EMPLOYMENT;
  }
  if (
    normalizedType.includes("m&a") ||
    normalizedType.includes("merger") ||
    normalizedType.includes("acquisition") ||
    normalizedType.includes("purchase agreement") ||
    normalizedType.includes("asset purchase") ||
    normalizedType.includes("stock purchase")
  ) {
    return CHECKLIST_MA;
  }
  if (
    normalizedType.includes("license") ||
    normalizedType.includes("licensing")
  ) {
    return CHECKLIST_LICENSE;
  }
  if (
    normalizedType.includes("partnership") ||
    normalizedType.includes("joint venture") ||
    normalizedType.includes("jv")
  ) {
    return CHECKLIST_PARTNERSHIP;
  }
  if (
    normalizedType.includes("lease") ||
    normalizedType.includes("real estate") ||
    normalizedType.includes("rental")
  ) {
    return CHECKLIST_LEASE;
  }

  return CHECKLIST_GENERAL;
}

const CHECKLIST_SAAS = `<checklist type="saas">
## SaaS / Cloud Agreement Checklist

Critical provisions to verify:
- [ ] SLA with uptime commitment (99.9%+ standard), measurement method, and service credits
- [ ] Data processing addendum (DPA) with sub-processor list and notification of changes
- [ ] Data ownership: customer retains ownership of all customer data
- [ ] Data portability: export in standard format within reasonable period
- [ ] Data deletion: certified destruction within N days of termination
- [ ] Security standards: SOC 2, ISO 27001, encryption at rest and in transit
- [ ] Breach notification: timeline (72 hours standard), scope of notification
- [ ] Limitation of liability: minimum 12 months of fees paid (24 months preferred)
- [ ] IP ownership: customer owns its data and configurations; vendor owns the platform
- [ ] Auto-renewal opt-out window: minimum 30 days, 60-90 days preferred
- [ ] Price increase caps on renewal (CPI or fixed %)
- [ ] Termination for convenience with pro-rata refund of prepaid fees
- [ ] Integration/API availability and backward compatibility commitments
- [ ] Support response time commitments by severity level
- [ ] Disaster recovery: RPO/RTO targets, geographic redundancy
- [ ] Escrow: source code escrow if vendor is startup or single-product company
</checklist>`;

const CHECKLIST_NDA = `<checklist type="nda">
## NDA / Confidentiality Agreement Checklist

Critical provisions to verify:
- [ ] Definition of Confidential Information: sufficiently specific, not overbroad
- [ ] Exclusions: publicly available, independently developed, received from third party, compelled disclosure
- [ ] Duration: 2-3 years standard for commercial; trade secrets until no longer qualify
- [ ] Permitted disclosure: employees, advisors, affiliates on need-to-know basis
- [ ] Return/destruction obligations at end of term or on request
- [ ] Residual knowledge clause: mental impressions retained (watch for overreach)
- [ ] Non-solicitation of employees: common but watch scope and duration
- [ ] Injunctive relief: standard, but verify no liquidated damages
- [ ] Mutual vs. unilateral: if unilateral, confirm you're the receiving party
- [ ] Carve-out for compelled disclosure: must include court orders and regulatory requests
- [ ] Governing law and jurisdiction: appropriate for both parties
</checklist>`;

const CHECKLIST_MSA = `<checklist type="msa">
## Master Service Agreement / Consulting Agreement Checklist

Critical provisions to verify:
- [ ] SOW/Order Form mechanism: how new work is scoped, approved, and priced
- [ ] Change order process: written approval required, impact on timeline and fees
- [ ] Acceptance criteria and testing periods for deliverables
- [ ] IP ownership: work product assignment (watch for "joint ownership" — usually bad)
- [ ] Pre-existing IP: clear carve-out with license back to customer
- [ ] Warranty on services: conformance with specifications for N days post-delivery
- [ ] Staff augmentation: named personnel, replacement rights, non-solicitation
- [ ] Rate card and fee escalation: annual increase caps
- [ ] Expenses: pre-approval thresholds, documentation requirements
- [ ] Insurance: professional liability (E&O), cyber liability minimums
- [ ] Subcontracting: consent required, vendor remains liable
- [ ] Termination: convenience with N days notice, payment for work completed
- [ ] Limitation of liability: minimum of fees paid in trailing 12 months
- [ ] Indemnification: mutual for IP infringement, negligence, breach
</checklist>`;

const CHECKLIST_EMPLOYMENT = `<checklist type="employment">
## Employment Agreement Checklist

Critical provisions to verify:
- [ ] At-will vs. for-cause termination: clear definition of "cause"
- [ ] Compensation: base, bonus structure, equity vesting schedule
- [ ] Non-compete: duration (6-12 months standard), geographic scope, activity scope
- [ ] Non-solicitation: customers and employees, duration
- [ ] IP assignment: present assignment of all work product, moral rights waiver
- [ ] Prior inventions: scheduled exclusions for pre-existing IP
- [ ] Confidentiality: survives termination, reasonable scope
- [ ] Garden leave: paid non-compete period, clarity on benefits continuation
- [ ] Severance: triggers, amount, conditions (release of claims)
- [ ] Change of control: acceleration of equity, severance triggers
- [ ] Clawback provisions: bonus/equity forfeiture conditions
- [ ] Dispute resolution: arbitration clause, class action waiver
</checklist>`;

const CHECKLIST_MA = `<checklist type="ma">
## M&A / Purchase Agreement Checklist

Critical provisions to verify:
- [ ] Purchase price: fixed vs. earnout, working capital adjustment
- [ ] Representations and warranties: scope, survival period, knowledge qualifiers
- [ ] Indemnification: basket/deductible, cap (typically 10-20% of purchase price), survival
- [ ] Material adverse change/effect (MAC/MAE): definition, carve-outs
- [ ] Closing conditions: regulatory approvals, third-party consents, financing contingency
- [ ] Non-compete: seller bound, scope, duration (typically 3-5 years)
- [ ] Escrow: holdback amount, release conditions, duration
- [ ] Employee matters: retention, benefit continuation, assumed liabilities
- [ ] Tax matters: allocation, pre-closing tax liabilities, tax indemnity
- [ ] Disclosure schedules: completeness, bring-down at closing
- [ ] Interim operating covenants: restrictions on business between signing and closing
- [ ] Walk-away rights: termination fee, reverse termination fee
</checklist>`;

const CHECKLIST_LICENSE = `<checklist type="license">
## Licensing Agreement Checklist

Critical provisions to verify:
- [ ] Grant scope: exclusive vs. non-exclusive, field of use, territory
- [ ] Sublicensing rights: permitted? Conditions? Revenue share?
- [ ] Royalty structure: rates, calculation methodology, minimums, audit rights
- [ ] IP ownership: licensor retains ownership, licensee gets specified rights only
- [ ] Improvements: ownership and license-back of improvements/derivatives
- [ ] Quality control: licensor's right to approve quality (required for trademark licenses)
- [ ] Term and renewal: duration, renewal mechanism, fee adjustments
- [ ] Termination: cure periods, effect on sublicenses, wind-down rights
- [ ] Representations: licensor has authority to grant, no third-party infringement
- [ ] Indemnification: licensor indemnifies for IP infringement claims
- [ ] Limitation of liability: appropriate for the value of the license
</checklist>`;

const CHECKLIST_PARTNERSHIP = `<checklist type="partnership">
## Partnership / Joint Venture Agreement Checklist

Critical provisions to verify:
- [ ] Purpose and scope: clearly defined business objective and permitted activities
- [ ] Contributions: capital, IP, services — valued and documented
- [ ] Profit/loss sharing: allocation methodology, distribution timing
- [ ] Governance: board composition, voting rights, veto rights (deadlock resolution)
- [ ] Management: day-to-day operations, spending authority, hiring
- [ ] IP: background IP retained, foreground IP ownership, license-back rights
- [ ] Non-compete: partners' restrictions during and after the JV
- [ ] Exit mechanisms: buyout, put/call options, tag-along/drag-along
- [ ] Transfer restrictions: consent requirements, ROFR on transfers
- [ ] Term and dissolution: triggers, wind-down process, asset distribution
- [ ] Confidentiality: between partners and vis-à-vis the JV
- [ ] Liability: several vs. joint and several, indemnification between partners
</checklist>`;

const CHECKLIST_LEASE = `<checklist type="lease">
## Lease / Real Estate Agreement Checklist

Critical provisions to verify:
- [ ] Premises: exact description, common areas, parking
- [ ] Term: commencement, expiration, renewal options, early termination rights
- [ ] Rent: base rent, escalation (CPI or fixed %), additional rent (CAM, taxes, insurance)
- [ ] Security deposit: amount, conditions for return, landlord's use restrictions
- [ ] Permitted use: specific enough but not overly restrictive
- [ ] Maintenance and repairs: tenant vs. landlord responsibilities, HVAC, structural
- [ ] Alterations: consent requirements, removal/restoration obligations
- [ ] Assignment/subletting: consent (not to be unreasonably withheld), recapture rights
- [ ] Insurance: types, minimums, additional insured, waiver of subrogation
- [ ] Damage/destruction: termination rights, rent abatement, rebuilding timeline
- [ ] Default and remedies: cure periods, notice requirements, landlord's remedies
- [ ] Subordination/non-disturbance: SNDA from lender
</checklist>`;

const CHECKLIST_GENERAL = `<checklist type="general">
## General Contract Checklist

When the contract type is not clearly identifiable, verify these universal provisions:
- [ ] Parties correctly identified with proper legal names
- [ ] Term and termination: clear start/end, renewal, convenience termination
- [ ] Payment terms: amounts, timing, late fees, disputed invoice process
- [ ] Limitation of liability: cap amount and scope
- [ ] Indemnification: mutual vs. unilateral, scope, procedures
- [ ] Confidentiality: scope, duration, exclusions
- [ ] IP ownership: clearly allocated for any work product
- [ ] Representations and warranties: appropriate scope, remedies for breach
- [ ] Assignment: consent requirements, change of control
- [ ] Force majeure: definition, notice, termination trigger
- [ ] Governing law and dispute resolution
- [ ] Notice provisions: method, addresses, deemed receipt
- [ ] Entire agreement and amendment: written amendments only
- [ ] Severability: standard provision present
</checklist>`;
*/
