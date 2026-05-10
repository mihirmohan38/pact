import { defineConfig, devices } from "@playwright/test";

const isCI = !!process.env.CI;

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  ...(isCI ? { workers: 1 } : {}),
  reporter: [["html", { open: "never" }]],

  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "on-first-retry",
  },

  projects: [
    // Only Chromium in CI — Firefox added when suite is stable
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],

  // Playwright manages the server itself. Locally we use `pnpm dev` (turbopack,
  // HMR) and reuse an already-running server if there is one. In CI we use
  // `pnpm start` against the .next build the workflow already produces —
  // faster boot, closer to prod, and CI never reuses a server because each
  // job starts fresh.
  webServer: {
    command: isCI ? "pnpm start" : "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: !isCI,
    // First-compile in dev can be slow; `pnpm start` is fast (<5s) but we
    // leave headroom for slow CI runners.
    timeout: 120_000,
  },
});
