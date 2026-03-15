"use client";

/**
 * NarrativeSections — scrollytelling with pinned visual + scroll-driven demos.
 *
 * The visual (right side on desktop) stays pinned while the user scrolls
 * through three content panels. Each panel triggers a cross-fade to the
 * corresponding demo (ReviewDemo, CollaborateDemo, MemoryDemo).
 *
 * On mobile: falls back to standard stacked sections (no sticky).
 *
 * Three pillars:
 *   01. Import + AI Review — "Drop it in. Get it reviewed."
 *   02. Collaboration — "Loop in your team. Keep your strategy."
 *   03. Memory — "Remember everything. Negotiate smarter."
 *
 * DESIGN.md rules applied:
 * - H3: Lora 28px, tracking-[-0.01em]
 * - Bullet list: primary green dots
 * - Warm shadows ONLY (rgba 120,100,80)
 * - Spring easing: cubic-bezier(0.34, 1.56, 0.64, 1)
 * - Decelerate easing: cubic-bezier(0.16, 1, 0.3, 1)
 * - ScrollReveal for section header
 */

import { useEffect, useState, useCallback, useRef } from "react";
import { ScrollReveal } from "@/components/landing/ScrollReveal";

/* ── Section data ──────────────────────────────────────────────────────── */

interface PillarData {
  number: string;
  eyebrow: string;
  title: string;
  description: string;
  details: string[];
}

const PILLARS: PillarData[] = [
  {
    number: "01",
    eyebrow: "IMPORT + AI REVIEW",
    title: "Every clause reviewed before you finish your coffee",
    description:
      "Drop a .docx \u2014 formatting, tables, tracked changes come through intact. In 90 seconds, AI reviews clause by clause, anchored to the exact text. Not a disconnected list. Not generic red flags. Specific findings, in plain English, right where the text is.",
    details: [
      "Findings anchored to the exact clause \u2014 not a ChatGPT dump",
      "Plain English: \u2018This indemnity is weighted against you\u2019",
      "One-click: accept AI suggestion as a tracked redline",
      ".docx imports with full formatting \u2014 no copy-paste, no reformatting",
    ],
  },
  {
    number: "02",
    eyebrow: "COLLABORATE",
    title: "Your negotiation strategy stays yours",
    description:
      "Tag compliance on the AML clause. Tag legal on indemnity. They get notified, you get pinged when they\u2019re done. Internal comments are enforced at the server \u2014 your counterparty physically cannot see them. When you\u2019re ready, share a link. No more email attachments.",
    details: [
      "Internal comments: server-enforced, not a toggle someone can mis-click",
      "Tag anyone on any clause \u2014 they get notified on what matters to them",
      "Share with your counterparty via link \u2014 they redline in the same doc",
      "No download-upload-retag loop. One source of truth.",
    ],
  },
  {
    number: "03",
    eyebrow: "MEMORY",
    title: "Your next contract already knows your playbook",
    description:
      "\u2018How did we handle this last time?\u2019 Today, you go by memory. With Pact, every resolution \u2014 accepted, rejected, modified \u2014 becomes institutional knowledge. Catch silent deletions. See full clause history. Your playbook builds itself.",
    details: [
      "\u2018You rejected mutual indemnity 5\u00D7 in prior deals\u2019 \u2014 surfaced proactively",
      "Diff between versions: know exactly what changed each round",
      "Silent deletions caught \u2014 nothing slips through",
      "New teammates inherit the full negotiation context from day one",
    ],
  },
];

/* ── Main export ───────────────────────────────────────────────────────── */

