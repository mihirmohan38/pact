/**
 * TestimonialsSection — stub quotes from in-house legal personas.
 *
 * DESIGN.md rules applied:
 * - bg-white section (alternating)
 * - Full-width quotes — no bordered cards
 * - Quote mark: Lora serif, text-foreground/10 — large structural element only
 * - Text: text-foreground (quote body), text-muted-foreground (attribution)
 * - Three-column grid on desktop, stacked on mobile
 * - No avatar images (no assets needed), just initial circles
 */

const TESTIMONIALS = [
  {
    quote:
      "We used to manually audit Google Docs before every send — checking for internal comments that might slip through. Pact made that a completely solved problem.",
    name: "Sarah Chen",
    title: "Head of Legal",
    company: "Series B fintech",
    initial: "S",
  },
  {
    quote:
      "The AI flagged that we'd rejected that exact indemnity clause in three prior partner deals. We used to have to remember that ourselves — and usually we didn't.",
    name: "Marcus Williams",
    title: "VP Legal Operations",
    company: "Growth-stage SaaS",
    initial: "M",
  },
  {
    quote:
      "First CLM that actually fits a two-person legal team. Every other tool assumed we had a dedicated ops person to configure it. Pact just works from day one.",
    name: "Priya Nair",
    title: "General Counsel",
    company: "Series A marketplace",
    initial: "P",
  },
];

export function TestimonialsSection() {
  return (
    <section className="bg-white py-[120px] px-6">
      <div className="mx-auto max-w-6xl">

        {/* Header */}
        <div className="mb-20 text-center">
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            What teams say
          </p>
          <h2 className="font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            Built for the people who live in contracts
          </h2>
        </div>

        {/* Three-column quotes — no card borders */}
        <div className="grid gap-12 md:grid-cols-3">
          {TESTIMONIALS.map((t) => (
            <div key={t.name} className="flex flex-col">
              {/* Large quote mark */}
              <span className="mb-4 font-serif text-6xl leading-none text-foreground/10">
                &ldquo;
              </span>

              {/* Quote */}
              <p className="flex-1 font-sans text-base leading-[1.7] text-foreground">
                {t.quote}
              </p>

              {/* Attribution */}
              <div className="mt-8 flex items-center gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-background font-sans text-sm font-semibold text-foreground border border-border">
                  {t.initial}
                </div>
                <div>
                  <p className="font-sans text-sm font-semibold text-foreground">
                    {t.name}
                  </p>
                  <p className="font-sans text-xs text-muted-foreground">
                    {t.title} · {t.company}
                  </p>
                </div>
              </div>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
