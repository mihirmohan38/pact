"use client";

/**
 * NarrativeSections — six scroll-triggered product story sections.
 *
 * Follows a contract lifecycle: Import -> AI Analyzes -> Team Discusses ->
 * Share & Negotiate -> Sign -> AI Remembers.
 *
 * DESIGN.md rules applied:
 * - Alternating bg-background / bg-white section backgrounds
 * - Alternating text-left/visual-right layout per row
 * - Feature number: large, text-foreground/[0.06] — structural decoration
 * - H3: Lora 28px, tracking-[-0.01em]
 * - Bullet list: primary dot, text-muted-foreground
 * - Visual panels: bg-background or bg-white with border — no double-boxing
 * - ScrollReveal triggers staggered fade-in-up on each section
 */

import { ScrollReveal } from "@/components/landing/ScrollReveal";

/* ── Section data ──────────────────────────────────────────────────────── */

interface NarrativeItem {
  number: string;
  eyebrow: string;
  title: string;
  description: string;
  details: string[];
  visual: React.ReactNode;
  bg: "paper" | "white";
}

const SECTIONS: NarrativeItem[] = [
  {
    number: "01",
    eyebrow: "Import",
    title: "Drop a .docx. Pact reads it.",
    description:
      "No copy-paste. No reformatting. Your payment processing agreement, vendor contract, or MSA imports with full formatting — headings, tables, numbered clauses — intact.",
    details: [
      "Full OOXML parsing — not a lossy HTML conversion",
      "Headings, tables, numbering preserved",
      "Existing comments and tracked changes imported",
      "Start from scratch or import — your choice",
    ],
    visual: <ImportVisual />,
    bg: "white",
  },
  {
    number: "02",
    eyebrow: "AI Analysis",
    title: "Clause by clause. Risk flagged. People looped in.",
    description:
      "Pact's AI reads every clause and surfaces what matters: regulatory exposure, deviation from your standards, and who on your team needs to weigh in — before you even start reading.",
    details: [
      "Clause-level risk classification",
      "\"Loop in Gemma from FinCrime\" — people suggestions",
      "Accept, reject, or add AI suggestions as redlines",
      "\"You rejected this 5 times\" — historical context surfaced",
    ],
    visual: <AIAnalysisVisual />,
    bg: "paper",
  },
  {
    number: "03",
    eyebrow: "Internal Comments",
    title: "Your strategy stays yours.",
    description:
      "Internal comments are enforced at the API layer — not a toggle that can be mis-clicked. Your counterparty physically cannot see your team's discussion.",
    details: [
      "Three scopes: internal · external · group",
      "Enforced at the server — not UI-level hiding",
      "Threaded replies within each scope",
      "Clean export strips internal content automatically",
    ],
    visual: <CommentsVisual />,
    bg: "white",
  },
  {
    number: "04",
    eyebrow: "Controlled Sharing",
    title: "One link. Precise permissions. No attachments.",
    description:
      "Generate a signed link with exactly the access level you choose. Counterparties redline directly in the document. The single source of truth never breaks.",
    details: [
      "Access levels: view · comment · redline",
      "Links expire on your schedule",
      "Redlines attributed to party and author",
      "No download/re-upload loop — ever",
    ],
    visual: <ShareVisual />,
    bg: "paper",
  },
  {
    number: "05",
    eyebrow: "Secure Signing",
    title: "Agreed? Sign right here.",
    description:
      "No DocuSign tab. No PDF export. No \"where do I sign\" emails. When the negotiation is done, signatures happen in the same document you negotiated in.",
    details: [
      "Legally binding e-signatures",
      "Full audit trail — who signed, when, from where",
      "All parties sign in one place",
      "No context switch, no separate tool",
    ],
    visual: <SignVisual />,
    bg: "white",
  },
  {
    number: "06",
    eyebrow: "Negotiation Memory",
    title: "Next contract? Pact already knows your playbook.",
    description:
      "Every resolution — accepted, rejected, modified — becomes institutional memory. The next deal with a similar clause surfaces your entire history before you even ask.",
    details: [
      "Every clause outcome recorded across all contracts",
      "\"You rejected mutual indemnity 5×\" — surfaced proactively",
      "Semantic search across your negotiation history",
      "Your team's playbook builds itself",
    ],
    visual: <MemoryVisual />,
    bg: "paper",
  },
];

/* ── Main export ───────────────────────────────────────────────────────── */

