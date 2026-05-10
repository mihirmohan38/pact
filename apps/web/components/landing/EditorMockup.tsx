/**
 * EditorMockup — high-fidelity CSS replica of the Pact editor.
 *
 * DESIGN.md rules applied:
 * - Realistic browser chrome (three dots + URL bar)
 * - Document text uses font-serif (Lora) to match the real editor
 * - Sidebar uses font-sans (Inter)
 * - shadow-2xl + border border-border — not double-boxed
 * - No card-within-card nesting
 */

export function EditorMockup() {
  return (
    <div
      className="w-full overflow-hidden rounded-xl border border-border bg-white shadow-2xl"
      aria-hidden="true"
    >
      {/* ── Browser chrome ── */}
      <div className="flex h-10 items-center gap-2 border-b border-border bg-[oklch(0.97_0_0)] px-4">
        <span className="size-2.5 rounded-full bg-[#ff5f57]" />
        <span className="size-2.5 rounded-full bg-[#febc2e]" />
        <span className="size-2.5 rounded-full bg-[#28c840]" />
        <div className="ml-3 flex h-5 flex-1 max-w-xs items-center justify-center rounded bg-white border border-border/60 px-3">
          <span className="font-sans text-[10px] text-muted-foreground">
            app.pact.legal / contracts / msa-northwind-v3
          </span>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-green-400" />
          <span className="font-sans text-[10px] text-muted-foreground">Live</span>
        </div>
      </div>

      {/* ── Editor toolbar — clean glyph row, no pseudo-text labels ── */}
      <div className="flex h-8 items-center gap-1 border-b border-border bg-[oklch(0.98_0_0)] px-2">
        {/* Format glyphs (B / I / U) — abstract dots, no garbled letters */}
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground"
            aria-hidden="true"
          >
            <span className="block h-2.5 w-2.5 rounded-sm bg-current opacity-30" />
          </span>
        ))}
        <div className="mx-2 h-4 w-px bg-border" />
        {/* Alignment glyphs — short stripes */}
        {[0, 1].map((i) => (
          <span
            key={i}
            className="flex h-6 w-8 items-center justify-center rounded"
            aria-hidden="true"
          >
            <span className="block h-0.5 w-4 rounded-sm bg-muted-foreground/40" />
          </span>
        ))}
        <div className="mx-2 h-4 w-px bg-border" />
        <button className="ml-auto flex h-5 items-center rounded-sm border border-border bg-white px-2 font-sans text-[10px] font-medium text-primary">
          Export
        </button>
      </div>

      {/* ── Document body ── */}
      <div className="flex" style={{ minHeight: 320 }}>

        {/* Main document area */}
        <div className="flex-1 overflow-hidden px-8 py-7">

          {/* Doc header */}
          <div className="mb-5 border-b border-border pb-4">
            <p className="mb-0.5 font-sans text-[9px] uppercase tracking-widest text-muted-foreground">
              Master Services Agreement · Northwind ↔ Pact Inc
            </p>
            <p className="font-sans text-[10px] text-foreground/30">
              Last edited by Sarah K. · 2 hrs ago
            </p>
          </div>

          {/* § 3 — Normal clause */}
          <div className="mb-5">
            <p className="mb-1.5 font-serif text-[11px] font-semibold text-foreground">
              § 3. Payment Terms
            </p>
            <p className="font-serif text-[11px] leading-[1.65] text-muted-foreground">
              Client shall pay all invoices within thirty (30) days of receipt.
              Late payments accrue interest at 1.5% per month.
            </p>
          </div>

          {/* § 4 — Redlined clause (highlighted) */}
          <div className="mb-5 rounded-sm border-l-2 border-amber-400 bg-amber-50/60 pl-3 py-2 pr-2">
            <p className="mb-1.5 font-serif text-[11px] font-semibold text-foreground">
              § 4. Indemnification
            </p>
            {/* Deleted text */}
            <p className="font-serif text-[10.5px] leading-[1.65]">
              <span className="line-through decoration-red-400 text-red-500/80">
                Each party shall indemnify and hold harmless the other party
                from any claims arising from its negligence or willful misconduct.
              </span>
            </p>
            {/* Inserted text — blinking cursor signals active editing state */}
            <p className="mt-1 font-serif text-[10.5px] leading-[1.65] text-green-700">
              Vendor shall indemnify Client from third-party claims arising
              solely from Vendor&apos;s material breach of this Agreement.
              <span className="animate-cursor-blink ml-px inline-block h-[0.85em] w-px translate-y-[1px] bg-green-600 align-middle" />
            </p>
          </div>

          {/* § 5 — Faded */}
          <div>
            <p className="mb-1 font-serif text-[11px] font-semibold text-muted-foreground">
              § 5. Limitation of Liability
            </p>
            <p className="font-serif text-[10.5px] leading-[1.65] text-foreground/30">
              In no event shall either party be liable for indirect, incidental,
              special, or consequential damages arising out of or related to…
            </p>
          </div>
        </div>

        {/* ── AI sidebar ── */}
        <div className="w-[200px] shrink-0 border-l border-border bg-[oklch(0.97_0.004_85)] px-3.5 py-4">

          {/* AI Memory card */}
          <div className="mb-3 rounded-lg bg-white p-3 shadow-sm border border-border">
            <div className="mb-2.5 flex items-center gap-1.5">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary font-sans text-[7px] font-bold text-white">
                AI
              </span>
              <span className="font-sans text-[10px] font-semibold text-foreground">
                Negotiation Memory
              </span>
            </div>

            <p className="mb-2 font-sans text-[9.5px] leading-[1.5] text-muted-foreground">
              <span className="font-semibold text-foreground">§ 4 Indemnity</span> — 7 prior deals
            </p>

            <div className="mb-2.5 space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="size-1.5 shrink-0 rounded-full bg-red-400" />
                <span className="font-sans text-[9px] text-muted-foreground">Rejected 5× — mutual form</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-1.5 shrink-0 rounded-full bg-green-500" />
                <span className="font-sans text-[9px] text-muted-foreground">Accepted 2× — limited form</span>
              </div>
            </div>

            <div className="rounded-md border border-border bg-white p-2">
              <p className="font-sans text-[8.5px] leading-[1.4] text-primary">
                ✦ Suggesting limited-form language — your historical preference.
              </p>
            </div>
          </div>

          {/* Internal comment */}
          <div className="rounded-lg border border-blue-100 bg-blue-50 p-2.5">
            <div className="mb-1 flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-blue-500" />
              <span className="font-sans text-[9px] font-semibold text-blue-700">Internal only</span>
            </div>
            <p className="font-sans text-[9px] leading-[1.45] text-muted-foreground">
              &ldquo;Legal said hard no on mutual form — use our standard.&rdquo;
            </p>
            <p className="mt-1.5 font-sans text-[9px] text-muted-foreground">
              Sarah K. · Legal
            </p>
          </div>

        </div>
      </div>
    </div>
  );
}
