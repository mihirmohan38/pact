/**
 * LogoBand — social proof strip.
 *
 * DESIGN.md rules applied:
 * - bg-white section (alternating from bg-background hero)
 * - border-y with subtle stone-200/60
 * - Stats line in JetBrains Mono for credibility
 * - py-12, compact and confident
 */

export function LogoBand() {
  return (
    <section
      className="border-y bg-white px-6 py-12"
      style={{ borderColor: "rgba(214, 211, 209, 0.6)" }}
    >
      <div className="mx-auto max-w-6xl">
        {/* Header */}
        <p
          className="mb-6 text-center font-sans text-[11px] font-medium uppercase tracking-[0.1em]"
          style={{ color: "var(--text-tertiary)" }}
        >
          Trusted by top fintech companies and SMBs
        </p>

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
