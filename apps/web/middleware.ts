// Next.js middleware runs on the Edge Runtime — a lightweight V8 environment
// with no Node.js APIs and no database access. This is why we can't call
// auth.api.getSession() here (that would hit the DB). Instead, we do a fast
// cookie presence check: if the session cookie is missing, redirect to login.
//
// The cookie check is a lightweight gate — it does NOT validate the token.
// Full validation happens in getSession() / requireSession() inside route handlers.
// This two-layer approach keeps the middleware fast (no DB round-trip) while
// still protecting routes from unauthenticated requests.
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

// Routes that are accessible without a session.
// "/" is an exact match (landing page). All others use startsWith.
const PUBLIC_EXACT: string[] = ["/"];
const PUBLIC_PREFIXES = [
  "/login",
  "/signup",
  "/api/auth",          // better-auth's own handlers (sign-in, sign-out, OAuth callbacks)
  "/api/waitlist",      // waitlist email capture — no auth needed
  "/share",             // external share links — counterparties don't have accounts
  "/monitoring-tunnel", // Sentry tunnel endpoint (must be reachable without auth)
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Let public routes through without checking for a session.
  // Exact match for "/" to avoid it greedily matching every route.
  if (
    PUBLIC_EXACT.includes(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))
  ) {
    return NextResponse.next();
  }

  // Check for a session cookie. better-auth sets this automatically on sign-in.
  // If it's missing, the user is definitely not logged in — redirect to /login.
  const sessionCookie = getSessionCookie(request);
  if (!sessionCookie) {
    const loginUrl = new URL("/login", request.url);
    // Preserve the intended destination so the login page can redirect back after sign-in.
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Apply this middleware to all routes EXCEPT:
  //   _next/static  — compiled JS/CSS bundles
  //   _next/image   — Next.js image optimizer
  //   favicon.ico   — browser favicon request
  //   image files   — .svg, .png, .jpg, etc.
  // Without this exclusion, middleware would run on every static asset request.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