export function NarrativeSections() {
  return (
    <>
      {/* Section header */}
      <section id="features" className="bg-background px-6 pb-8 pt-[120px]">
        <div className="mx-auto max-w-6xl text-center">
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            How it works
          </p>
          <h2 className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            One contract. Full lifecycle.
          </h2>
          <p className="mx-auto max-w-[520px] font-sans text-base leading-[1.7] text-muted-foreground">
            Follow a payment processing agreement from import to signature —
            and see how Pact turns every negotiation into institutional memory.
          </p>
        </div>
      </section>

      {/* Narrative rows */}
      {SECTIONS.map((section, index) => (
        <NarrativeRow key={section.number} section={section} index={index} />
      ))}
    </>
  );
}

/* ── Shared row layout ─────────────────────────────────────────────────── */

function NarrativeRow({ section, index }: { section: NarrativeItem; index: number }) {
  const isReversed = index % 2 === 1;
  const bgClass = section.bg === "paper" ? "bg-background" : "bg-white";

  return (
    <section className={`${bgClass} px-6 py-[96px]`}>
      <ScrollReveal className="mx-auto max-w-6xl">
        <div
          className={`flex flex-col gap-16 md:flex-row md:items-center ${
            isReversed ? "md:flex-row-reverse" : ""
          }`}
        >
          {/* Text */}
          <div className="flex-1">
            <p
              className="reveal-item mb-1 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary"
              style={{ animationDelay: "0ms" }}
            >
              {section.eyebrow}
            </p>
            <p
              className="reveal-item mb-3 font-serif text-7xl font-semibold leading-none text-foreground/[0.06]"
              style={{ animationDelay: "50ms" }}
            >
              {section.number}
            </p>
            <h3
              className="reveal-item mb-5 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground"
              style={{ animationDelay: "100ms" }}
            >
              {section.title}
            </h3>
            <p
              className="reveal-item mb-6 font-sans text-base leading-[1.7] text-muted-foreground"
              style={{ animationDelay: "150ms" }}
            >
              {section.description}
            </p>
            <ul className="space-y-3">
              {section.details.map((d, i) => (
                <li
                  key={d}
                  className="reveal-item flex items-start gap-3"
                  style={{ animationDelay: `${200 + i * 60}ms` }}
                >
                  <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" />
                  <span className="font-sans text-sm text-muted-foreground">{d}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Visual */}
          <div
            className="reveal-item flex-1"
            style={{ animationDelay: "200ms" }}
          >
            {section.visual}
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
}

/* ── Visual components ─────────────────────────────────────────────────── */

function ImportVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      {/* File dropping in */}
      <div className="mb-5 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-white">
          <span className="font-sans text-[10px] font-bold text-blue-600">.docx</span>
        </div>
        <div>
          <p className="font-sans text-sm font-semibold text-foreground">
            MSA_ACME_Payments_v3.docx
          </p>
          <p className="font-sans text-xs text-muted-foreground">Uploaded just now</p>
        </div>
      </div>

      {/* Arrow / transform indicator */}
      <div className="mb-5 flex justify-center">
        <div className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-white">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M7 3V11M7 11L4 8M7 11L10 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-primary" />
          </svg>
        </div>
      </div>

      {/* Parsed output */}
      <div className="space-y-2">
        {[
          { label: "§ 1. Definitions", type: "heading" },
          { label: "§ 2. Services", type: "heading" },
          { label: "§ 3. Payment Terms", type: "heading" },
          { label: "§ 4. Indemnification", type: "flagged" },
          { label: "§ 5. Limitation of Liability", type: "heading" },
          { label: "§ 6. Term and Termination", type: "heading" },
        ].map((clause) => (
          <div
            key={clause.label}
            className={`flex items-center justify-between rounded-md px-3 py-2 ${
              clause.type === "flagged"
                ? "border border-amber-200 bg-amber-50"
                : "bg-white"
            }`}
          >
            <span className="font-serif text-[11px] text-foreground">{clause.label}</span>
            {clause.type === "flagged" && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[8px] font-semibold text-amber-700">
                AI flagged
              </span>
            )}
          </div>
        ))}
      </div>

      <p className="mt-5 font-sans text-xs text-foreground/30">
        6 sections · 2 tables · 14 defined terms · 1 AI flag
      </p>
    </div>
  );
}

