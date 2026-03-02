// CLIENT-SAFE: This file is safe to import in both client and server components.
// It talks to the /api/auth/* HTTP endpoints — it never connects to the DB directly.
//
// Use this for:
//   - signIn / signUp / signOut in client components and forms
//   - useSession() React hook to read the current session in the browser
//   - organization.* calls (create org, invite member, switch active org)
//
// For reading the session in Server Components or Route Handlers,
// use getSession() / requireSession() from lib/auth-session.ts instead.
import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  // Points to the Next.js API route handler at app/api/auth/[...all]/route.ts.
  // Must match BETTER_AUTH_URL in .env.
  baseURL: process.env.NEXT_PUBLIC_AUTH_URL ?? "http://localhost:3000",
  plugins: [organizationClient()],
});

// Named exports for the most commonly used methods — import these directly
// rather than going through authClient to keep call sites concise.
export const {
  signIn,
  signUp,
  signOut,
  useSession,
  organization,
} = authClient;
