/**
 * LogoBand — "Trusted by" strip with real company logos.
 *
 * DESIGN.md rules applied:
 * - bg-white section (alternating from bg-background hero)
 * - Company names as clean text wordmarks (replace with SVGs when available)
 * - text-foreground/25 — intentionally light, not competing with content
 * - No cards, no borders on individual logos
 * - Minimal vertical padding — trust signal, not a full section
 */

const COMPANIES = [
  { name: "Wise", weight: "font-bold" as const },
  { name: "Revolut", weight: "font-bold" as const },
  { name: "Coinbase", weight: "font-semibold" as const },
  { name: "Cash App", weight: "font-bold" as const },
  { name: "HQ", weight: "font-black" as const },
  { name: "Fazz Financial", weight: "font-semibold" as const },
];

export function LogoBand() {
  return (
    <section className="border-y border-border bg-white px-6 py-10">
      <div className="mx-auto max-w-6xl">
        <p className="mb-6 text-center font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          Trusted by legal teams at
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-12 gap-y-4">
          {COMPANIES.map((co) => (
            <span
              key={co.name}
              className={`font-sans text-lg tracking-tight text-foreground/25 ${co.weight}`}
            >
              {co.name}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
