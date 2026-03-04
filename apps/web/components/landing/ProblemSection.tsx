/**
 * ProblemSection — the painful status-quo workflow Pact replaces.
 *
 * DESIGN.md rules applied:
 * - bg-background section (warm paper, alternating from white LogoBand)
 * - No two-column card grid — that was cluttered. Single-column narrative approach.
 * - Steps: numbered with foreground/25 large number, text floats without a card border
 * - Separator between before/after: a simple divider + label, not two boxed cards
 * - Section H2: Lora 48px, leading-[1.1], tracking-[-0.02em]
 */

const BEFORE = [
  "Upload the contract to Google Docs.",
  "Leave internal comments for your team.",
  "Manually remove internal comments before sending — one slip and they leak.",
  "Download a clean copy. Email it to the counterparty.",
  "Counterparty redlines in their own copy.",
  "Re-upload, reconcile, repeat. No memory of what you agreed last time.",
];

const AFTER = [
  "Import your .docx. One canonical document, always.",
  "Leave internal comments — scoped so counterparties never see them.",
  "Send a controlled external link. No downloads. No email chains.",
  "Accept or reject redlines inline. Full audit trail.",
  "AI surfaces what you decided the last 7 times you saw this clause.",
  "Every resolved deal builds institutional memory. Compounding, forever.",
];

export function ProblemSection() {
  return (
    <section className="bg-background py-[120px] px-6">
      <div className="mx-auto max-w-5xl">

        {/* Header */}
        <div className="mb-20 text-center">
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            The problem
          </p>
          <h2 className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            The workflow you&apos;re stuck in
          </h2>
          <p className="mx-auto max-w-[520px] font-sans text-base leading-[1.7] text-muted-foreground">
            Every in-house legal team knows this loop. It&apos;s slow, error-prone,
            and leaves your negotiation history scattered across inboxes.
          </p>
        </div>

        {/* Two-column step lists — float on background, no card border */}
        <div className="grid gap-12 md:grid-cols-2">

          {/* Without Pact */}
          <div>
            <p className="mb-8 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
              Without Pact
            </p>
            <div className="space-y-6">
              {BEFORE.map((step, i) => (
                <div key={i} className="flex items-start gap-5">
                  <span className="mt-0.5 shrink-0 font-serif text-2xl font-semibold leading-none text-foreground/15">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <p className="font-sans text-sm leading-relaxed text-muted-foreground">
                    {step}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* With Pact */}
          <div>
            <p className="mb-8 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
              With Pact
            </p>
            <div className="space-y-6">
              {AFTER.map((step, i) => (
                <div key={i} className="flex items-start gap-5">
                  <span className="mt-0.5 shrink-0 font-serif text-2xl font-semibold leading-none text-primary/25">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <p className="font-sans text-sm leading-relaxed text-foreground">
                    {step}
                  </p>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>
    </section>
  );
}
