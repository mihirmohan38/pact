/**
 * HowItWorksSection — three-step narrative.
 *
 * DESIGN.md rules applied:
 * - bg-background (warm paper) section
 * - Step numbers: Lora, very large, text-foreground/10 — structural only
 * - No connector lines between steps (looks cheap — removed)
 * - Three columns on desktop, stacked on mobile
 * - Text: two levels only (foreground for title, muted-foreground for description)
 */

const STEPS: { step: string; title: string; description: string }[] = [
  {
    step: "01",
    title: "Import your contract",
    description:
      "Drop any .docx file into Pact. It's parsed into a live, structured document in seconds. Your team can collaborate from day one — no configuration required.",
  },
  {
    step: "02",
    title: "Review, redline, and discuss",
    description:
      "Leave internal comments your counterparty can never see. Propose redlines with full attribution. Everything within the same document — no downloads, no version drift.",
  },
  {
    step: "03",
    title: "Share, decide, and let AI learn",
    description:
      "Send a controlled link with exactly the permissions you choose. Every redline you accept or reject becomes a structured negotiation record — automatically.",
  },
];

export function HowItWorksSection() {
  return (
    <section id="how-it-works" className="bg-background py-[120px] px-6">
      <div className="mx-auto max-w-6xl">

        {/* Header */}
        <div className="mb-24 text-center">
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            How it works
          </p>
          <h2 className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            From import to institutional memory
          </h2>
          <p className="mx-auto max-w-[480px] font-sans text-base leading-[1.7] text-muted-foreground">
            Three steps. No training required. No workflow changes until you&apos;re ready.
          </p>
        </div>

        {/* Steps — floated on background, no cards */}
        <div className="grid gap-16 md:grid-cols-3">
          {STEPS.map((s) => (
            <div key={s.step}>
              <p className="mb-6 font-serif text-[80px] font-semibold leading-none text-foreground/[0.06]">
                {s.step}
              </p>
              <h3 className="mb-4 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
                {s.title}
              </h3>
              <p className="font-sans text-sm leading-relaxed text-muted-foreground">
                {s.description}
              </p>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}
