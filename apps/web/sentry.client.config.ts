// Sentry initialisation for the browser (client) bundle.
// Loaded automatically by @sentry/nextjs when the page first renders in the browser.
//
// NEXT_PUBLIC_SENTRY_DSN must be set in .env for this to have any effect.
// It's a NEXT_PUBLIC_ variable because it needs to be embedded in the client bundle
// (non-NEXT_PUBLIC_ env vars are stripped from the browser bundle by Next.js).
import * as Sentry from "@sentry/nextjs";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    enabled: process.env.NODE_ENV === "production",
    tracesSampleRate: 0.2,
    // Session Replay — records browser interactions on errors for easier debugging.
    // replaysOnErrorSampleRate: 1.0 = replay every session that had an error.
    // replaysSessionSampleRate: 0.05 = replay 5% of normal sessions for performance insight.
    // Keep replaysSessionSampleRate low to avoid Sentry quota blowout.
    replaysOnErrorSampleRate: 1.0,
    replaysSessionSampleRate: 0.05,
  });
}
