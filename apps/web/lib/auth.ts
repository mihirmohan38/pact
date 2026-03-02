// SERVER-ONLY: This file must never be imported in client components.
// It connects to the database and holds the secret key.
// For client-side auth calls (signIn, signOut, useSession) use lib/auth-client.ts instead.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";
import { db } from "@pact/db";
import * as schema from "@pact/db";

export const auth = betterAuth({
  // Tell better-auth to use our existing Drizzle connection and schema.
  // The adapter translates better-auth's internal DB calls into Drizzle queries.
  database: drizzleAdapter(db, {
    provider: "pg",
    // Map better-auth's internal table names to our Drizzle schema objects.
    // This must stay in sync with packages/db/src/schema/auth.ts.
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
      organization: schema.organization,
      member: schema.member,
      invitation: schema.invitation,
    },
  }),

  emailAndPassword: {
    enabled: true,
    // TODO: set to true before first production launch.
    // Currently disabled to make local dev and testing easier (no email needed).
    requireEmailVerification: false,
  },

  socialProviders: {
    // Google OAuth — optional for local dev. Set GOOGLE_CLIENT_ID and
    // GOOGLE_CLIENT_SECRET in .env to enable it. Falls back gracefully
    // (empty strings) so the server starts without crashing.
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    },
  },

  plugins: [
    // The organizations plugin adds multi-tenancy: org creation, membership,
    // roles, and invitations. It manages the organization/member/invitation tables.
    organization({
      allowUserToCreateOrganization: true,
      // Role hierarchy for org members. Used in permission checks across the app.
      membershipRoles: ["owner", "admin", "member"],
      async sendInvitationEmail(data) {
        // TODO (Phase 5): dispatch a pg-boss job to apps/worker to send the
        // invitation email via Resend. For now, log the invite ID so devs can
        // look it up directly in the database during testing.
        console.info("Invitation email (not yet wired):", data.invitation.id);
      },
    }),
  ],

  // Only accept requests from this origin to prevent cross-origin session theft.
  // In production, set BETTER_AUTH_URL to your deployment URL (e.g. https://app.pact.so).
  trustedOrigins: [process.env.BETTER_AUTH_URL ?? "http://localhost:3000"],

  // Secret used to sign session tokens. Must be at least 32 bytes of randomness.
  // Generate with: openssl rand -base64 32
  secret: process.env.BETTER_AUTH_SECRET,
});

// Export the inferred Auth type so other server files can reference it
// without importing the full `auth` object (avoids circular imports).
export type Auth = typeof auth;
