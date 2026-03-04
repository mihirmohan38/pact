/**
 * StatsSection — three metrics on the single full-bleed green background.
 *
 * DESIGN.md rules applied:
 * - This IS the one allowed full-bleed primary (green) section per page
 * - Numbers: Lora 72px italic — the brand serif doing the design work
 * - Labels: Inter 11px uppercase tracking-[0.1em]
 * - Body: Inter 14px, text-primary-foreground/60 — two levels only
 * - No decorative elements — whitespace and type only
 */

const STATS = [
  {
    value: "3×",
    label: "Faster redline cycles",
    description:
      "Teams close negotiations in days, not weeks, when everyone works in one canonical document.",
  },
  {
    value: "Zero",
    label: "Internal comment leaks",
    description:
      "Visibility scoping enforced at the API layer — not a UI toggle. Internal notes never reach counterparties.",
  },
  {
    value: "100%",
    label: "Negotiation history retained",
    description:
      "Every resolved redline is stored as a structured record, searchable across all future contracts.",
  },
];

export function StatsSection() {
  return (
    <section className="bg-primary py-[120px] px-6">
      <div className="mx-auto max-w-6xl">
        <div className="grid gap-16 sm:grid-cols-3">
          {STATS.map((stat) => (
            <div key={stat.label} className="text-center">
              <p className="mb-3 font-serif text-7xl font-semibold italic leading-none text-primary-foreground">
                {stat.value}
              </p>
              <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary-foreground/50">
                {stat.label}
              </p>
              <p className="mx-auto max-w-[240px] font-sans text-sm leading-relaxed text-primary-foreground/50">
                {stat.description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
