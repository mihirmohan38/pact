/**
 * Landing page — root route, publicly accessible.
 *
 * Always visible regardless of auth state. Authenticated users can browse
 * the landing page; clicking "Sign in" will require re-authentication.
 *
 * Sections (in order):
 *   LandingNav → Hero → LogoBand → Problem → Stats → Features →
 *   HowItWorks → Testimonials → FAQ → CTA → Footer
 */

import { LandingNav } from "@/components/landing/LandingNav";
import { HeroSection } from "@/components/landing/HeroSection";
import { LogoBand } from "@/components/landing/LogoBand";
import { ProblemSection } from "@/components/landing/ProblemSection";
import { StatsSection } from "@/components/landing/StatsSection";
import { FeaturesSection } from "@/components/landing/FeaturesSection";
import { HowItWorksSection } from "@/components/landing/HowItWorksSection";
import { TestimonialsSection } from "@/components/landing/TestimonialsSection";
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
        <ProblemSection />
        <StatsSection />
        <FeaturesSection />
        <HowItWorksSection />
        <TestimonialsSection />
        <FAQSection />
        <CTASection />
      </main>
      <LandingFooter />
    </div>
  );
}
