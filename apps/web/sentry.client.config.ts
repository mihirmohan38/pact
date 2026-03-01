import * as Sentry from "@sentry/nextjs";

// DSN is required for Sentry to function; skip init if not set (e.g. local dev without .env)
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    // Only enable Sentry in production to avoid noise in development
    enabled: process.env.NODE_ENV === "production",
    tracesSampleRate: 0.2,
    // Replay is useful for debugging editor interactions
    replaysOnErrorSampleRate: 1.0,
    replaysSessionSampleRate: 0.05,
  });
}
