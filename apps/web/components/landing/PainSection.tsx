/**
 * PainSection — "The Old Way / The Pact Way" contrast section.
 *
 * Varied entrance animations:
 * - "The Old Way" steps slide in from the left (monotony of the experience)
 * - "The Pact Way" glassmorphic card rises with spring overshoot (energy)
 * - Pull quote fades in with scale
 *
 * DESIGN.md rules applied:
 * - bg-white section, py-[120px]
 * - Eyebrow: 11px uppercase tracking, primary green
 * - H2: Lora 48px centered
 * - Glassmorphic card: bg-white/60, backdrop-blur-[12px], border-white/40
 * - Pull quote: Lora 22px italic, coral left border (3px)
 * - Numbers in JetBrains Mono for data weight
 * - Warm shadows only (anti-pattern #1)
 */

import { ScrollReveal } from "@/components/landing/ScrollReveal";

/** The five painful steps — clean copy, no icons needed */
const OLD_WAY_STEPS = [
  "Contract arrives in your inbox. It sits there for days.",
  "You dump it into ChatGPT. Generic list you can\u2019t map back.",
  "You tag Legal, Compliance, KYC, Privacy. Nobody responds.",
  "Counterparty sends back a new version. Re-upload. Re-tag. Re-explain.",
  "Repeat. Every deal. Every quarter.",
];

/** The Pact way — three metrics that create instant contrast */
const PACT_METRICS = [
  { value: "90s", label: "average review time" },
  { value: "12", label: "contract types supported" },
  { value: "1", label: "source of truth" },
];

export function PainSection() {
  return (
    <section id="problem" className="bg-white px-6 py-[120px]">
      <ScrollReveal className="mx-auto max-w-6xl">
        {/* ── Header ── */}
        <div
          className="reveal-item mx-auto mb-16 max-w-3xl text-center"
          style={{ animationDelay: "0ms" }}
        >
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            The Problem
          </p>
          <h2
            className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em]"
            style={{ color: "var(--text-primary)" }}
          >
            You&rsquo;ve been here before
          </h2>
          <p
            className="mx-auto max-w-[520px] font-sans text-base leading-[1.7]"
            style={{ color: "var(--text-secondary)" }}
          >
            Every deal has the same loop. You know how it goes &mdash;
            you&rsquo;ve lived it dozens of times.
          </p>
        </div>

        {/* ── The Old Way — slides in from left ── */}
        <div className="mx-auto max-w-3xl">
          <div
            className="reveal-slide-left mb-6"
            style={{ animationDelay: "80ms" }}
          >
            <p
              className="font-sans text-[11px] font-medium uppercase tracking-[0.1em]"
              style={{ color: "var(--text-tertiary)" }}
            >
              The old way
            </p>
          </div>

          <div className="mb-16 space-y-5">
            {OLD_WAY_STEPS.map((step, i) => (
              <div
                key={i}
                className="reveal-slide-left flex items-baseline gap-4"
                style={{ animationDelay: `${160 + i * 80}ms` }}
              >
                <span
                  className="flex-shrink-0 text-lg tabular-nums"
                  style={{
                    fontFamily: "JetBrains Mono, monospace",
                    color: "var(--text-tertiary)",
                  }}
                >
                  {i + 1}.
                </span>
                <p
                  className="font-sans text-base leading-[1.7]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {step}
                </p>
              </div>
            ))}
          </div>

          {/* ── The Pact Way — rises with spring overshoot ── */}
          <div
            className="reveal-spring mb-6"
            style={{ animationDelay: `${160 + 5 * 80}ms` }}
          >
            <p className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
              The Pact way
            </p>
          </div>

          <div
            className="reveal-spring rounded-2xl border p-8 md:p-10"
            style={{
              animationDelay: `${160 + 6 * 80}ms`,
              background: "rgba(255, 255, 255, 0.6)",
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
              borderColor: "rgba(255, 255, 255, 0.4)",
              boxShadow:
                "0 8px 30px rgba(120, 100, 80, 0.10), 0 1px 3px rgba(120, 100, 80, 0.06)",
            }}
          >
            {/* Metrics row */}
            <div className="mb-8 grid grid-cols-3 gap-6 text-center md:gap-8">
              {PACT_METRICS.map((metric) => (
                <div key={metric.label}>
                  <p
                    className="mb-1.5 text-4xl font-bold tracking-tight md:text-5xl"
                    style={{
                      fontFamily: "JetBrains Mono, monospace",
                      color: "var(--text-primary)",
                    }}
                  >
                    {metric.value}
                  </p>
                  <p
                    className="font-sans text-xs leading-relaxed md:text-sm"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    {metric.label}
                  </p>
                </div>
              ))}
            </div>

            {/* Tagline */}
            <p
              className="text-center font-serif text-lg italic leading-[1.6] md:text-xl"
              style={{ color: "var(--text-secondary)" }}
            >
              Drop your contract. Get every clause reviewed. Close the deal.
            </p>
          </div>
        </div>

        {/* ── Pull quote — scales in ── */}
        <div
          className="reveal-scale mx-auto mt-20 max-w-2xl"
          style={{ animationDelay: `${160 + 7 * 80}ms` }}
        >
          <blockquote
            className="border-l-[3px] py-1 pl-6"
            style={{ borderColor: "var(--color-coral)" }}
          >
            <p
              className="font-serif text-[22px] font-normal italic leading-[1.5]"
              style={{ color: "var(--text-secondary)" }}
            >
              &ldquo;I never want to do contracts. It&rsquo;s like cleaning
              your room except you also need to call pest control.&rdquo;
            </p>
            <footer
              className="mt-3 font-sans text-xs leading-relaxed"
              style={{ color: "var(--text-tertiary)" }}
            >
              &mdash; Partnerships BD, listed fintech
            </footer>
          </blockquote>
        </div>

        {/* ── Transition ── */}
        <div
          className="reveal-item mx-auto mt-16 max-w-2xl text-center"
          style={{ animationDelay: `${160 + 8 * 80}ms` }}
        >
          <p
            className="font-sans text-base font-medium leading-[1.7]"
            style={{ color: "var(--text-secondary)" }}
          >
            What if you could break the cycle?
          </p>
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            className="mx-auto mt-4 animate-bounce"
            aria-hidden="true"
            style={{
              animationDuration: "2s",
              color: "var(--text-tertiary)",
            }}
          >
            <path
              d="M4 6l4 4 4-4"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </ScrollReveal>
    </section>
  );
}
