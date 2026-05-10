/**
 * Analytics — minimal client-side event tracker.
 *
 * STUB IMPLEMENTATION. Logs to the browser console in dev and is a no-op
 * everywhere else. The main agent should wire this to the real provider
 * (PostHog / Segment / etc.) when it lands.
 *
 * TODO(main-agent): replace `track()` body with the real analytics call.
 *
 * Why a thin wrapper instead of importing a vendor SDK directly into
 * components: keeps event names + payload shape in one place and lets us
 * swap providers without touching the call sites.
 */

type AnalyticsProperties = Record<string, string | number | boolean | null | undefined>;

export function track(event: string, properties?: AnalyticsProperties): void {
  if (typeof window === "undefined") return;

  // Dev-time visibility — keeps the contract obvious until the real provider lands.
  if (process.env.NODE_ENV !== "production") {
    // eslint-disable-next-line no-console
    console.debug("[analytics]", event, properties ?? {});
  }
}
