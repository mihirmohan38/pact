/**
 * CTASection — bottom-of-page waitlist CTA.
 *
 * DESIGN.md rules applied:
 * - bg-primary full-bleed section (the one allowed green section per page)
 * - H2: Lora 48px, leading-[1.1], text-primary-foreground
 * - Body: Inter text-base, text-muted-foreground
 * - Form: centered, max-w-md
 */

import { WaitlistForm } from "@/components/landing/WaitlistForm";

export function CTASection() {
  return (
    <section className="bg-primary py-[120px] px-6">
      <div className="mx-auto max-w-2xl text-center">

        <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary-foreground/60">
          Get early access
        </p>

        <h2 className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-primary-foreground">
          Your team&apos;s playbook,
          <br />
          built automatically.
        </h2>

        <p className="mb-10 font-sans text-base leading-[1.7] text-primary-foreground/70">
          Join the waitlist. We&apos;re onboarding a small cohort of fintech legal
          teams who want to see what happens when every contract negotiation
          makes the next one smarter.
        </p>

        <div className="flex justify-center">
          <WaitlistForm />
        </div>

        <p className="mt-5 font-sans text-xs text-primary-foreground/40">
          No credit card. No commitment. Just early access.
        </p>

      </div>
    </section>
  );
}
