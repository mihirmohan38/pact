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
  "/api/founding-users",// landing CTA: founding-user signup + spots count
  "/api/share",         // magic link resolution — token is the credential
  "/share",             // external share links — counterparties don't have accounts
  "/monitoring-tunnel", // Sentry tunnel endpoint (must be reachable without auth)
];

// ─── Magic link rate limiter ───────────────────────────────────────────────────
// Limits token resolution attempts to 10 per minute per IP.
// In-memory Map is sufficient for single-instance deployments.
//
// BACKLOG: Replace with Redis-backed rate limiter (e.g. @upstash/ratelimit)
// when deploying to multiple instances or Vercel Edge.
const magicLinkRateLimiter = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute

function checkMagicLinkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = magicLinkRateLimiter.get(ip);

  if (!entry || now > entry.resetAt) {
    magicLinkRateLimiter.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true; // allowed
  }

  if (entry.count >= RATE_LIMIT_MAX) {
    return false; // rate limited
  }

  entry.count += 1;
  return true; // allowed
}

// Auth pages that authenticated users should skip past.
// If they already have a session cookie, bounce them straight to /dashboard.
const AUTH_PREFIXES = ["/login", "/signup"];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const sessionCookie = getSessionCookie(request);

  // ── Authenticated user on an auth page → skip to dashboard ────────────────
  // Checked first so logged-in users never see the login/signup form flash.
  if (sessionCookie && AUTH_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // ── Public routes → pass through without session check ────────────────────
  // Exact match for "/" to avoid it greedily matching every route.
  if (
    PUBLIC_EXACT.includes(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))
  ) {
    // Rate limit magic link resolution to prevent UUID brute-force.
    if (pathname.startsWith("/api/share/invite/")) {
      const ip =
        request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        request.headers.get("x-real-ip") ??
        "unknown";
      if (!checkMagicLinkRateLimit(ip)) {
        return new NextResponse("Too many requests. Please try again later.", {
          status: 429,
          headers: { "Retry-After": "60" },
        });
      }
    }

    return NextResponse.next();
  }

  // ── Protected routes → require session cookie ─────────────────────────────
  // If it's missing, the user is definitely not logged in — redirect to /login.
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