function AIAnalysisVisual() {
  return (
    <div className="rounded-xl border border-border bg-white p-7">
      <div className="mb-5 flex items-center gap-2.5">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary font-sans text-[9px] font-bold text-white">
          AI
        </span>
        <span className="font-sans text-sm font-semibold text-foreground">Contract Analysis</span>
      </div>

      {/* Clause-by-clause breakdown */}
      <div className="mb-4 space-y-2">
        {[
          { clause: "§ 1. Definitions", risk: "low", label: "Standard" },
          { clause: "§ 2. Services", risk: "low", label: "Standard" },
          { clause: "§ 3. Payment Terms", risk: "medium", label: "Review" },
          { clause: "§ 4. Indemnification", risk: "high", label: "High risk" },
          { clause: "§ 5. Liability Cap", risk: "medium", label: "Review" },
        ].map((c) => (
          <div key={c.clause} className="flex items-center justify-between">
            <span className="font-sans text-xs text-muted-foreground">{c.clause}</span>
            <span
              className={`rounded px-1.5 py-0.5 font-sans text-[8px] font-semibold ${
                c.risk === "high"
                  ? "bg-red-100 text-red-700"
                  : c.risk === "medium"
                    ? "bg-amber-100 text-amber-700"
                    : "bg-green-100 text-green-700"
              }`}
            >
              {c.label}
            </span>
          </div>
        ))}
      </div>

      {/* Person tag */}
      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
        <p className="mb-2 font-sans text-[10px] font-semibold text-amber-800">
          Regulatory exposure detected
        </p>
        <div className="flex items-center gap-2 rounded-md border border-border bg-white px-2.5 py-1.5">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-500 font-sans text-[8px] font-bold text-white">
            G
          </span>
          <div>
            <p className="font-sans text-[10px] font-medium text-foreground">Gemma Osei</p>
            <p className="font-sans text-[9px] text-muted-foreground">FinCrime · Compliance</p>
          </div>
        </div>
      </div>

      {/* AI suggestion */}
      <div className="rounded-lg border border-border bg-background p-3">
        <p className="mb-2 font-sans text-xs leading-relaxed text-muted-foreground">
          <span className="font-semibold text-primary">✦ Suggestion</span> — Replace mutual
          indemnity with limited-form language. Your team accepted this in 5 of 7
          prior processor agreements.
        </p>
        <div className="flex gap-2">
          <button className="rounded-md bg-primary px-3 py-1 font-sans text-[10px] font-medium text-white">
            Accept
          </button>
          <button className="rounded-md border border-border px-3 py-1 font-sans text-[10px] font-medium text-muted-foreground">
            Reject
          </button>
          <button className="rounded-md border border-border px-3 py-1 font-sans text-[10px] font-medium text-muted-foreground">
            Add as redline
          </button>
        </div>
      </div>
    </div>
  );
}

function CommentsVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      <p className="mb-5 font-sans text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        § 4. Indemnification — comments
      </p>

      {/* Internal comment */}
      <div className="mb-3 space-y-3">
        <div className="rounded-lg border border-blue-100 bg-blue-50 p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-blue-500" />
            <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-blue-600">
              Internal
            </span>
          </div>
          <p className="font-sans text-sm text-muted-foreground">
            &ldquo;Do NOT accept mutual form — compliance said hard no. Use our
            standard limited-form from the Stripe deal.&rdquo;
          </p>
          <p className="mt-1.5 font-sans text-xs text-muted-foreground">Sarah K. · Legal</p>
        </div>

        {/* External comment */}
        <div className="rounded-lg border border-amber-100 bg-amber-50 p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-amber-500" />
            <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-amber-600">
              External
            </span>
          </div>
          <p className="font-sans text-sm text-muted-foreground">
            &ldquo;Can we align on the limited-form indemnity language?&rdquo;
          </p>
          <p className="mt-1.5 font-sans text-xs text-muted-foreground">
            J. Park · ACME Legal
          </p>
        </div>
      </div>

      {/* Counterparty view */}
      <div className="rounded-md border border-border bg-white px-3 py-2.5">
        <div className="mb-1.5 flex items-center gap-1.5">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path d="M2 6L5 9L10 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-primary" />
          </svg>
          <span className="font-sans text-[10px] font-semibold text-foreground">Counterparty view</span>
        </div>
        <p className="font-sans text-xs text-muted-foreground">
          Only the amber thread is present in the API response. The internal
          discussion is physically absent — not hidden, absent.
        </p>
      </div>
    </div>
  );
}

function ShareVisual() {
  return (
    <div className="rounded-xl border border-border bg-white p-7">
      <p className="mb-5 font-sans text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        Share link · ACME Payments
      </p>
      <div className="mb-5 space-y-3">
        {[
          { label: "Recipient", value: "j.park@acme-payments.com" },
          { label: "Access level", value: "Redline + comment" },
          { label: "Visibility", value: "External comments only" },
          { label: "AI analysis", value: "Hidden" },
          { label: "Expires", value: "14 days" },
        ].map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between border-b border-border pb-3"
          >
            <span className="font-sans text-xs text-muted-foreground">{row.label}</span>
            <span className="font-sans text-xs font-medium text-foreground">{row.value}</span>
          </div>
        ))}
      </div>
      <div className="flex h-9 items-center justify-center rounded-md bg-primary font-sans text-sm font-medium text-primary-foreground">
        Generate link
      </div>
      <p className="mt-3 text-center font-sans text-[10px] text-foreground/30">
        Your internal comments and AI analysis are never included in shared views.
      </p>
    </div>
  );
}

function SignVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      <p className="mb-5 font-sans text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        Payment Processing Agreement · Signature
      </p>

      {/* Signature blocks */}
      <div className="mb-4 space-y-3">
        <div className="rounded-lg border border-border bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-sans text-xs font-medium text-foreground">Pact Inc</span>
            <span className="flex items-center gap-1 rounded bg-green-100 px-1.5 py-0.5 font-sans text-[8px] font-semibold text-green-700">
              <svg width="8" height="8" viewBox="0 0 8 8" fill="none">
                <path d="M1.5 4L3.5 6L6.5 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
              Signed
            </span>
          </div>
          <p className="font-serif text-lg italic text-foreground/60">Sarah Kimura</p>
          <p className="mt-1 font-sans text-[10px] text-muted-foreground">
            General Counsel · Mar 4, 2026 · 2:14 PM EST
          </p>
        </div>

        <div className="rounded-lg border-2 border-dashed border-primary/30 bg-white p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-sans text-xs font-medium text-foreground">ACME Payments</span>
            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[8px] font-semibold text-amber-700">
              Awaiting
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 border-b border-dashed border-border" />
            <span className="font-sans text-[10px] text-muted-foreground">Sign here</span>
            <div className="h-px flex-1 border-b border-dashed border-border" />
          </div>
          <p className="mt-1.5 font-sans text-[10px] text-muted-foreground">
            J. Park · Head of Legal
          </p>
        </div>
      </div>

      {/* Audit trail */}
      <div className="rounded-md border border-border bg-white px-3 py-2">
        <p className="font-sans text-[10px] font-semibold text-foreground">Audit trail</p>
        <p className="font-sans text-[9px] text-muted-foreground">
          IP logged · timestamp certified · SHA-256 document hash
        </p>
      </div>
    </div>
  );
}

function MemoryVisual() {
  return (
    <div className="rounded-xl border border-border bg-white p-7">
      <div className="mb-5 flex items-center gap-2.5">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary font-sans text-[9px] font-bold text-white">
          AI
        </span>
        <span className="font-sans text-sm font-semibold text-foreground">Negotiation Memory</span>
      </div>

      <p className="mb-4 font-sans text-sm font-semibold text-foreground">
        § 4. Indemnification — Mutual Form
      </p>

      <div className="mb-4 space-y-2">
        {[
          { label: "Times negotiated", value: "7 contracts" },
          { label: "Rejected", value: "5× mutual form" },
          { label: "Accepted", value: "2× modified limited" },
          { label: "Most recent", value: "ACME Payments deal, Feb 2026" },
          { label: "Avg. resolution time", value: "2.3 rounds" },
        ].map((r) => (
          <div key={r.label} className="flex items-center justify-between">
            <span className="font-sans text-xs text-muted-foreground">{r.label}</span>
            <span className="font-sans text-xs font-semibold text-foreground">{r.value}</span>
          </div>
        ))}
      </div>

      {/* Trend */}
      <div className="mb-4 rounded-lg border border-border bg-background p-3">
        <p className="mb-2 font-sans text-[10px] font-semibold text-foreground">
          Your team&apos;s pattern
        </p>
        <div className="flex items-end gap-1">
          {[3, 5, 4, 6, 7, 5, 7].map((h, i) => (
            <div
              key={i}
              className={`w-full rounded-sm ${i >= 5 ? "bg-primary" : "bg-primary/20"}`}
              style={{ height: h * 5 }}
            />
          ))}
        </div>
        <div className="mt-1 flex justify-between">
          <span className="font-sans text-[8px] text-muted-foreground">Q1 2025</span>
          <span className="font-sans text-[8px] text-muted-foreground">Q1 2026</span>
        </div>
      </div>

      {/* Suggestion */}
      <div className="rounded-lg border border-border bg-background p-3">
        <p className="font-sans text-xs leading-relaxed text-muted-foreground">
          <span className="font-semibold text-primary">✦ Suggestion</span> — Use limited-form
          language. Your team has converged on this position across 5 fintech
          processor agreements.
        </p>
      </div>
    </div>
  );
}
