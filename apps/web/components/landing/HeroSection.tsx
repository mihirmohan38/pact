/**
 * HeroSection — above-the-fold section.
 *
 * DESIGN.md rules applied:
 * - H1: Lora 72px, leading-[1.05], tracking-[-0.025em]
 * - Body: Inter 16px, text-muted-foreground, max-w-[480px]
 * - Left-aligned text (never centered on desktop)
 * - Right column: prominent product mockup with subtle perspective tilt
 * - One eyebrow pill only
 * - No feature pills below the form (they wrapped and looked broken)
 * - No green tint backgrounds
 *
 * Animations:
 * - Left column: staggered fade-in-up (CSS @keyframes, fires on page load)
 * - Right column: matching fade-in-up, slightly delayed
 * - Mockup: subtle perspective tilt for depth (perspective + rotateY)
 */

import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { EditorMockup } from "@/components/landing/EditorMockup";

export function HeroSection() {
  return (
    <section id="waitlist" className="px-6 pb-20 pt-24 md:pt-32">
      <div className="mx-auto max-w-6xl">
        <div className="grid items-center gap-16 lg:grid-cols-[45fr_55fr]">

          {/* ── Left: copy + form ── */}
          <div>
            {/* Eyebrow — one only */}
            <div
              className="animate-fade-in-up mb-8 inline-flex items-center gap-2 rounded-full border border-border bg-white px-3.5 py-1.5"
              style={{ animationDelay: "0ms" }}
            >
              <span className="size-1.5 rounded-full bg-primary" />
              <span className="font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-foreground">
                Private early access
              </span>
            </div>

            {/* Headline */}
            <h1
              className="animate-fade-in-up mb-6 font-serif text-6xl font-semibold leading-[1.05] tracking-[-0.025em] text-foreground lg:text-7xl"
              style={{ animationDelay: "80ms" }}
            >
              Contract negotiation
              <br />
              <em className="text-primary not-italic">that learns</em> as
              <br />
              you work.
            </h1>

            {/* Sub-headline */}
            <p
              className="animate-fade-in-up mb-10 max-w-[440px] font-sans text-base leading-[1.7] text-muted-foreground"
              style={{ animationDelay: "160ms" }}
            >
              One document. Every perspective. AI that remembers what you
              agreed in every deal you&apos;ve ever closed.
            </p>

            {/* Waitlist form + trust line — animated as one unit */}
            <div
              className="animate-fade-in-up"
              style={{ animationDelay: "240ms" }}
            >
              <WaitlistForm />
              <p className="mt-4 font-sans text-xs text-foreground/30">
                No credit card required · Built for in-house legal teams
              </p>
            </div>
          </div>

          {/* ── Right: product mockup — perspective tilt for depth ── */}
          <div
            className="animate-fade-in-up hidden lg:block"
            style={{ animationDelay: "180ms" }}
          >
            {/* Subtle 3D tilt: makes the mockup feel like a floating screenshot */}
            <div
              style={{
                transform: "perspective(1200px) rotateY(-3deg) rotateX(1deg)",
                transformOrigin: "center center",
              }}
            >
              <EditorMockup />
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
