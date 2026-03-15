/**
 * HeroSection — premium two-column hero with word-by-word text reveal.
 *
 * DESIGN.md rules applied:
 * - Two-column layout: 45% text / 55% demo
 * - Left-aligned on desktop (never centered — anti-pattern #5)
 * - H1: Lora, fluid sizing via clamp(), leading-[1.05], tracking-[-0.03em]
 * - Body: Inter 18px, text-secondary, narrow max-w for premium feel
 * - Warm layered shadows on demo (never gray — anti-pattern #1)
 * - Slight 3D perspective tilt on demo, straightens on hover
 * - Word-by-word text reveal with blur dissolve (motion-driven)
 * - Mobile: stack vertically, text first
 *
 * Copy strategy: Lead with the emotional pain ("dread") from user interviews.
 * Resolve with concrete outcome (90 seconds, every clause reviewed).
 */

"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { HeroDemo } from "@/components/landing/HeroDemo";
import { TextReveal } from "@/components/landing/TextReveal";
import { useRef, useState, useEffect } from "react";

export function HeroSection() {
  const bodyRef = useRef<HTMLParagraphElement>(null);
  const ctaRef = useRef<HTMLDivElement>(null);
  const trustRef = useRef<HTMLParagraphElement>(null);
  const demoRef = useRef<HTMLDivElement>(null);

  // Stagger visibility after headline animation completes
  const [showBody, setShowBody] = useState(false);
  const [showCta, setShowCta] = useState(false);
  const [showTrust, setShowTrust] = useState(false);
  const [showDemo, setShowDemo] = useState(false);

  useEffect(() => {
    // Headline has ~6 words * 60ms stagger + 600ms duration = ~960ms
    // Start body after headline is mostly revealed
    const t1 = setTimeout(() => setShowBody(true), 700);
    const t2 = setTimeout(() => setShowCta(true), 950);
    const t3 = setTimeout(() => setShowTrust(true), 1100);
    const t4 = setTimeout(() => setShowDemo(true), 800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, []);

  return (
    <section className="px-6 pb-16 pt-24 md:pt-32">
      <div className="mx-auto max-w-6xl">
        {/* Two-column grid: text left (45%), demo right (55%) */}
        <div className="grid items-center gap-12 md:grid-cols-[45fr_55fr] md:gap-20">

          {/* ── Left column: text content ── */}
          <div>
            {/* Eyebrow — green dot + clean text, no pill border */}
            <div
              className="mb-6 inline-flex items-center gap-2.5"
              style={{
                opacity: 0,
                animation: "fade-in-up 0.65s cubic-bezier(0.16, 1, 0.3, 1) 0.1s both",
              }}
            >
              <span
                className="inline-block size-2 rounded-full"
                style={{ backgroundColor: "var(--primary)" }}
                aria-hidden="true"
              />
              <span className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
                Contract Intelligence
              </span>
            </div>

            {/* H1 — word-by-word reveal with blur dissolve */}
            <div className="mb-6">
              <TextReveal
                text="Stop dreading"
                as="h1"
                className="font-serif font-bold leading-[1.05] tracking-[-0.03em]"
                style={{
                  fontSize: "clamp(3rem, 5vw, 4.5rem)",
                  color: "var(--text-primary)",
                }}
                staggerDelay={80}
              />
              <TextReveal
                text="contract review"
                as="h1"
                className="font-serif font-bold leading-[1.05] tracking-[-0.03em] text-primary"
                style={{
                  fontSize: "clamp(3rem, 5vw, 4.5rem)",
                }}
                staggerDelay={80}
              />
            </div>

            {/* Body — fades in after headline */}
            <p
              ref={bodyRef}
              className="mb-10 max-w-[440px] font-sans text-lg leading-[1.7] transition-all duration-700"
              style={{
                color: "var(--text-secondary)",
                opacity: showBody ? 1 : 0,
                transform: showBody ? "translateY(0)" : "translateY(12px)",
                filter: showBody ? "blur(0px)" : "blur(2px)",
                transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
              }}
            >
              Drop your contract. In 90 seconds, every clause is reviewed,
              every risk is flagged, and your team knows exactly what to do.
              No legalese decoder ring required.
            </p>

            {/* CTAs — slide in with spring */}
            <div
              ref={ctaRef}
              className="flex flex-wrap items-center gap-4 transition-all duration-600"
              style={{
                opacity: showCta ? 1 : 0,
                transform: showCta ? "translateY(0)" : "translateY(16px)",
                transitionTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
                transitionDuration: "700ms",
              }}
            >
              <Button
                asChild
                className="group hero-cta-primary h-12 rounded-xl bg-primary px-6 font-sans text-base font-medium text-primary-foreground transition-all duration-150 ease-out hover:bg-primary-hover hover:shadow-lg active:scale-[0.97]"
                style={{
                  boxShadow: "0 4px 14px rgba(27,67,50,0.12)",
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

              <a
                href="#how-it-works"
                className="group inline-flex items-center gap-1.5 font-sans text-sm transition-colors duration-150 ease-out hover:text-foreground"
                style={{ color: "var(--text-tertiary)" }}
              >
                See how it works
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 14 14"
                  fill="none"
                  className="transition-transform duration-300 ease-out group-hover:translate-y-0.5"
                  aria-hidden="true"
                >
                  <path
                    d="M3 5.5l4 4 4-4"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            </div>

            {/* Trust line */}
            <p
              ref={trustRef}
              className="mt-5 font-sans text-xs transition-all duration-600"
              style={{
                color: "var(--text-tertiary)",
                opacity: showTrust ? 1 : 0,
                transform: showTrust ? "translateY(0)" : "translateY(8px)",
                transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
                transitionDuration: "600ms",
              }}
            >
              Free while we build · No credit card · 2 minutes to set up
            </p>
          </div>

          {/* ── Right column: product demo ── */}
          <div
            ref={demoRef}
            className="relative transition-all duration-800"
            style={{
              opacity: showDemo ? 1 : 0,
              transform: showDemo
                ? "translateY(0) scale(1)"
                : "translateY(20px) scale(0.98)",
              transitionTimingFunction: "cubic-bezier(0.16, 1, 0.3, 1)",
              transitionDuration: "800ms",
            }}
          >
            {/* Atmospheric sage gradient behind demo */}
            <div
              className="pointer-events-none absolute -right-12 -top-12 size-[300px] rounded-full opacity-[0.15] blur-[80px]"
              style={{ background: "var(--color-sage)" }}
              aria-hidden="true"
            />

            {/* Demo container with warm layered shadows + 3D tilt */}
            <div
              className="hero-demo-container relative overflow-hidden rounded-2xl border transition-transform duration-500"
              style={{
                borderColor: "rgba(214, 211, 209, 0.6)",
                boxShadow:
                  "0 20px 60px rgba(120, 100, 80, 0.15), 0 4px 12px rgba(120, 100, 80, 0.08)",
                transform: "perspective(2000px) rotateX(2deg)",
                transformOrigin: "center top",
              }}
            >
              {/* Shimmer sweep on load */}
              <div
                className="pointer-events-none absolute inset-0 z-20"
                aria-hidden="true"
                style={{
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background:
                      "linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.4) 50%, transparent 60%)",
                    animation: "shimmer-sweep 2s ease-out 1.5s 1 both",
                  }}
                />
              </div>
              <HeroDemo />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
