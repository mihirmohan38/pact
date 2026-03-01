import { headers } from "next/headers";
import { auth } from "./auth";

/**
 * Get the current session in a Server Component or API Route Handler.
 * Returns null if the user is not authenticated.
 */
export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

/**
 * Get the current session and throw if not authenticated.
 * Use in API routes that require authentication.
 */
export async function requireSession() {
  const session = await getSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}
