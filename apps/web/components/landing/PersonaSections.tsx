"use client";

/**
 * PersonaSections — compact two-column persona strip with cursor-glow cards.
 *
 * DESIGN.md rules applied:
 * - Feature card: left border accent (3px), bg-white, rounded-2xl, p-8
 * - GlowCard: cursor-following radial gradient (personality colors)
 * - Warm shadows (rgba 120,100,80), hover lifts shadow
 * - H2: Lora 48px, tracking-[-0.02em]
 * - Eyebrow: 11px uppercase tracking-[0.1em] text-primary
 * - Bullet list: primary green dots (consistent)
 * - py-[96px], max-w-6xl centered
 * - ScrollReveal with stagger
 */

import { ScrollReveal } from "@/components/landing/ScrollReveal";
import { GlowCard } from "@/components/landing/GlowCard";

/* ── Persona data ──────────────────────────────────────────────────────── */

interface PersonaCardData {
  id: string;
  label: string;
  borderColor: string;
  iconColor: string;
  glowColor: string;
  icon: React.ReactNode;
  title: string;
  bullets: string[];
}

const PERSONAS: PersonaCardData[] = [
  {
    id: "for-legal",
    label: "For in-house legal",
    borderColor: "#1B4332",
    iconColor: "#1B4332",
    glowColor: "var(--color-sage)",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3L2 8L12 13L22 8L12 3Z" />
        <path d="M12 13V21" />
        <path d="M4 10V16L12 21L20 16V10" />
      </svg>
    ),
    title: "Your team of 2 reviews for the whole company",
    bullets: [
      "AI does first-pass review against your standards",
      "Every resolution becomes institutional memory",
      "Compliance, KYC, privacy auto-looped on relevant clauses",
    ],
  },
  {
    id: "for-teams",
    label: "For commercial & BD teams",
    borderColor: "#E8725C",
    iconColor: "#E8725C",
    glowColor: "var(--color-coral)",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 11C7 11 8.5 13 12 13C15.5 13 17 11 17 11" />
        <path d="M3 11L7 7M7 7L11 3M7 7V11" />
        <path d="M21 11L17 7M17 7L13 3M17 7V11" />
        <path d="M7 11C7 11 7 17 12 21C17 17 17 11 17 11" />
      </svg>
    ),
    title: "You don\u2019t speak legalese. You don\u2019t have to.",
    bullets: [
      "Plain English for every clause, every time",
      "AI flags what matters: pricing risk, data obligations, termination traps",
      "Know where your contract stands — who\u2019s blocking, what\u2019s left",
    ],
  },
];

/* ── Main export ───────────────────────────────────────────────────────── */

export function PersonaSections() {
  return (
    <section className="bg-background px-6 py-[96px]">
      <ScrollReveal className="mx-auto max-w-6xl">
        {/* Section header */}
        <div className="mb-16 text-center">
          <p
            className="reveal-item mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary"
            style={{ animationDelay: "0ms" }}
          >
            Built for
          </p>
          <h2
            className="reveal-item font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground"
            style={{ animationDelay: "80ms" }}
          >
            Whether you speak legalese or not
          </h2>
        </div>

        {/* Two persona cards side by side */}
        <div className="grid gap-8 md:grid-cols-2">
          {PERSONAS.map((persona, i) => (
            <GlowCard
              key={persona.id}
              glowColor={persona.glowColor}
              className="reveal-item rounded-2xl border border-stone-200/50 bg-white p-8 transition-all duration-200"
              style={{
                animationDelay: `${160 + i * 120}ms`,
                borderLeftWidth: "3px",
                borderLeftColor: persona.borderColor,
                boxShadow: "0 1px 3px rgba(120, 100, 80, 0.08)",
              }}
            >
              <div
                id={persona.id}
                onMouseEnter={(e) => {
                  const card = e.currentTarget.closest(".rounded-2xl") as HTMLElement;
                  if (card) card.style.boxShadow = "0 8px 24px rgba(120, 100, 80, 0.12)";
                }}
                onMouseLeave={(e) => {
                  const card = e.currentTarget.closest(".rounded-2xl") as HTMLElement;
                  if (card) card.style.boxShadow = "0 1px 3px rgba(120, 100, 80, 0.08)";
                }}
              >
                {/* Icon + label */}
                <div className="mb-4 flex items-center gap-3">
                  <span style={{ color: persona.iconColor }}>
                    {persona.icon}
                  </span>
                  <p className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
                    {persona.label}
                  </p>
                </div>

                {/* Title */}
                <p className="mb-4 font-sans text-base font-semibold text-foreground">
                  {persona.title}
                </p>

                {/* Bullets */}
                <ul className="space-y-3">
                  {persona.bullets.map((bullet) => (
                    <li key={bullet} className="flex items-start gap-3">
                      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" />
                      <span className="font-sans text-sm text-muted-foreground">
                        {bullet}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </GlowCard>
          ))}
        </div>
      </ScrollReveal>
    </section>
  );
}
