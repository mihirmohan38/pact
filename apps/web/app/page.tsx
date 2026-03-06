/**
 * Landing page — root route, publicly accessible.
 *
 * Always visible regardless of auth state. Authenticated users can browse
 * the landing page; clicking "Sign in" will require re-authentication.
 *
 * Sections (in order):
 *   LandingNav -> Hero (demo-first) -> LogoBand -> Narrative (6 lifecycle
 *   sections) -> FAQ -> CTA -> Footer
 *
 * Removed: ProblemSection, StatsSection, HowItWorksSection, TestimonialsSection
 * (absorbed into the narrative flow or replaced with real social proof).
 */

import { LandingNav } from "@/components/landing/LandingNav";
import { HeroSection } from "@/components/landing/HeroSection";
import { LogoBand } from "@/components/landing/LogoBand";
import { NarrativeSections } from "@/components/landing/NarrativeSections";
import { FAQSection } from "@/components/landing/FAQSection";
import { CTASection } from "@/components/landing/CTASection";
import { LandingFooter } from "@/components/landing/LandingFooter";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background">
      <LandingNav />
      <main>
        <HeroSection />
        <LogoBand />
        <NarrativeSections />
        <FAQSection />
        <CTASection />
      </main>
      <LandingFooter />
    </div>
  );
}
