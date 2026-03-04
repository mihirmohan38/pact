/**
 * Landing page — root route, publicly accessible.
 *
 * Authenticated users are redirected to the dashboard.
 * Everyone else sees the full marketing page.
 *
 * Sections (in order):
 *   LandingNav → Hero → LogoBand → Problem → Stats → Features →
 *   HowItWorks → Testimonials → FAQ → CTA → Footer
 */

import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";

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

export default async function HomePage() {
  // Redirect authenticated users straight to the dashboard.
  // getSession() validates the session token against the database.
  const session = await auth.api.getSession({ headers: await headers() });
  if (session) {
    redirect("/dashboard");
  }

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
