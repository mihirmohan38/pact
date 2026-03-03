/**
 * Onboarding page — shown to authenticated users who have no active org.
 *
 * When does a user land here?
 *   - Right after signing up (before they've created an org).
 *   - If they clear their session and sign back in as an existing user whose
 *     activeOrganizationId was never set (e.g. accounts created before this
 *     flow existed).
 *
 * What this page does NOT handle:
 *   - Joining an existing org via invite link — that flow lives at the invite
 *     accept URL managed by better-auth. Future work.
 *
 * Rendered inside (auth)/layout.tsx — this component supplies only the form
 * content; the split-screen chrome is provided by the layout.
 */
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth-session";
import { OnboardingForm } from "./_components/OnboardingForm";

export const metadata = { title: "Set up your organization — Pact" };

export default async function OnboardingPage() {
  const session = await requireSession().catch(() => null);

  // Not logged in — send to login. The middleware should catch this first,
  // but this is a belt-and-suspenders fallback.
  if (!session) redirect("/login");

  // Already has an active org — skip onboarding and go straight to dashboard.
  // This handles the case where a user navigates directly to /onboarding after
  // their org is already set up.
  if (session.session.activeOrganizationId) redirect("/dashboard");

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-[1.75rem] font-semibold leading-none tracking-tight text-foreground">
          Set up your organization
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Contracts belong to an org. Give yours a name to get started.
        </p>
      </div>

      <OnboardingForm />
    </div>
  );
}
