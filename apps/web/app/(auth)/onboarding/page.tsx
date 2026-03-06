/**
 * Onboarding page — shown to authenticated users who have no active org.
 *
 * When does a user land here?
 *   - Right after signing up (before they've created an org).
 *   - If they clear their session and sign back in as an existing user whose
 *     activeOrganizationId was never set (e.g. accounts created before this
 *     flow existed).
 *   - After clicking a magic link invite that redirected to /login when the
 *     user was not authenticated. After completing login the user lands here,
 *     and we check for the invite_pending_token cookie to bypass org creation.
 *
 * Invite bypass flow (Phase 5 — Controlled Sharing):
 *   When GET /api/share/invite/[token] redirects an unauthenticated user to
 *   /login, it first sets an `invite_pending_token` cookie (30 min TTL, httpOnly).
 *   After the user completes signup/login, they land here. We check for that
 *   cookie, resolve the invite (link user_id + mark token used), and redirect
 *   directly to the contract — bypassing org creation entirely.
 *
 *   Guest users (invitees without an org) see a simplified guest dashboard with
 *   a "Create organisation" CTA at /dashboard rather than full onboarding.
 *
 * What this page does NOT handle:
 *   - Joining an existing org via invite link — that flow lives at the invite
 *     accept URL managed by better-auth. Future work.
 *
 * Rendered inside (auth)/layout.tsx — this component supplies only the form
 * content; the split-screen chrome is provided by the layout.
 *
 * DESIGN.md rules applied:
 * - h1: font-serif, Feature H3 scale (text-[28px]) — matches login/signup heading style
 * - Eyebrow: text-[11px] uppercase tracking-[0.1em] text-primary — section eyebrow pattern
 */
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { requireSession } from "@/lib/auth-session";
import { resolveInviteToken } from "@/lib/resolve-invite-token";
import { OnboardingForm } from "./_components/OnboardingForm";

export const metadata = { title: "Set up your organization — Pact" };

export default async function OnboardingPage() {
  const session = await requireSession().catch(() => null);

  // Not logged in — send to login. The middleware should catch this first,
  // but this is a belt-and-suspenders fallback.
  if (!session) redirect("/login");

  // ── Invite bypass check ───────────────────────────────────────────────────
  //
  // Phase 5: if the user arrived here via a magic link invite (set by
  // GET /api/share/invite/[token] before redirecting to /login), we
  // resolve the invite immediately and redirect to the contract.
  //
  // This lets an invited counterparty:
  //   1. Click their invite email link.
  //   2. Get redirected to /login with `invite_pending_token` cookie set.
  //   3. Sign up (or log in).
  //   4. Land here → bypass org creation → land on the shared contract.
  //
  // resolveInviteToken handles all validation:
  //   - Token must be unused and not expired.
  //   - Token email must match session.user.email.
  //   - Access row must not be revoked.
  // Returns null for any failure — in which case we fall through to onboarding.
  const cookieStore = await cookies();
  const pendingToken = cookieStore.get("invite_pending_token")?.value;

  if (pendingToken) {
    const contractId = await resolveInviteToken(
      session.user.id,
      session.user.email,
      pendingToken
    );
    if (contractId) {
      // Token resolved — redirect straight to the contract.
      // The cookie will expire naturally (30-min TTL set by the API route).
      // We don't delete it here because Server Component responses cannot
      // set cookies directly; the 30-min TTL is short enough to be safe.
      redirect(`/contracts/${contractId}`);
    }
    // Token invalid/expired/mismatched — fall through to normal onboarding.
    // The user may still want to create an org.
  }

  // Already has an active org — skip onboarding and go straight to dashboard.
  // This handles the case where a user navigates directly to /onboarding after
  // their org is already set up.
  if (session.session.activeOrganizationId) redirect("/dashboard");

  return (
    <div>
      <div className="mb-8">
        {/* Eyebrow — signals step context without needing a full step indicator */}
        <p className="mb-3 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
          One last step
        </p>
        <h1 className="font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
          Set up your organization
        </h1>
        <p className="mt-2 font-sans text-sm text-muted-foreground">
          Contracts belong to an org. Give yours a name to get started.
        </p>
      </div>

      <OnboardingForm />
    </div>
  );
}
