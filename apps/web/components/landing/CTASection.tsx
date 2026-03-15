"use client";

/**
 * CTASection — bottom-of-page green CTA with spring micro-interactions.
 *
 * Motion enhancements:
 * - CTA button: gradient shift on hover, scale-down (0.97) on press with
 *   spring bounce-back, arrow slides right on hover
 * - Section rises with spring overshoot when scrolled into view
 * - Value stack items stagger in
 *
 * DESIGN.md rules applied:
 * - bg-primary full-bleed section (the ONE allowed green section per page)
 * - H2: Lora text-4xl, cream/white text
 * - Eyebrow: 11px uppercase, white at 60% opacity
 * - Body: Inter 16px, white at 70% opacity
 * - CTA warm glow shadow: rgba(255,255,255,0.15)
 * - 120px gradient transition at top edge
 * - Paper grain texture (5% opacity)
 */

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { WaitlistForm } from "@/components/landing/WaitlistForm";
import { ScrollReveal } from "@/components/landing/ScrollReveal";

const VALUE_STACK = [
  "AI contract review",
  "Internal comments",
  "Tracked redlines",
  "Counterparty sharing",
  "Negotiation memory",
];

export function CTASection() {
  return (
    <section className="relative overflow-hidden bg-primary px-6 py-[120px]">
      {/* Gradient transition edge — smooth transition from previous section */}
      <div
        className="pointer-events-none absolute -top-[120px] left-0 right-0 h-[120px]"
        aria-hidden="true"
        style={{
          background: "linear-gradient(to bottom, transparent 0%, var(--primary) 100%)",
        }}
      />

      {/* Paper grain texture */}
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        <filter id="cta-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.65" numOctaves="3" stitchTiles="stitch" />
        </filter>
        <rect width="100%" height="100%" filter="url(#cta-grain)" opacity="0.05" fill="white" />
      </svg>

      {/* Radial glow — larger and warmer */}
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
        style={{
          background:
            "radial-gradient(ellipse 80% 60% at 50% 40%, rgba(255,255,255,0.08) 0%, transparent 70%)",
        }}
      />

      <ScrollReveal className="relative mx-auto max-w-2xl text-center">
        <p
          className="reveal-item mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-white/60"
          style={{ animationDelay: "0ms" }}
        >
          Start free today
        </p>

        <h2
          className="reveal-spring mb-6 font-serif text-4xl font-semibold leading-[1.15] tracking-[-0.015em] text-white"
          style={{ animationDelay: "100ms" }}
        >
          Your next contract is waiting.
          <br />
          Don&apos;t dread it.
        </h2>

        <p
          className="reveal-item mb-10 font-sans text-base leading-[1.7] text-white/70"
          style={{ animationDelay: "200ms" }}
        >
          Drop it into Pact. Every clause reviewed, every risk flagged, your
          whole team aligned — in the time it takes to finish your coffee.
          Free while we build in public.
        </p>

        {/* Primary CTA — spring micro-interactions */}
        <div
          className="reveal-spring mb-8 flex justify-center"
          style={{ animationDelay: "300ms" }}
        >
          <Button
            asChild
            className="group h-14 rounded-xl bg-white px-8 font-sans text-base font-medium text-primary transition-all duration-150 hover:scale-[1.02] hover:bg-white/95 hover:shadow-xl active:scale-[0.97]"
            style={{
              boxShadow: "0 8px 24px rgba(255, 255, 255, 0.15)",
              transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
            }}
          >
            <Link href="/login">
              Review your first contract
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                className="ml-2 transition-transform duration-200 ease-out group-hover:translate-x-1"
                aria-hidden="true"
              >
                <path
                  d="M3 8H13M13 8L9 4M13 8L9 12"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
          </Button>
        </div>

        {/* Value stack — staggered reveal */}
        <div className="mb-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          {VALUE_STACK.map((label, i) => (
            <span
              key={label}
              className="reveal-item flex items-center gap-2 font-sans text-sm text-white/60"
              style={{ animationDelay: `${400 + i * 60}ms` }}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                aria-hidden="true"
                className="text-white/60"
              >
                <path
                  d="M2.5 6L5 8.5L9.5 3.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              {label}
            </span>
          ))}
        </div>

        {/* Waitlist fallback */}
        <div
          className="reveal-item border-t border-white/20 pt-8"
          style={{ animationDelay: "700ms" }}
        >
          <p className="mb-4 font-sans text-sm text-white/50">
            Not ready? Join the waitlist.
          </p>
          <div className="flex justify-center">
            <WaitlistForm />
          </div>
          {/* Personality moment — Lora italic, not Caveat */}
          <p className="mt-6 font-serif text-sm italic text-white/30">
            Your contracts are waiting.
          </p>
        </div>
      </ScrollReveal>
    </section>
  );
}
