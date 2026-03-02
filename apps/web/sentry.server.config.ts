// Sentry initialisation for the Node.js server runtime.
// Loaded via instrumentation.ts when NEXT_RUNTIME === "nodejs" | "edge".
//
// NEXT_PUBLIC_SENTRY_DSN must be set in .env for this to have any effect.
// Without it, Sentry is silently skipped — no errors thrown at startup.
import * as Sentry from "@sentry/nextjs";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    // Only capture errors in production — avoids noise during development
    // and prevents local test data from polluting the Sentry project.
    enabled: process.env.NODE_ENV === "production",
    // Sample 20% of traces for performance monitoring. Adjust this once you
    // have a sense of traffic volume — lower to reduce Sentry quota usage.
    tracesSampleRate: 0.2,
  });
}
