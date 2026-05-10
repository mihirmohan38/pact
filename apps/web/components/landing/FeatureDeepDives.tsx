/**
 * FeatureDeepDives — three alternating deep-dive rows.
 *
 * Rows correspond 1:1 with ThreeBeatSection cards, anchored by id so the
 * "Learn more →" links scroll to the right row:
 *   Row 1: #beat-today      (clause-anchored AI review)
 *   Row 2: #beat-this-week  (internal/external comments split)
 *   Row 3: #beat-over-time  (negotiation memory)
 *
 * DESIGN.md alignment:
 * - Two-column 45/55 grid; layout flips L↔R on the middle row
 * - Background alternates white → paper → white
 * - Mono eyebrow (fixed labels), Lora 28px H3, Inter body, em-dash bullets
 *   (no decorative connector lines — anti-pattern #11)
 * - Mockup wrappers: shadow-warm-xl + border + rounded-xl, never inside another card
 * - Mockup body uses font-serif (Lora), sidebars use font-sans (Inter), real BD clauses
 * - Mobile: text always renders first, regardless of desktop column order
 */

import { ScrollReveal } from "@/components/landing/ScrollReveal";

// ─── Shared sub-components (DRY: same shape across all three rows) ───────────

interface DeepDiveTextProps {
  /** Mono label — fixed across the page; never copy-edited. */
  label: "TODAY" | "THIS WEEK" | "OVER TIME";
  title: string;
  body: string;
  bullets: string[];
}

