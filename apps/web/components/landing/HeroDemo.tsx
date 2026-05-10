"use client";

/**
 * HeroDemo — looping animated product demo for the hero section.
 *
 * Stage-based state machine that loops through a full product story:
 *
 *   1. EMPTY      — Empty drop zone: "Drop contract here"
 *   2. DROP       — File icon drops in from above, "Importing..."
 *   3. PARSED     — Document + AI sidebar appear together
 *   4. FLAG       — AI highlights § 2 (auto-renewal), flags renewal-window risk, suggests Maya
 *   5. ACCEPT_TAG — Cursor accepts → Maya auto-looped in confirmation
 *   6. SCROLL     — Document scrolls to § 4 Indemnification
 *   7. INDEM_FLAG — AI: "This indemnity is weighted against you"
 *   8. SUGGEST    — AI suggests replacement language
 *   9. ACCEPT_RED — Cursor accepts → redline appears (old struck, new green)
 *  10. PING       — "Send to counterparty for review" notification
 *  11. HOLD       — Hold final state
 *  12. FADE       — Fade out, reset, loop
 *
 * All transitions use CSS transitions (opacity/transform). The JS timer
 * only advances the stage index — no JS-driven animation frames.
 *
 * Note: stage names ("aml-flag", "accept-tag") were kept as-is to avoid
 * touching every show()/slideIn() reference. Visible copy and personas
 * are pure BD content.
 */

import { useEffect, useState, useCallback } from "react";

const STAGES = [
  "empty",       // empty drop zone visible
  "drop",        // file drops in with animation
  "parsed",      // document appears — AI sidebar appears simultaneously
  "aml-flag",    // AI flags § 2 renewal window, highlights it, suggests Maya
  "accept-tag",  // Maya auto-looped in
  "scroll",      // document scrolls to § 4
  "indem-flag",  // AI: indemnity weighted against you
  "suggest",     // AI suggests replacement
  "accept-red",  // redline appears
  "ping",        // send to counterparty
  "hold",        // hold final state
  "fade",        // fade out, loop
] as const;

type Stage = (typeof STAGES)[number];

const DURATIONS: Record<Stage, number> = {
  empty: 600,
  drop: 1200,
  parsed: 1600,        // doc appears, AI sidebar slides in — short pause before first flag
  "aml-flag": 2500,
  "accept-tag": 2000,
  scroll: 1200,
  "indem-flag": 2500,
  suggest: 2200,
  "accept-red": 2200,
  ping: 2500,
  hold: 1800,
  fade: 1200,
};

/** Returns true if the current stage is at or past the given stage. */
function reached(current: Stage, target: Stage): boolean {
  return STAGES.indexOf(current) >= STAGES.indexOf(target);
}

