import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

const nextConfig: NextConfig = {
  experimental: {
    // Required for better-auth server actions
    serverActions: { allowedOrigins: ["localhost:3000"] },
  },
};

export default withSentryConfig(nextConfig, {
  // Sentry build config — upload source maps on CI only
  silent: !process.env.CI,
  disableLogger: true,
  tunnelRoute: "/monitoring-tunnel",
});