export function NarrativeSections() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const panelRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Track which panel is most visible
  useEffect(() => {
    const panels = panelRefs.current.filter(Boolean) as HTMLDivElement[];
    if (panels.length === 0) return;

    const io = new IntersectionObserver(
      (entries) => {
        // Find the entry with highest intersection ratio
        let maxRatio = 0;
        let maxIndex = activeIndex;
        entries.forEach((entry) => {
          const idx = panels.indexOf(entry.target as HTMLDivElement);
          if (idx !== -1 && entry.intersectionRatio > maxRatio) {
            maxRatio = entry.intersectionRatio;
            maxIndex = idx;
          }
        });
        if (maxRatio > 0.3) {
          setActiveIndex(maxIndex);
        }
      },
      {
        threshold: [0, 0.3, 0.5, 0.7, 1],
        rootMargin: "-20% 0px -20% 0px",
      }
    );

    panels.forEach((p) => io.observe(p));
    return () => io.disconnect();
  }, [activeIndex]);

  return (
    <>
      {/* Section header */}
      <section id="how-it-works" className="bg-background px-6 pb-8 pt-[120px]">
        <ScrollReveal className="mx-auto max-w-6xl text-center">
          <p
            className="reveal-item mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary"
            style={{ animationDelay: "0ms" }}
          >
            How it works
          </p>
          <h2
            className="reveal-item mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground"
            style={{ animationDelay: "80ms" }}
          >
            From dread to done
          </h2>
          <p
            className="reveal-item mx-auto max-w-[520px] font-sans text-base leading-[1.7] text-muted-foreground"
            style={{ animationDelay: "160ms" }}
          >
            Drop a contract. Get it reviewed. Close the deal. Everything else
            is automated.
          </p>

          {/* Step indicators */}
          <div className="mt-8 flex items-center justify-center gap-10">
            {PILLARS.map((p, i) => (
              <button
                key={p.number}
                onClick={() => {
                  panelRefs.current[i]?.scrollIntoView({
                    behavior: "smooth",
                    block: "center",
                  });
                }}
                className="transition-all duration-300"
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: "13px",
                  letterSpacing: "0.1em",
                  color:
                    activeIndex === i
                      ? "var(--primary)"
                      : "var(--text-tertiary)",
                  fontWeight: activeIndex === i ? 600 : 400,
                }}
              >
                {p.number}
              </button>
            ))}
          </div>
        </ScrollReveal>
      </section>

      {/* ── Scrollytelling section ── */}
      {/* Desktop: sticky visual + scrolling text panels */}
      {/* Mobile: stacked sections */}
      <section ref={containerRef} className="bg-white">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col gap-16 md:flex-row md:gap-20">

            {/* Left: scrolling text panels */}
            <div className="md:w-[45%]">
              {PILLARS.map((pillar, index) => (
                <div
                  key={pillar.number}
                  ref={(el) => { panelRefs.current[index] = el; }}
                  className="py-[96px]"
                  style={{
                    // Add top border between panels
                    borderTop: index > 0 ? "1px solid rgba(214, 211, 209, 0.4)" : undefined,
                  }}
                >
                  <p className="mb-1 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
                    {pillar.eyebrow}
                  </p>
                  <p
                    className="mb-3 select-none font-serif text-7xl font-semibold leading-none text-foreground/[0.04]"
                    aria-hidden="true"
                  >
                    {pillar.number}
                  </p>
                  <h3 className="mb-5 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
                    {pillar.title}
                  </h3>
                  <p className="mb-6 font-sans text-base leading-[1.7] text-muted-foreground">
                    {pillar.description}
                  </p>
                  <ul className="space-y-3">
                    {pillar.details.map((d) => (
                      <li key={d} className="flex items-start gap-3">
                        <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" />
                        <span className="font-sans text-sm text-muted-foreground">
                          {d}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {/* Mobile-only: show demo inline */}
                  <div className="mt-8 md:hidden">
                    <DemoContainer activeIndex={index} forceIndex={index} />
                  </div>
                </div>
              ))}
            </div>

            {/* Right: sticky visual (desktop only) */}
            <div className="hidden md:block md:w-[55%]">
              <div className="sticky top-24" style={{ height: "calc(100vh - 120px)" }}>
                <div className="flex h-full items-center">
                  <DemoContainer activeIndex={activeIndex} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

/* ── Demo container with cross-fade ── */

function DemoContainer({
  activeIndex,
  forceIndex,
}: {
  activeIndex: number;
  forceIndex?: number;
}) {
  const idx = forceIndex ?? activeIndex;

  return (
    <div
      className="w-full overflow-hidden rounded-2xl border border-stone-200/50 bg-white transition-shadow duration-200"
      style={{
        boxShadow:
          "0 12px 40px rgba(120, 100, 80, 0.10), 0 2px 8px rgba(120, 100, 80, 0.06)",
      }}
    >
      {/* Cross-fade between demos */}
      <div className="relative">
        <div
          className="transition-opacity duration-500"
          style={{
            opacity: idx === 0 ? 1 : 0,
            pointerEvents: idx === 0 ? "auto" : "none",
            position: idx === 0 ? "relative" : "absolute",
            inset: idx === 0 ? undefined : 0,
            transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          <ReviewDemo />
        </div>
        <div
          className="transition-opacity duration-500"
          style={{
            opacity: idx === 1 ? 1 : 0,
            pointerEvents: idx === 1 ? "auto" : "none",
            position: idx === 1 ? "relative" : "absolute",
            inset: idx === 1 ? undefined : 0,
            transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          <CollaborateDemo />
        </div>
        <div
          className="transition-opacity duration-500"
          style={{
            opacity: idx === 2 ? 1 : 0,
            pointerEvents: idx === 2 ? "auto" : "none",
            position: idx === 2 ? "relative" : "absolute",
            inset: idx === 2 ? undefined : 0,
            transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        >
          <MemoryDemo />
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
 * ANIMATED MINI-DEMO: Pillar 1 — Import + AI Review
 * ══════════════════════════════════════════════════════════════════════ */

const REVIEW_STAGES = [
  "clause",
  "finding",
  "suggestion",
  "accept",
  "redline",
  "hold",
  "fade",
] as const;

type ReviewStage = (typeof REVIEW_STAGES)[number];

const REVIEW_DURATIONS: Record<ReviewStage, number> = {
  clause: 1200,
  finding: 1800,
  suggestion: 1600,
  accept: 1200,
  redline: 1800,
  hold: 1200,
  fade: 800,
};

function reviewReached(current: ReviewStage, target: ReviewStage): boolean {
  return REVIEW_STAGES.indexOf(current) >= REVIEW_STAGES.indexOf(target);
}

function ReviewDemo() {
  const [stage, setStage] = useState<ReviewStage>("clause");
  const [fading, setFading] = useState(false);

  const resetLoop = useCallback(() => {
    setFading(true);
    setTimeout(() => {
      setStage("clause");
      setFading(false);
    }, 700);
  }, []);

  useEffect(() => {
    if (stage === "fade") {
      resetLoop();
      return;
    }
    const idx = REVIEW_STAGES.indexOf(stage);
    const next = REVIEW_STAGES[idx + 1];
    if (!next) return;
    const t = setTimeout(() => setStage(next), REVIEW_DURATIONS[stage]);
    return () => clearTimeout(t);
  }, [stage, resetLoop]);

  const show = (target: ReviewStage) => reviewReached(stage, target) && !fading;
  const spring = "cubic-bezier(0.34, 1.56, 0.64, 1)";

  return (
    <div
      className={`p-6 transition-opacity duration-700 ${
        fading ? "opacity-0" : "opacity-100"
      }`}
      aria-hidden="true"
    >
      {/* Contract clause */}
      <div
        className="mb-4 rounded-lg border border-stone-200/60 bg-[var(--bg-paper)] p-4 transition-all duration-500"
        style={{
          opacity: show("clause") ? 1 : 0,
          transform: show("clause") ? "translateY(0)" : "translateY(8px)",
          transitionTimingFunction: spring,
        }}
      >
        <p
          className="mb-2 text-muted-foreground"
          style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "13px" }}
        >
          \u00A7 4.2
        </p>
        <p
          className="font-serif text-[11px] leading-[1.65] text-muted-foreground"
          style={{
            textDecoration: show("redline") ? "line-through" : "none",
            textDecorationColor: show("redline") ? "#991b1b" : undefined,
            color: show("redline") ? "#991b1b" : undefined,
          }}
        >
          Each party shall indemnify and hold harmless the other party from any
          claims, damages, losses, and expenses arising from its negligence or
          willful misconduct.
        </p>

        {/* New redline text */}
        <p
          className="mt-1 font-serif text-[11px] leading-[1.65] transition-all duration-500"
          style={{
            opacity: show("redline") ? 1 : 0,
            maxHeight: show("redline") ? "80px" : "0px",
            overflow: "hidden",
            color: "#166534",
          }}
        >
          Processor shall indemnify Client from third-party claims arising
          solely from Processor&apos;s material breach, subject to the cap in
          \u00A7 5.
        </p>
      </div>

      {/* AI Finding card */}
      <div
        className="mb-3 rounded-lg border border-stone-200/60 p-4 transition-all duration-500"
        style={{
          opacity: show("finding") ? 1 : 0,
          transform: show("finding") ? "translateX(0)" : "translateX(-16px)",
          transitionTimingFunction: spring,
          backgroundColor: "var(--bg-surface)",
        }}
      >
        <div className="mb-2 flex items-center gap-2">
          <span
            className="rounded-md px-2 py-0.5 font-sans text-[10px] font-medium"
            style={{ backgroundColor: "var(--color-lavender-light)", color: "#7C78B8" }}
          >
            AI Review
          </span>
          <span
            className="flex items-center gap-1.5 rounded-md px-2 py-0.5 font-sans text-[10px] font-semibold"
            style={{ backgroundColor: "var(--color-coral-light)", color: "#C4523C" }}
          >
            <span
              className="inline-block size-[6px] rounded-full"
              style={{ backgroundColor: "var(--color-coral)" }}
            />
            High Risk
          </span>
          <span
            className="ml-auto text-muted-foreground"
            style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "11px" }}
          >
            \u00A7 4.2
          </span>
        </div>
        <p className="font-sans text-sm leading-relaxed text-muted-foreground">
          This mutual indemnity clause is weighted against you. Your team
          rejected this form in{" "}
          <span className="font-semibold text-foreground">5 of 7</span> prior
          deals.
        </p>
      </div>

      {/* Suggestion card */}
      <div
        className="rounded-lg border border-stone-200/60 p-3 transition-all duration-500"
        style={{
          opacity: show("suggestion") ? 1 : 0,
          transform: show("suggestion") ? "translateY(0)" : "translateY(8px)",
          transitionTimingFunction: spring,
          backgroundColor: "var(--bg-surface)",
        }}
      >
        <p className="mb-2 font-sans text-xs leading-relaxed text-muted-foreground">
          <span className="font-semibold text-primary">&#10022; Suggestion</span>{" "}
          \u2014 Replace mutual indemnity with limited-form language. Cap at 12
          months of fees.
        </p>
        <button
          className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-sans text-[10px] font-medium transition-all duration-300"
          style={{
            backgroundColor: show("accept") ? "#dcfce7" : "var(--primary)",
            color: show("accept") ? "#166534" : "#FFFFFF",
            border: show("accept") ? "1px solid #bbf7d0" : "1px solid transparent",
            transitionTimingFunction: spring,
          }}
        >
          {show("accept") ? (
            <>
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                <path
                  d="M2 5L4.5 7.5L8 3"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              Added as redline
            </>
          ) : (
            "Accept as redline"
          )}
        </button>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
 * ANIMATED MINI-DEMO: Pillar 2 — Collaboration
 * ══════════════════════════════════════════════════════════════════════ */

const COLLAB_STAGES = [
  "idle",
  "internal",
  "external",
  "counterparty",
  "hold",
  "fade",
] as const;

type CollabStage = (typeof COLLAB_STAGES)[number];

const COLLAB_DURATIONS: Record<CollabStage, number> = {
  idle: 400,
  internal: 1400,
  external: 1400,
  counterparty: 2200,
  hold: 1000,
  fade: 700,
};

function collabReached(current: CollabStage, target: CollabStage): boolean {
  return COLLAB_STAGES.indexOf(current) >= COLLAB_STAGES.indexOf(target);
}

function CollaborateDemo() {
  const [stage, setStage] = useState<CollabStage>("idle");
  const [fading, setFading] = useState(false);

  const resetLoop = useCallback(() => {
    setFading(true);
    setTimeout(() => {
      setStage("idle");
      setFading(false);
    }, 600);
  }, []);

  useEffect(() => {
    if (stage === "fade") {
      resetLoop();
      return;
    }
    const idx = COLLAB_STAGES.indexOf(stage);
    const next = COLLAB_STAGES[idx + 1];
    if (!next) return;
    const t = setTimeout(() => setStage(next), COLLAB_DURATIONS[stage]);
    return () => clearTimeout(t);
  }, [stage, resetLoop]);

  const show = (target: CollabStage) => collabReached(stage, target) && !fading;
  const spring = "cubic-bezier(0.34, 1.56, 0.64, 1)";

  return (
    <div
      className={`bg-[var(--bg-paper)] p-6 transition-opacity duration-700 ${
        fading ? "opacity-0" : "opacity-100"
      }`}
      aria-hidden="true"
    >
      <p
        className="mb-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground"
        style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "11px", letterSpacing: "0.08em" }}
      >
        \u00A7 4. Indemnification
      </p>

      {/* Internal comment */}
      <div
        className="mb-3 rounded-lg border border-blue-100 bg-blue-50 p-4 transition-all duration-500"
        style={{
          opacity: show("internal") ? 1 : 0,
          transform: show("internal") ? "translateY(0) scale(1)" : "translateY(12px) scale(0.97)",
          transitionTimingFunction: spring,
        }}
      >
        <div className="mb-2 flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-blue-500" />
          <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-blue-600">
            Internal
          </span>
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            className="ml-auto text-blue-400"
          >
            <rect x="2" y="4.5" width="6" height="4" rx="1" stroke="currentColor" strokeWidth="1" />
            <path d="M3.5 4.5V3C3.5 1.9 4.2 1 5 1C5.8 1 6.5 1.9 6.5 3V4.5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
          </svg>
        </div>
        <p className="font-sans text-sm text-muted-foreground">
          &ldquo;Do NOT accept mutual form \u2014 compliance said hard no.&rdquo;
        </p>
        <p className="mt-1.5 font-sans text-xs text-muted-foreground">
          Sarah K. &middot; Legal
        </p>
      </div>

      {/* External comment */}
      <div
        className="mb-4 rounded-lg border border-amber-100 bg-amber-50 p-4 transition-all duration-500"
        style={{
          opacity: show("external") ? 1 : 0,
          transform: show("external") ? "translateY(0) scale(1)" : "translateY(12px) scale(0.97)",
          transitionTimingFunction: spring,
        }}
      >
        <div className="mb-2 flex items-center gap-2">
          <span className="size-1.5 rounded-full bg-amber-500" />
          <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-amber-600">
            External
          </span>
        </div>
        <p className="font-sans text-sm text-muted-foreground">
          &ldquo;Can we align on limited-form indemnity?&rdquo;
        </p>
        <p className="mt-1.5 font-sans text-xs text-muted-foreground">
          J. Park &middot; ACME Legal
        </p>
      </div>

      {/* Counterparty view */}
      <div
        className="rounded-lg border border-stone-200/60 bg-white p-4 transition-all duration-500"
        style={{
          opacity: show("counterparty") ? 1 : 0,
          transform: show("counterparty") ? "translateY(0)" : "translateY(8px)",
          transitionTimingFunction: spring,
        }}
      >
        <div className="mb-2 flex items-center gap-1.5">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M6 1.5C3.5 1.5 1.5 3 1.5 5C1.5 6 2 6.8 2.8 7.3L2.5 10.5L5 8.5C5.3 8.5 5.7 8.5 6 8.5C8.5 8.5 10.5 7 10.5 5C10.5 3 8.5 1.5 6 1.5Z"
              stroke="currentColor"
              strokeWidth="1"
              strokeLinecap="round"
              className="text-muted-foreground"
            />
          </svg>
          <span className="font-sans text-[10px] font-semibold text-foreground">
            Counterparty view
          </span>
        </div>

        <div className="mb-2 rounded-md border border-amber-100 bg-amber-50/50 px-3 py-2">
          <p className="font-sans text-[10px] text-muted-foreground">
            &ldquo;Can we align on limited-form indemnity?&rdquo;
          </p>
        </div>

        <p className="font-sans text-xs text-muted-foreground">
          Internal discussion is physically absent \u2014 not hidden,{" "}
          <span className="font-semibold text-foreground">absent</span>.
        </p>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
 * ANIMATED MINI-DEMO: Pillar 3 — Memory
 * ══════════════════════════════════════════════════════════════════════ */

const MEMORY_STAGES = [
  "idle",
  "header",
  "stat-0",
  "stat-1",
  "stat-2",
  "stat-3",
  "suggest",
  "hold",
  "fade",
] as const;

type MemoryStage = (typeof MEMORY_STAGES)[number];

const MEMORY_DURATIONS: Record<MemoryStage, number> = {
  idle: 300,
  header: 600,
  "stat-0": 500,
  "stat-1": 500,
  "stat-2": 500,
  "stat-3": 500,
  suggest: 2200,
  hold: 1200,
  fade: 700,
};

function memoryReached(current: MemoryStage, target: MemoryStage): boolean {
  return MEMORY_STAGES.indexOf(current) >= MEMORY_STAGES.indexOf(target);
}

const MEMORY_STATS = [
  { label: "Times negotiated", value: "7 contracts", mono: "7" },
  { label: "Rejected", value: "5\u00D7 mutual form", mono: "5\u00D7" },
  { label: "Accepted", value: "2\u00D7 modified limited", mono: "2\u00D7" },
  { label: "Most recent", value: "ACME Payments, Feb 2026", mono: null },
];

function MemoryDemo() {
  const [stage, setStage] = useState<MemoryStage>("idle");
  const [fading, setFading] = useState(false);

  const resetLoop = useCallback(() => {
    setFading(true);
    setTimeout(() => {
      setStage("idle");
      setFading(false);
    }, 600);
  }, []);

  useEffect(() => {
    if (stage === "fade") {
      resetLoop();
      return;
    }
    const idx = MEMORY_STAGES.indexOf(stage);
    const next = MEMORY_STAGES[idx + 1];
    if (!next) return;
    const t = setTimeout(() => setStage(next), MEMORY_DURATIONS[stage]);
    return () => clearTimeout(t);
  }, [stage, resetLoop]);

  const show = (target: MemoryStage) => memoryReached(stage, target) && !fading;
  const spring = "cubic-bezier(0.34, 1.56, 0.64, 1)";

  return (
    <div
      className={`p-6 transition-opacity duration-700 ${
        fading ? "opacity-0" : "opacity-100"
      }`}
      aria-hidden="true"
    >
      {/* Header with AI badge */}
      <div
        className="mb-4 flex items-center gap-2.5 transition-all duration-500"
        style={{
          opacity: show("header") ? 1 : 0,
          transform: show("header") ? "translateY(0)" : "translateY(8px)",
          transitionTimingFunction: spring,
        }}
      >
        <span
          className="rounded-md px-2 py-0.5 font-sans text-[10px] font-medium"
          style={{ backgroundColor: "var(--color-lavender-light)", color: "#7C78B8" }}
        >
          AI
        </span>
        <span className="font-sans text-sm font-semibold text-foreground">
          Negotiation Memory
        </span>
      </div>

      {/* Clause name */}
      <p
        className="mb-4 font-sans text-sm font-semibold text-foreground transition-all duration-500"
        style={{
          opacity: show("header") ? 1 : 0,
          transitionTimingFunction: spring,
        }}
      >
        \u00A7 4. Indemnification \u2014 Mutual Form
      </p>

      {/* Stats — staggered reveal */}
      <div className="mb-4 space-y-2">
        {MEMORY_STATS.map((stat, i) => {
          const stageKey = `stat-${i}` as MemoryStage;
          return (
            <div
              key={stat.label}
              className="flex items-center justify-between transition-all"
              style={{
                opacity: show(stageKey) ? 1 : 0,
                transform: show(stageKey) ? "translateX(0)" : "translateX(-8px)",
                transitionTimingFunction: spring,
                transitionDuration: "400ms",
              }}
            >
              <span className="font-sans text-xs text-muted-foreground">
                {stat.label}
              </span>
              <span className="font-sans text-xs font-semibold text-foreground">
                {stat.mono ? (
                  <>
                    <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "13px" }}>
                      {stat.mono}
                    </span>{" "}
                    {stat.value.replace(stat.mono, "").trim()}
                  </>
                ) : (
                  stat.value
                )}
              </span>
            </div>
          );
        })}
      </div>

      {/* AI suggestion */}
      <div
        className="rounded-lg border border-stone-200/60 p-3 transition-all duration-500"
        style={{
          opacity: show("suggest") ? 1 : 0,
          transform: show("suggest") ? "translateY(0)" : "translateY(8px)",
          transitionTimingFunction: spring,
          backgroundColor: "var(--bg-surface)",
        }}
      >
        <p className="font-sans text-xs leading-relaxed text-muted-foreground">
          <span className="font-semibold text-primary">&#10022;</span>{" "}
          Use limited-form language. Your team has converged on this position
          across{" "}
          <span
            className="font-semibold text-foreground"
            style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "13px" }}
          >
            5
          </span>{" "}
          fintech processor agreements.
        </p>
      </div>
    </div>
  );
}
