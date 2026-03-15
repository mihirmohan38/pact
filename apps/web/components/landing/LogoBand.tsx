/**
 * LogoBand — social proof strip with infinite marquee scroll.
 *
 * DESIGN.md rules applied:
 * - bg-white section (alternating from bg-background hero)
 * - border-y with subtle stone-200/60
 * - Company names as text wordmarks, uniform 20% opacity
 * - Infinite horizontal marquee — pauses on hover
 * - Stats line in JetBrains Mono for credibility
 * - py-12, compact and confident
 */

const COMPANIES = [
  { name: "Wise", weight: "font-bold" },
  { name: "Revolut", weight: "font-bold" },
  { name: "Coinbase", weight: "font-semibold" },
  { name: "Cash App", weight: "font-bold" },
  { name: "HQ", weight: "font-black" },
  { name: "Fazz Financial", weight: "font-semibold" },
] as const;

export function LogoBand() {
  return (
    <section
      className="border-y bg-white px-6 py-12"
      style={{ borderColor: "rgba(214, 211, 209, 0.6)" }}
    >
      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <p
          className="mb-8 text-center font-sans text-[11px] font-medium uppercase tracking-[0.1em]"
          style={{ color: "var(--text-tertiary)" }}
        >
          Trusted by teams who negotiate daily
        </p>

        {/* Marquee container — overflow hidden */}
        <div className="relative mb-8 overflow-hidden">
          {/* Fade edges */}
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16"
            style={{
              background:
                "linear-gradient(to right, white, transparent)",
            }}
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16"
            style={{
              background:
                "linear-gradient(to left, white, transparent)",
            }}
            aria-hidden="true"
          />

          {/* Scrolling track — duplicated for seamless loop */}
          <div className="animate-marquee-scroll flex w-max items-center gap-x-14">
            {/* First set */}
            {COMPANIES.map((co) => (
              <span
                key={co.name}
                className={`font-sans text-2xl tracking-tight ${co.weight} whitespace-nowrap opacity-20 transition-opacity duration-200 hover:opacity-40`}
                style={{ color: "var(--foreground)" }}
              >
                {co.name}
              </span>
            ))}
            {/* Duplicate for seamless loop */}
            {COMPANIES.map((co) => (
              <span
                key={`dup-${co.name}`}
                className={`font-sans text-2xl tracking-tight ${co.weight} whitespace-nowrap opacity-20 transition-opacity duration-200 hover:opacity-40`}
                style={{ color: "var(--foreground)" }}
                aria-hidden="true"
              >
                {co.name}
              </span>
            ))}
          </div>
        </div>

        {/* Stats line — JetBrains Mono for credibility */}
        <p
          className="text-center text-[13px] leading-relaxed"
          style={{
            fontFamily: "JetBrains Mono, monospace",
            color: "var(--text-tertiary)",
          }}
        >
          500+ contracts reviewed · 2.4s average review time
        </p>
      </div>
    </section>
  );
}