function DeepDiveText({ label, title, body, bullets }: DeepDiveTextProps) {
  // Em-dash bullets per DESIGN.md — sage glyph, no connector lines.
  return (
    <div className="reveal-item" style={{ animationDelay: "0ms" }}>
      <p
        className="font-mono text-[11px] uppercase tracking-[0.1em]"
        style={{ color: "var(--primary)" }}
      >
        {label}
      </p>

      <h3
        className="font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] mt-3"
        style={{ color: "var(--text-primary)" }}
      >
        {title}
      </h3>

      <p
        className="font-sans text-base leading-[1.7] mt-4"
        style={{ color: "var(--text-secondary)" }}
      >
        {body}
      </p>

      {/* Bullet list — em-dash glyph in sage, NO decorative connectors */}
      <ul className="mt-6 space-y-3" role="list">
        {bullets.map((bullet, i) => (
          <li
            key={i}
            className="flex gap-3 font-sans text-sm leading-[1.7]"
            style={{ color: "var(--text-secondary)" }}
          >
            <span
              aria-hidden="true"
              className="font-sans"
              style={{ color: "var(--color-sage)" }}
            >
              —
            </span>
            <span>{bullet}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Browser chrome — shared across all three mockups so the visual rhythm matches.
function BrowserChrome({ url }: { url: string }) {
  return (
    <div
      className="flex h-9 items-center gap-2 border-b px-3"
      style={{
        backgroundColor: "oklch(0.97 0 0)",
        borderColor: "var(--border-default)",
      }}
    >
      <span className="size-2.5 rounded-full" style={{ backgroundColor: "#ff5f57" }} />
      <span className="size-2.5 rounded-full" style={{ backgroundColor: "#febc2e" }} />
      <span className="size-2.5 rounded-full" style={{ backgroundColor: "#28c840" }} />
      <div
        className="ml-3 flex h-5 flex-1 max-w-xs items-center justify-center rounded border bg-white px-3"
        style={{ borderColor: "var(--border-default)" }}
      >
        <span
          className="font-sans text-[10px]"
          style={{ color: "var(--text-tertiary)" }}
        >
          {url}
        </span>
      </div>
    </div>
  );
}

// Wrapper: shadow-warm-xl + border + rounded-xl. Never inside a card.
function MockupShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="overflow-hidden rounded-xl border bg-white"
      style={{
        borderColor: "var(--border-default)",
        boxShadow: "var(--shadow-warm-xl)",
      }}
      aria-hidden="true"
    >
      {children}
    </div>
  );
}

// ─── Row 1 mockup: clause-anchored AI review ────────────────────────────────

function MockupTodayReview() {
  return (
    <MockupShell>
      <BrowserChrome url="pact.app/contracts/northwind-msa" />

      {/* AI badge bar — lavender for AI-related per DESIGN.md */}
      <div
        className="flex items-center gap-2 border-b px-5 py-2.5"
        style={{ borderColor: "var(--border-default)" }}
      >
        <span
          className="rounded-md px-2 py-0.5 font-sans text-xs font-medium"
          style={{
            backgroundColor: "var(--color-lavender-light)",
            color: "#7C78B8",
          }}
        >
          AI review · 4 findings
        </span>
      </div>

      {/* Document body + left-margin finding bubble */}
      <div className="flex" style={{ minHeight: 280 }}>
        {/* Left margin: finding bubble anchored to the highlighted span */}
        <div className="w-[180px] shrink-0 border-r p-3" style={{ borderColor: "var(--border-default)" }}>
          <div
            className="rounded-lg p-3"
            style={{
              backgroundColor: "var(--bg-surface)",
              boxShadow: "var(--shadow-warm-sm)",
            }}
          >
            {/* Risk: Medium badge per DESIGN.md spec — gold dot + gold-light bg + #92680B text */}
            <div className="flex items-center gap-1.5 mb-2">
              <span
                className="size-2 rounded-full shrink-0"
                style={{ backgroundColor: "var(--color-gold)" }}
              />
              <span
                className="rounded px-1.5 py-0.5 font-sans text-[10px] font-medium"
                style={{
                  backgroundColor: "var(--color-gold-light)",
                  color: "#92680B",
                }}
              >
                Risk: Medium
              </span>
            </div>
            <p
              className="font-sans text-[11px] leading-[1.5]"
              style={{ color: "var(--text-secondary)" }}
            >
              90-day notice is on the longer end. Most BD agreements use 30 or 60. Pushing for 60 days is common.
            </p>
            <button
              type="button"
              className="mt-2.5 inline-flex items-center rounded-full border px-2.5 py-1 font-sans text-[10px] font-medium"
              style={{
                borderColor: "var(--primary)",
                color: "var(--primary)",
                backgroundColor: "transparent",
              }}
            >
              Suggest 60 days
            </button>
          </div>
        </div>

        {/* Document — Lora body, real BD clause */}
        <div className="flex-1 px-6 py-5">
          <p
            className="mb-3 font-sans text-[10px] uppercase tracking-widest"
            style={{ color: "var(--text-tertiary)" }}
          >
            Master Services Agreement · Pact Inc ↔ Northwind
          </p>
          <p
            className="mb-2 font-serif text-[12px] font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            8.2 Term and Renewal
          </p>
          <p
            className="font-serif text-[11.5px] leading-[1.7]"
            style={{ color: "var(--text-secondary)" }}
          >
            This Agreement shall commence on the Effective Date and continue for an initial term of two (2) years. Thereafter, this Agreement shall automatically renew for successive one-year periods unless either Party provides written notice of non-renewal at least{" "}
            {/* Highlighted span = anchor target for the finding bubble */}
            <span
              className="rounded-sm px-0.5"
              style={{
                backgroundColor: "var(--color-gold-light)",
                borderBottom: "1px dashed var(--color-gold)",
              }}
            >
              ninety (90) days
            </span>{" "}
            prior to the expiration of the then-current term.
          </p>
        </div>
      </div>
    </MockupShell>
  );
}

// ─── Row 2 mockup: internal vs external comments split ──────────────────────

function MockupThisWeekComments() {
  return (
    <MockupShell>
      <BrowserChrome url="pact.app/contracts/northwind-msa" />

      <div className="flex" style={{ minHeight: 320 }}>
        {/* Document — Lora body, indemnity cap clause */}
        <div className="flex-1 px-6 py-5">
          <p
            className="mb-3 font-sans text-[10px] uppercase tracking-widest"
            style={{ color: "var(--text-tertiary)" }}
          >
            Master Services Agreement · Pact Inc ↔ Northwind
          </p>
          <p
            className="mb-2 font-serif text-[12px] font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            11.1 Limitation of Liability
          </p>
          <p
            className="font-serif text-[11.5px] leading-[1.7]"
            style={{ color: "var(--text-secondary)" }}
          >
            Each Party&apos;s aggregate liability under this Agreement shall not exceed the fees paid by Customer in the twelve (12) months preceding the claim. The foregoing limitation shall not apply to (a) breaches of confidentiality, (b) indemnification obligations, or (c) gross negligence or willful misconduct.
          </p>
        </div>

        {/* Comments panel — toggle on top, two zones below */}
        <div
          className="w-[260px] shrink-0 border-l flex flex-col"
          style={{
            borderColor: "var(--border-default)",
            backgroundColor: "var(--bg-paper)",
          }}
        >
          {/* Toggle */}
          <div className="border-b p-3" style={{ borderColor: "var(--border-default)" }}>
            <p
              className="mb-1.5 font-sans text-[9px] uppercase tracking-widest"
              style={{ color: "var(--text-tertiary)" }}
            >
              View as
            </p>
            <div
              className="inline-flex rounded-md border p-0.5"
              style={{ borderColor: "var(--border-default)", backgroundColor: "white" }}
            >
              <span
                className="rounded px-2 py-0.5 font-sans text-[10px] font-medium"
                style={{ backgroundColor: "var(--primary)", color: "white" }}
              >
                Your team
              </span>
              <span
                className="rounded px-2 py-0.5 font-sans text-[10px]"
                style={{ color: "var(--text-tertiary)" }}
              >
                Counterparty
              </span>
            </div>
            {/* Caveat hint — permitted use #3 (landing personality callout). DESIGN.md typography rule. */}
            <p
              className="mt-2 font-normal leading-[1.4]"
              style={{
                fontFamily: "var(--font-caveat, Caveat, cursive)",
                fontSize: "13px",
                color: "var(--text-tertiary)",
              }}
            >
              switch to see what the other side sees
            </p>
          </div>

          {/* Internal zone */}
          <div
            className="border-b px-3 py-3"
            style={{ borderColor: "var(--border-default)" }}
          >
            <p
              className="mb-2 font-sans text-[9px] uppercase tracking-widest"
              style={{ color: "var(--color-sage)" }}
            >
              Internal · your team only
            </p>
            <div className="flex items-start gap-2">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-sans text-[8px] font-bold text-white"
                style={{ backgroundColor: "var(--primary)" }}
              >
                J
              </span>
              <div>
                <p
                  className="font-sans text-[9.5px] font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  James (Legal)
                </p>
                <p
                  className="mt-0.5 font-sans text-[10px] leading-[1.5]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  We rejected this carve-out structure last quarter with Acme. Push for mutual cap inclusive.
                </p>
              </div>
            </div>
          </div>

          {/* External zone */}
          <div className="px-3 py-3">
            <p
              className="mb-2 font-sans text-[9px] uppercase tracking-widest"
              style={{ color: "var(--color-coral)" }}
            >
              External · counterparty sees this
            </p>
            <div className="flex items-start gap-2">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-sans text-[8px] font-bold text-white"
                style={{ backgroundColor: "var(--color-coral)" }}
              >
                S
              </span>
              <div>
                <p
                  className="font-sans text-[9.5px] font-semibold"
                  style={{ color: "var(--text-primary)" }}
                >
                  Sarah (BD)
                </p>
                <p
                  className="mt-0.5 font-sans text-[10px] leading-[1.5]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  Open to discussion on the cap multiple.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </MockupShell>
  );
}

// ─── Row 3 mockup: negotiation memory ────────────────────────────────────────

function MockupOverTimeMemory() {
  return (
    <MockupShell>
      <BrowserChrome url="pact.app/contracts/northwind-msa" />

      <div className="flex" style={{ minHeight: 300 }}>
        {/* Document — Lora body, MFN clause */}
        <div className="flex-1 px-6 py-5">
          <p
            className="mb-3 font-sans text-[10px] uppercase tracking-widest"
            style={{ color: "var(--text-tertiary)" }}
          >
            Master Services Agreement · Pact Inc ↔ Northwind
          </p>
          <p
            className="mb-2 font-serif text-[12px] font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            5.3 Most-Favored Nation
          </p>
          <p
            className="font-serif text-[11.5px] leading-[1.7]"
            style={{ color: "var(--text-secondary)" }}
          >
            Provider warrants that the pricing and terms set forth in this Agreement are no less favorable than those offered to any other customer of similar volume and tier.
          </p>
        </div>

        {/* Memory panel */}
        <div
          className="w-[260px] shrink-0 border-l p-4"
          style={{
            borderColor: "var(--border-default)",
            backgroundColor: "var(--bg-paper)",
          }}
        >
          <h4
            className="mb-3 font-serif text-base font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            What we&apos;ve done before
          </h4>

          {/* Three stat rows — mono labels for data weight */}
          <div className="space-y-2 mb-4">
            <div className="flex items-baseline justify-between">
              <span
                className="font-mono text-[10px]"
                style={{ color: "var(--text-tertiary)" }}
              >
                Times negotiated
              </span>
              <span
                className="font-mono text-[12px] font-semibold tabular-nums"
                style={{ color: "var(--text-primary)" }}
              >
                4×
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span
                className="font-mono text-[10px]"
                style={{ color: "var(--text-tertiary)" }}
              >
                Rejected
              </span>
              <span
                className="font-mono text-[12px] font-semibold tabular-nums"
                style={{ color: "var(--text-primary)" }}
              >
                3×
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="font-mono text-[10px] shrink-0"
                style={{ color: "var(--text-tertiary)" }}
              >
                Most recent
              </span>
              <span
                className="font-mono text-[10px] text-right"
                style={{ color: "var(--text-primary)" }}
              >
                Northwind MSA · 12 days ago
              </span>
            </div>
          </div>

          {/* Sage-bordered quote card — feature card pattern, no double-borders since the parent panel is just a column, not a card */}
          <div
            className="rounded-md border-l-[3px] p-3"
            style={{
              borderLeftColor: "var(--color-sage)",
              backgroundColor: "var(--bg-surface)",
            }}
          >
            <p
              className="font-serif italic text-[11px] leading-[1.6]"
              style={{ color: "var(--text-secondary)" }}
            >
              &ldquo;We rejected MFN clauses with Acme and Globex. Common counter: scope to volume tier only.&rdquo;
            </p>
          </div>
        </div>
      </div>
    </MockupShell>
  );
}

// ─── Row layout shell ────────────────────────────────────────────────────────

interface RowProps {
  id: "beat-today" | "beat-this-week" | "beat-over-time";
  bg: "white" | "paper";
  /** "right" puts the visual on the right (text-left); "left" puts it on the left. */
  visualSide: "right" | "left";
  text: React.ReactNode;
  visual: React.ReactNode;
}

function DeepDiveRow({ id, bg, visualSide, text, visual }: RowProps) {
  const bgStyle =
    bg === "white"
      ? { backgroundColor: "white" }
      : { backgroundColor: "var(--bg-paper)" };

  // Desktop column ratios: text=45fr / visual=55fr, swapped per side.
  const desktopCols =
    visualSide === "right" ? "md:grid-cols-[45fr_55fr]" : "md:grid-cols-[55fr_45fr]";

  return (
    <section id={id} className="px-6 py-[120px]" style={bgStyle}>
      <ScrollReveal className="mx-auto max-w-6xl">
        {/*
          Mobile gap-12 keeps text-then-visual readable on phones where the
          visual takes full width; desktop bumps to gap-16 per spec §5.
        */}
        <div className={`grid grid-cols-1 ${desktopCols} gap-12 md:gap-16 items-center`}>
          {/*
            Mobile: text always renders first (DOM order). On desktop, when the visual
            should be on the LEFT, we reorder the text to column 2 via md:order-2.
          */}
          <div className={visualSide === "left" ? "md:order-2" : ""}>{text}</div>
          <div
            className="reveal-item"
            style={{
              animationDelay: "150ms",
            }}
          >
            {visual}
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
}

// ─── Public component ────────────────────────────────────────────────────────

export function FeatureDeepDives() {
  return (
    <>
      <DeepDiveRow
        id="beat-today"
        bg="white"
        visualSide="right"
        text={
          <DeepDiveText
            label="TODAY"
            title="ChatGPT inside the contract"
            body="Pact reads every clause and tells you what’s standard, what’s aggressive, and what’s quietly missing. Findings are anchored to the exact clause, written in plain English, and one click away from a suggested redline. Compare two versions and Pact will show you what actually changed — including the deletions the counterparty hoped you wouldn’t notice."
            bullets={[
              "Findings anchored to the clause, not buried in a chat thread",
              "Plain-English explanations — no legalese, no copy-paste",
              "One-click redline suggestions you can edit before sending",
              "Version compare that catches silent deletions across drafts",
            ]}
          />
        }
        visual={<MockupTodayReview />}
      />
      <DeepDiveRow
        id="beat-this-week"
        bg="paper"
        visualSide="left"
        text={
          <DeepDiveText
            label="THIS WEEK"
            title="Negotiate without the email chain"
            body="Pull a teammate in on §7.2 without forwarding the whole document. Internal comments stay internal — the counterparty never sees them, enforced at the database, not the UI. When you’re ready, share the same contract by link. One source of truth, one thread of history."
            bullets={[
              "Internal team comments hidden from the counterparty by default",
              "Tag teammates on specific clauses, not whole documents",
              "Share with the counterparty by link — no new accounts to set up",
              "Every comment, redline, and decision lives on the contract itself",
            ]}
          />
        }
        visual={<MockupThisWeekComments />}
      />
      <DeepDiveRow
        id="beat-over-time"
        bg="white"
        visualSide="right"
        text={
          <DeepDiveText
            label="OVER TIME"
            title="Memory your team can’t lose"
            body="Every contract you finish teaches Pact what your team accepts, rejects, and asks for. The fifth time someone proposes mutual indemnity, Pact will tell you that you’ve rejected it four times before — and what you offered instead. The institutional knowledge that used to live in one person’s head now lives on the contract."
            bullets={[
              "Every resolved finding becomes context for the next review",
              "Catches when a counterparty quietly tweaks language across versions",
              "Surfaces past decisions (“we rejected this 5 times”) right on the clause",
              "New teammates inherit the team’s negotiation history on day one",
            ]}
          />
        }
        visual={<MockupOverTimeMemory />}
      />
    </>
  );
}
