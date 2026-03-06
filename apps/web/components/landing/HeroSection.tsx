/**
 * HeroSection — demo-first hero.
 *
 * DESIGN.md rules applied:
 * - H1: Lora 72px, leading-[1.05], tracking-[-0.025em]
 * - Body: Inter 16px, text-muted-foreground
 * - Centered headline above full-width animated editor demo
 * - One eyebrow pill only
 * - Financial services messaging
 *
 * The animated HeroDemo is the centerpiece — headline is concise
 * and gets out of the way fast.
 */

import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { HeroDemo } from "@/components/landing/HeroDemo";

export function HeroSection() {
  return (
    <section id="waitlist" className="px-6 pb-12 pt-24 md:pt-32">
      <div className="mx-auto max-w-6xl">

        {/* Headline + CTA — centered, concise */}
        <div className="mx-auto mb-14 max-w-3xl text-center">
          {/* Eyebrow */}
          <div
            className="animate-fade-in-up mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-white px-3.5 py-1.5"
            style={{ animationDelay: "0ms" }}
          >
            <span className="size-1.5 rounded-full bg-primary" />
            <span className="font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-foreground">
              Built for fintech legal teams
            </span>
          </div>

          {/* H1 */}
          <h1
            className="animate-fade-in-up mb-6 font-serif text-5xl font-semibold leading-[1.05] tracking-[-0.025em] text-foreground md:text-7xl"
            style={{ animationDelay: "80ms" }}
          >
            Your next deal already
            <br className="hidden md:block" />
            {" "}knows{" "}
            <em className="text-primary not-italic">your last one.</em>
          </h1>

          {/* Sub-headline */}
          <p
            className="animate-fade-in-up mx-auto mb-10 max-w-[520px] font-sans text-base leading-[1.7] text-muted-foreground"
            style={{ animationDelay: "160ms" }}
          >
            Import your MSA. Pact reads every clause, flags regulatory risk,
            loops in the right people — and remembers what worked across every
            deal your team has ever closed.
          </p>

          {/* CTA */}
          <div
            className="animate-fade-in-up mx-auto flex max-w-md flex-col items-center gap-3"
            style={{ animationDelay: "240ms" }}
          >
            <WaitlistForm />
            <p className="font-sans text-xs text-foreground/30">
              No credit card required · Private early access
            </p>
          </div>
        </div>

        {/* Animated product demo — the hero */}
        <div
          className="animate-fade-in-up"
          style={{ animationDelay: "400ms" }}
        >
          <div
            className="mx-auto max-w-5xl"
            style={{
              transform: "perspective(2000px) rotateX(2deg)",
              transformOrigin: "center top",
            }}
          >
            <HeroDemo />
          </div>
        </div>

        {/* Scroll indicator */}
        <div className="mt-12 flex justify-center">
          <a
            href="#features"
            className="animate-fade-in flex flex-col items-center gap-1 font-sans text-xs text-muted-foreground transition-colors hover:text-foreground"
            style={{ animationDelay: "3500ms" }}
          >
            <span>See how it works</span>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="animate-bounce" style={{ animationDuration: "2s" }}>
              <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </a>
        </div>

      </div>
    </section>
  );
}
