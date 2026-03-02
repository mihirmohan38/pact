// Server-side session helpers for Server Components and Route Handlers.
// These functions call the database — never use them in client components
// or in middleware (which runs on the Edge Runtime without DB access).
import { headers } from "next/headers";
import { auth } from "./auth";

/**
 * Returns the current session, or null if the user is not logged in.
 * Safe to call anywhere on the server (Server Components, Route Handlers).
 *
 * @example
 * const session = await getSession()
 * if (!session) redirect("/login")
 * console.log(session.user.email)
 */
export async function getSession() {
  // better-auth reads the session cookie from the incoming request headers.
  // We must pass `await headers()` — a Next.js API to get the current request's headers.
  return auth.api.getSession({ headers: await headers() });
}

/**
 * Returns the current session, or throws if the user is not logged in.
 * Use in API Route Handlers that require authentication.
 *
 * @example
 * const session = await requireSession().catch(() => null)
 * if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
 */
export async function requireSession() {
  const session = await getSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}
