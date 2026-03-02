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
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="w-full max-w-md bg-white rounded-lg shadow p-8 space-y-6">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">
            Set up your organization
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            Contracts in Pact belong to an organization. Give yours a name to
            get started.
          </p>
        </div>

        <OnboardingForm />
      </div>
    </div>
  );
}
