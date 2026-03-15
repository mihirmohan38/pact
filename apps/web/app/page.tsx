/**
 * Landing page — root route, publicly accessible.
 *
 * Always visible regardless of auth state. Authenticated users can browse
 * the landing page; clicking "Sign in" will redirect to the dashboard.
 *
 * Copy strategy: Lead with emotional pain (dread), show social proof,
 * diagnose the problem (the cycle), demonstrate the solution (3 pillars),
 * make personas feel seen, handle objections (FAQ), convert (CTA).
 *
 * Section flow:
 *   LandingNav    — sticky nav with sign-in + CTA
 *   HeroSection   — pain-first hero with demo + aurora gradient
 *   LogoBand      — social proof marquee + quote
 *   PainSection   — "The Old Way / The Pact Way" contrast
 *   NarrativeSections — 3 pillars (Import+AI, Collaborate, Memory)
 *   PersonaSections   — compact persona strip with glow cards
 *   FAQSection    — 7 questions (accordion)
 *   CTASection    — green full-bleed CTA
 *   LandingFooter — three-column footer
 *
 * Personality layer:
 *   - Paper grain SVG texture overlay (6% opacity, full viewport)
 *   - Aurora gradient mesh behind hero (warm, professional tones)
 *   - Ink drop effect on click (forest green, 40px, 300ms fade)
 */

"use client";

import { useCallback } from "react";
import { LandingNav } from "@/components/landing/LandingNav";
import { HeroSection } from "@/components/landing/HeroSection";
import { LogoBand } from "@/components/landing/LogoBand";
import { PainSection } from "@/components/landing/PainSection";
import { NarrativeSections } from "@/components/landing/NarrativeSections";
import { PersonaSections } from "@/components/landing/PersonaSections";
import { FAQSection } from "@/components/landing/FAQSection";
import { CTASection } from "@/components/landing/CTASection";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { AuroraBackground } from "@/components/landing/AuroraBackground";

/** Paper grain SVG noise — 6% opacity for subtle texture */
const PAPER_GRAIN_SVG = `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/></filter><rect width='300' height='300' filter='url(%23n)' opacity='0.06'/></svg>")`;

export default function HomePage() {
  /** Ink drop — forest green circle expands + fades on click */
  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    // Skip clicks on interactive elements
    const target = e.target as HTMLElement;
    if (
      target.closest("a") ||
      target.closest("button") ||
      target.closest("input") ||
      target.closest("textarea") ||
      target.closest("select") ||
      target.closest("[role='button']")
    ) {
      return;
    }

    const dot = document.createElement("div");
    dot.style.cssText = `
      position: fixed;
      left: ${e.clientX}px;
      top: ${e.clientY}px;
      width: 0;
      height: 0;
      border-radius: 50%;
      background: var(--primary);
      opacity: 0.25;
      pointer-events: none;
      z-index: 9999;
      transform: translate(-50%, -50%);
      transition: width 300ms ease-out, height 300ms ease-out, opacity 300ms ease-out;
    `;
    document.body.appendChild(dot);

    // Force reflow before triggering transition
    dot.getBoundingClientRect();
    dot.style.width = "40px";
    dot.style.height = "40px";
    dot.style.opacity = "0";

    setTimeout(() => dot.remove(), 300);
  }, []);

  return (
    <div className="relative min-h-screen bg-background" onClick={handleClick}>
      {/* Paper grain texture — fixed overlay across entire page */}
      <div
        className="pointer-events-none fixed inset-0 z-10"
        style={{ backgroundImage: PAPER_GRAIN_SVG }}
        aria-hidden="true"
      />

      {/* Aurora gradient mesh — hero atmospheric depth */}
      <AuroraBackground />

      <LandingNav />
      <main>
        <HeroSection />
        <LogoBand />
        <PainSection />
        <NarrativeSections />
        <PersonaSections />
        <FAQSection />
        <CTASection />
      </main>
      <LandingFooter />
    </div>
  );
}
