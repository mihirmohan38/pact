/**
 * LogoBand — "Trusted by teams at" strip with CSS marquee animation.
 *
 * DESIGN.md rules applied:
 * - bg-white section (alternating from bg-background hero)
 * - Company names: font-sans, text-sm, text-foreground/25 — intentionally light
 * - No card borders, no shadow
 * - Eyebrow: text-[11px] uppercase tracking-[0.1em] text-muted-foreground
 * - Marquee: CSS-only, 40s loop — no JS, no dependencies
 */

const COMPANIES = [
  "Horizon Legal",
  "Carta",
  "Brex",
  "Mercury",
  "Deel",
  "Ramp",
];

export function LogoBand() {
  return (
    <section className="border-y border-border bg-white py-10 overflow-hidden">
      <div className="mx-auto max-w-6xl px-6">
        <p className="mb-8 text-center font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          Trusted by in-house legal teams at
        </p>
      </div>

      {/* CSS marquee — single div with doubled content, translateX(-50%) loops seamlessly */}
      <div className="overflow-hidden">
        <div className="animate-marquee flex gap-x-20">
          {[...COMPANIES, ...COMPANIES].map((name, i) => (
            <span
              key={i}
              className="shrink-0 whitespace-nowrap font-sans text-sm font-semibold text-foreground/25"
            >
              {name}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
