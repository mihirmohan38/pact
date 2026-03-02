import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";
import { config as loadEnv } from "dotenv";
import { resolve } from "path";

// Next.js loads .env from apps/web/ — explicitly load the monorepo root .env.
// override:false means platform env vars (Vercel, Railway) always win.
loadEnv({ path: resolve(process.cwd(), "../../.env"), override: false });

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
