/**
 * CTASection — bottom-of-page waitlist CTA.
 *
 * DESIGN.md rules applied:
 * - NOTE: StatsSection already uses bg-primary. Per DESIGN.md, only ONE full-bleed
 *   green section is allowed per page. This section uses bg-white instead.
 *   The green comes through in the headline's italic text and the form button only.
 * - H2: Lora 48px, leading-[1.1], text-foreground
 * - Body: Inter text-base, text-muted-foreground
 * - Form: centered, max-w-md
 */

import { WaitlistForm } from "@/components/landing/WaitlistForm";

export function CTASection() {
  return (
    <section className="bg-white py-[120px] px-6">
      <div className="mx-auto max-w-2xl text-center">

        <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
          Get early access
        </p>

        <h2 className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
          Stop negotiating
          <br />
          <em className="text-primary not-italic">from memory.</em>
        </h2>

        <p className="mb-10 font-sans text-base leading-[1.7] text-muted-foreground">
          Join the waitlist. We&apos;re onboarding a small cohort of in-house legal
          teams who want to see what happens when your contracts actually remember
          your history.
        </p>

        <div className="flex justify-center">
          <WaitlistForm />
        </div>

        <p className="mt-5 font-sans text-xs text-foreground/30">
          No credit card. No commitment. Just early access.
        </p>

      </div>
    </section>
  );
}
