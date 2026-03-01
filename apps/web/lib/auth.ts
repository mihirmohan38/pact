import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";
import { db } from "@pact/db";
import * as schema from "@pact/db";

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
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
    requireEmailVerification: false, // disable for local dev; enable before production
  },

  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    },
  },

  plugins: [
    organization({
      allowUserToCreateOrganization: true,
      // Org members can have: owner | admin | member
      membershipRoles: ["owner", "admin", "member"],
      async sendInvitationEmail(data) {
        // Email sending is handled by apps/worker via pg-boss.
        // For now, log the invitation link — replace with job dispatch in Phase 5.
        console.info("Invitation email (not yet wired):", data.invitation.id);
      },
    }),
  ],

  trustedOrigins: [process.env.BETTER_AUTH_URL ?? "http://localhost:3000"],

  secret: process.env.BETTER_AUTH_SECRET,
});

export type Auth = typeof auth;
