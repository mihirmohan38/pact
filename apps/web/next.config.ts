import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

// apps/web/.env.local is a symlink → root .env (created by pnpm dev:setup).
// Next.js picks it up natively — no dotenv workaround needed.

const nextConfig: NextConfig = {
  // Pino spawns a worker thread for transports (pino-pretty in dev).
  // Next.js's bundler breaks thread-stream's module resolution, so we
  // tell it to leave these packages as native Node.js requires.
  serverExternalPackages: ["pino", "pino-pretty"],
  experimental: {
    // Required for better-auth server actions
    serverActions: {
      allowedOrigins: [
        "localhost:3000",
        "pact-opal.vercel.app",
        "pactapp.ink",
        "www.pactapp.ink",
      ],
    },
  },
};

export default withSentryConfig(nextConfig, {
  // Sentry build config — upload source maps on CI only
  silent: !process.env.CI,
  disableLogger: true,
  tunnelRoute: "/monitoring-tunnel",
});