export function HeroDemo() {
  const [stage, setStage] = useState<Stage>("empty");
  const [fading, setFading] = useState(false);

  const resetLoop = useCallback(() => {
    setFading(true);
    setTimeout(() => {
      setStage("empty");
      setFading(false);
    }, 800);
  }, []);

  useEffect(() => {
    const duration = DURATIONS[stage];

    if (stage === "fade") {
      resetLoop();
      return;
    }

    const idx = STAGES.indexOf(stage);
    const next = STAGES[idx + 1];
    if (!next) return;

    const t = setTimeout(() => setStage(next), duration);
    return () => clearTimeout(t);
  }, [stage, resetLoop]);

  const show = (target: Stage) => reached(stage, target) && !fading;
  const t = "transition-all duration-500 ease-out";
  const fadeIn = (target: Stage) =>
    `${t} ${show(target) ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"}`;
  const slideIn = (target: Stage) =>
    `${t} ${show(target) ? "opacity-100 translate-x-0" : "opacity-0 translate-x-3"}`;

  // Document scroll offset — shifts content up when we reach the indemnity clause
  const scrolled = reached(stage, "scroll") && !fading;

  return (
    <div
      className={`w-full overflow-hidden rounded-xl border border-border bg-white shadow-2xl transition-opacity duration-700 ${fading ? "opacity-0" : "opacity-100"}`}
      aria-hidden="true"
    >
      {/* ── Browser chrome ──────────────────────────────────────────────── */}
      <div className="flex h-10 items-center gap-2 border-b border-border bg-[oklch(0.97_0_0)] px-4">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <div className="ml-3 flex h-5 flex-1 max-w-xs items-center justify-center rounded border border-border/60 bg-white px-3">
          <span className="font-sans text-[10px] text-muted-foreground">
            app.pact.legal / contracts / msa-northwind
          </span>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <span className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${show("parsed") ? "bg-green-400" : show("drop") ? "bg-amber-400" : "bg-border"}`} />
          <span className="font-sans text-[10px] text-muted-foreground">
            {show("parsed") ? "Live" : show("drop") ? "Importing..." : "Ready"}
          </span>
        </div>
      </div>

      {/* ── Toolbar — clean icon row, no pseudo-text labels ─────────────── */}
      <div className={`flex h-8 items-center gap-1 border-b border-border bg-[oklch(0.98_0_0)] px-2 ${fadeIn("parsed")}`}>
        {/* Bold / Italic / Underline — small svg-ish glyph blocks (no text labels) */}
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground"
            aria-hidden="true"
          >
            <span className="block h-2.5 w-2.5 rounded-sm bg-current opacity-30" />
          </span>
        ))}
        <div className="mx-2 h-4 w-px bg-border" />
        {/* Heading toggle — generic stripe */}
        <span className="flex h-6 w-8 items-center justify-center rounded" aria-hidden="true">
          <span className="block h-0.5 w-4 rounded-sm bg-muted-foreground/40" />
        </span>
        <div className="ml-auto flex items-center gap-2">
          {/* Share / ping button — only visible signal in the toolbar */}
          <span className={`flex h-5 items-center rounded-sm border px-2 font-sans text-[10px] font-medium transition-all duration-500 ${
            show("ping")
              ? "border-primary bg-primary text-white scale-105"
              : "border-border bg-white text-primary"
          }`}>
            {show("ping") ? "Sent" : "Share"}
          </span>
        </div>
      </div>

      {/* ── Main body ───────────────────────────────────────────────────── */}
      <div className="flex" style={{ minHeight: 370 }}>

        {/* ── Document area ──────────────────────────────────────────── */}
        <div className="flex-1 overflow-hidden relative">

          {/* Drop zone — drag-and-drop animation */}
          <div className={`absolute inset-0 flex items-center justify-center p-8 ${t} ${
            !show("parsed") ? "opacity-100" : "opacity-0 pointer-events-none"
          }`}>
            <div className="w-full max-w-[280px] text-center">
              {/* Drop zone border */}
              <div className={`mx-auto mb-4 flex h-24 w-full items-center justify-center rounded-xl border-2 border-dashed transition-all duration-300 ${
                show("drop") ? "border-primary bg-primary/5" : "border-border bg-background"
              }`}>
                {/* File icon — drops in from above */}
                <div className={`flex flex-col items-center gap-2 transition-all duration-500 ${
                  show("drop")
                    ? "opacity-100 translate-y-0 scale-100"
                    : "opacity-0 -translate-y-6 scale-90"
                }`}>
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-white shadow-sm">
                    <span className="font-sans text-[8px] font-bold text-blue-600">.docx</span>
                  </div>
                  <p className="font-sans text-[11px] font-medium text-foreground">
                    MSA_Northwind_v3.docx
                  </p>
                </div>
                {/* Upload icon — visible before drop */}
                <div className={`flex flex-col items-center gap-1.5 transition-all duration-300 ${
                  !show("drop") ? "opacity-40" : "opacity-0 absolute"
                }`}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="text-muted-foreground">
                    <path d="M12 16V8M12 8L9 11M12 8L15 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M20 16.7V17.8C20 18.9 19.1 19.8 18 19.8H6C4.9 19.8 4 18.9 4 17.8V16.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  <span className="font-sans text-[10px] text-muted-foreground">Drop contract here</span>
                </div>
              </div>
              {/* Importing indicator — only shows briefly after drop */}
              <p className={`font-sans text-[10px] text-muted-foreground transition-opacity duration-300 ${
                show("drop") ? "opacity-100" : "opacity-0"
              }`}>
                Importing 6 sections, 2 tables, 14 defined terms...
              </p>
            </div>
          </div>

          {/* Document content — slides up on scroll stage */}
          <div
            className={`px-8 py-6 transition-transform duration-700 ease-out ${
              show("parsed") ? "opacity-100" : "opacity-0"
            }`}
            style={{ transform: scrolled ? "translateY(-155px)" : "translateY(0)" }}
          >
            {/* Doc header */}
            <div className={`mb-4 border-b border-border pb-3 ${fadeIn("parsed")}`}>
              <p className="mb-0.5 font-sans text-[9px] uppercase tracking-widest text-muted-foreground">
                Master Services Agreement · Northwind ↔ Pact Inc
              </p>
              <p className="font-sans text-[10px] text-foreground/30">
                Last edited by Sarah K. · just now
              </p>
            </div>

            {/* § 2 — Term & Auto-Renewal — highlights when AI flags it */}
            <div className={`mb-4 rounded-sm py-2 pl-3 pr-2 transition-all duration-500 ${fadeIn("parsed")} ${
              show("aml-flag") && !show("scroll")
                ? "border-l-2 border-amber-400 bg-amber-50/60"
                : ""
            }`}>
              <p className="mb-1.5 font-serif text-[11px] font-semibold text-foreground">
                § 2. Term and Auto-Renewal
              </p>
              <p className="font-serif text-[10.5px] leading-[1.65] text-muted-foreground">
                This Agreement shall continue for an initial term of two (2) years,
                renewing automatically for successive one-year periods unless either
                Party provides written notice of non-renewal at least ninety (90) days
                prior to the expiration of the then-current term.
              </p>
            </div>

            {/* § 3 — Fees */}
            <div className={`mb-4 ${fadeIn("parsed")}`}>
              <p className="mb-1.5 font-serif text-[11px] font-semibold text-foreground">
                § 3. Fees and Payment
              </p>
              <p className="font-serif text-[10.5px] leading-[1.65] text-muted-foreground">
                Customer shall pay all undisputed invoices within thirty (30) days
                of receipt. Late payments accrue interest at one-and-a-half percent
                (1.5%) per month.
              </p>
            </div>

            {/* § 4 — Indemnification (the clause AI will flag) */}
            <div className={`mb-4 rounded-sm py-2 pl-3 pr-2 transition-all duration-500 ${
              show("indem-flag")
                ? "border-l-2 border-amber-400 bg-amber-50/60"
                : ""
            }`}>
              <p className="mb-1.5 font-serif text-[11px] font-semibold text-foreground">
                § 4. Indemnification
              </p>

              {/* Original text — gets strikethrough on accept-red */}
              <p className={`font-serif text-[10.5px] leading-[1.65] transition-all duration-500 ${
                show("accept-red")
                  ? "text-red-500/80 line-through decoration-red-400"
                  : "text-muted-foreground"
              }`}>
                Each party shall indemnify and hold harmless the other party
                from any claims, damages, losses, and expenses arising from
                its negligence or willful misconduct.
              </p>

              {/* Replacement text — fades in on accept-red */}
              <p className={`mt-1 font-serif text-[10.5px] leading-[1.65] text-green-700 ${t} ${
                show("accept-red") ? "opacity-100 max-h-20" : "opacity-0 max-h-0 overflow-hidden"
              }`}>
                Processor shall indemnify Client from third-party claims arising
                solely from Processor&apos;s material breach of this Agreement,
                subject to the liability cap in § 5.
                <span className="animate-cursor-blink ml-px inline-block h-[0.85em] w-px translate-y-[1px] bg-green-600 align-middle" />
              </p>
            </div>

            {/* § 5 — faded */}
            <div className={`mb-4 ${fadeIn("parsed")}`}>
              <p className="mb-1 font-serif text-[11px] font-semibold text-muted-foreground">
                § 5. Limitation of Liability
              </p>
              <p className="font-serif text-[10.5px] leading-[1.65] text-foreground/30">
                In no event shall either party be liable for indirect, incidental,
                special, or consequential damages…
              </p>
            </div>

            {/* § 6 — faded */}
            <div className={`${fadeIn("parsed")}`}>
              <p className="mb-1 font-serif text-[11px] font-semibold text-muted-foreground">
                § 6. Term and Termination
              </p>
              <p className="font-serif text-[10.5px] leading-[1.65] text-foreground/30">
                This Agreement shall commence on the Effective Date and continue
                for an initial term of twenty-four (24) months…
              </p>
            </div>
          </div>
        </div>

        {/* ── AI Sidebar ────────────────────────────────────────────────── */}
        <div className={`hidden w-[215px] shrink-0 border-l border-border bg-[oklch(0.97_0.004_85)] px-3.5 py-4 md:block ${fadeIn("parsed")}`}>

          {/* Stage: Auto-renewal flag — needs Legal review */}
          <div className={`mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 ${slideIn("aml-flag")}`}>
            <div className="mb-1.5 flex items-center gap-1.5">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-500 font-sans text-[7px] font-bold text-white">
                !
              </span>
              <span className="font-sans text-[9px] font-semibold text-amber-800">
                Renewal window flagged
              </span>
            </div>
            <p className="mb-2 font-sans text-[9px] leading-[1.45] text-muted-foreground">
              § 2 auto-renews with a 90-day notice. Most BD deals use 30 or 60 — worth a Legal review.
            </p>

            {/* Accept button — gets "clicked" */}
            <button className={`flex w-full items-center justify-center gap-1.5 rounded-md px-2 py-1.5 font-sans text-[9px] font-medium transition-all duration-300 ${
              show("accept-tag")
                ? "bg-green-100 text-green-700 border border-green-200"
                : "bg-primary text-white"
            }`}>
              {show("accept-tag") ? (
                <>
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path d="M2 5L4.5 7.5L8 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  Maya looped in
                </>
              ) : (
                "Loop in Maya Patel"
              )}
            </button>
          </div>

          {/* Maya confirmation card */}
          <div className={`mb-3 rounded-lg border border-border bg-white p-2.5 shadow-sm ${slideIn("accept-tag")}`}>
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-500 font-sans text-[8px] font-bold text-white">
                M
              </span>
              <div>
                <p className="font-sans text-[9px] font-medium text-foreground">Maya Patel</p>
                <p className="font-sans text-[8px] text-muted-foreground">Legal · Notified just now</p>
              </div>
            </div>
          </div>

          {/* Stage: Indemnity analysis */}
          <div className={`mb-3 rounded-lg border border-border bg-white p-3 shadow-sm ${slideIn("indem-flag")}`}>
            <div className="mb-2 flex items-center gap-1.5">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary font-sans text-[7px] font-bold text-white">
                AI
              </span>
              <span className="font-sans text-[10px] font-semibold text-foreground">
                § 4 Analysis
              </span>
            </div>
            <div className="mb-2 flex items-center gap-1.5">
              <span className="rounded bg-red-100 px-1.5 py-0.5 font-sans text-[8px] font-semibold text-red-700">
                Against you
              </span>
            </div>
            <p className="font-sans text-[9px] leading-[1.5] text-muted-foreground">
              Mutual indemnity benefits counterparty. Your team rejected this form{" "}
              <span className="font-semibold text-foreground">5×</span> in prior deals.
            </p>
          </div>

          {/* Stage: AI suggestion */}
          <div className={`mb-3 rounded-lg border border-border bg-background p-2.5 ${slideIn("suggest")}`}>
            <p className="mb-2 font-sans text-[9px] leading-[1.45] text-muted-foreground">
              <span className="font-semibold text-primary">✦ Suggestion</span> — Replace with
              limited-form: Processor indemnifies Client only for material breach.
            </p>
            <button className={`flex w-full items-center justify-center gap-1 rounded-md px-2 py-1.5 font-sans text-[9px] font-medium transition-all duration-300 ${
              show("accept-red")
                ? "bg-green-100 text-green-700 border border-green-200"
                : "bg-primary text-white"
            }`}>
              {show("accept-red") ? (
                <>
                  <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                    <path d="M2 5L4.5 7.5L8 3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  </svg>
                  Added as redline
                </>
              ) : (
                "Accept as redline"
              )}
            </button>
          </div>

          {/* Stage: Ping counterparty */}
          <div className={`rounded-lg border border-primary/30 bg-primary/5 p-2.5 ${slideIn("ping")}`}>
            <div className="flex items-center gap-2">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none" className="text-primary shrink-0">
                <path d="M12.5 1.5L6 8M12.5 1.5L8.5 12.5L6 8M12.5 1.5L1.5 5.5L6 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <div>
                <p className="font-sans text-[9px] font-semibold text-foreground">
                  Sent to Northwind
                </p>
                <p className="font-sans text-[8px] text-muted-foreground">
                  j.park@northwind.com · Redline access
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
