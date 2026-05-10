/**
 * ThreeBeatSection — "Today / This week / Over time" three-card teaser.
 *
 * Cards anchor to the FeatureDeepDives rows below (#beat-today, etc.) so
 * "Learn more →" deep-links into the right deep-dive.
 *
 * DESIGN.md alignment:
 * - bg-paper section, py-[120px], max-w-6xl container
 * - Header centered (max-w-3xl), eyebrow + H2
 * - Feature card pattern: left-only 3px border, no other borders, bg-surface
 *   Each card uses a different brand-token border color (primary / sage / gold).
 *   Hover lifts shadow-warm-sm (200ms ease-out) — flat at rest.
 * - Mono label up top (fixed values), Lora 28px H3, Inter 14px body, ghost link.
 * - Cards stagger in via the existing reveal-item pattern.
 */

import { ScrollReveal } from "@/components/landing/ScrollReveal";

interface Beat {
  /** Fixed mono label — never localized, never copy-edited. */
  label: "TODAY" | "THIS WEEK" | "OVER TIME";
  /** Anchor target on the page (matches the deep-dive row id). */
  href: string;
  /** CSS color for the left accent border. */
  accent: string;
  title: string;
  body: string;
}

const BEATS: Beat[] = [
  {
    label: "TODAY",
    href: "#beat-today",
    accent: "var(--primary)",
    title: "Read the 20% that matters",
    body: "Pact reads the contract and surfaces the clauses worth your attention. Suggest redlines inline, in plain English.",
  },
  {
    label: "THIS WEEK",
    href: "#beat-this-week",
    accent: "var(--color-sage)",
    title: "One contract, the whole team",
    body: "Tag teammates on specific clauses. Share with the counterparty by link. Comments stay separate from theirs, by default.",
  },
  {
    label: "OVER TIME",
    href: "#beat-over-time",
    accent: "var(--color-gold)",
    title: "Your team’s negotiation memory",
    body: "Every accepted redline, rejected ask, and resolved comment becomes context for the next contract. New teammates inherit it on day one.",
  },
];

export function ThreeBeatSection() {
  return (
    <section
      id="what-you-get"
      className="px-6 py-[120px]"
      style={{ backgroundColor: "var(--bg-paper)" }}
    >
      <ScrollReveal className="mx-auto max-w-6xl">
        {/* ── Header ── */}
        <div
          className="reveal-item mx-auto mb-16 max-w-3xl text-center"
          style={{ animationDelay: "0ms" }}
        >
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            What you get
          </p>
          <h2
            className="font-serif text-4xl font-semibold leading-[1.15] tracking-[-0.015em]"
            style={{ color: "var(--text-primary)" }}
          >
            Faster reviews today. Better ones over time.
          </h2>
        </div>

        {/* ── Three-card grid ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 auto-rows-fr">
          {BEATS.map((beat, i) => (
            <article
              key={beat.label}
              className="reveal-item group relative flex h-full flex-col rounded-xl p-6 border-l-[3px] transition-shadow duration-200 ease-out hover:shadow-[var(--shadow-warm-sm)]"
              style={{
                animationDelay: `${100 + i * 90}ms`,
                backgroundColor: "var(--bg-surface)",
                borderLeftColor: beat.accent,
              }}
            >
              <p
                className="font-mono text-[13px] tracking-[0.05em]"
                style={{ color: "var(--primary)" }}
              >
                {beat.label}
              </p>

              <h3
                className="font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] mt-3"
                style={{ color: "var(--text-primary)" }}
              >
                {beat.title}
              </h3>

              <p
                className="font-sans text-sm leading-[1.7] mt-3"
                style={{ color: "var(--text-secondary)" }}
              >
                {beat.body}
              </p>

              {/* Ghost link — pushes to bottom for visual rhythm across uneven body lengths */}
              <a
                href={beat.href}
                className="mt-auto pt-4 inline-flex items-center gap-1 font-sans text-[13px] text-[var(--text-tertiary)] transition-colors duration-150 ease-out hover:text-foreground"
              >
                Learn more →
              </a>
            </article>
          ))}
        </div>
      </ScrollReveal>
    </section>
  );
}
