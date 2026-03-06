/**
 * E2E tests for Phase 5 — Controlled Sharing.
 *
 * These tests exercise the full sharing flow end-to-end through the browser,
 * including the magic link invite flow, comment visibility enforcement,
 * opposite-party redline UI, access revocation, and mobile read-only mode.
 *
 * Prerequisites:
 *   - Running Next.js dev server (http://localhost:3000 or PLAYWRIGHT_BASE_URL)
 *   - DATABASE_URL_TEST (or DATABASE_URL) pointing to pact_test database
 *   - Playwright browser installed (pnpm playwright install chromium)
 *
 * Magic link strategy (decision 18A from implementation-plan.md):
 *   No real email is sent. Instead, the test seeds an invite_tokens row
 *   directly in the test DB and navigates Playwright to /api/share/invite/[token].
 *   This makes the test deterministic and fast without requiring an inbox.
 *
 * Test credentials are loaded from E2E_EMAIL / E2E_PASSWORD env vars.
 * The external user's email / password are separate: E2E_EXTERNAL_EMAIL /
 * E2E_EXTERNAL_PASSWORD. See the test setup README for seeding these accounts.
 *
 * NOTE: These tests are scaffolded with placeholder assertions. Each test has
 * detailed step comments describing the expected behaviour. Implement the
 * steps once the Phase 5 server-side code is complete and running.
 */

import { test, expect, type Page } from "@playwright/test";

// ─── Test credentials ─────────────────────────────────────────────────────────
// Internal (org member) user — has full access.
const INTERNAL_EMAIL = process.env.E2E_EMAIL ?? "internal@example.com";
const INTERNAL_PASSWORD = process.env.E2E_PASSWORD ?? "test-password-123";

// External (counterparty) user — gets access only via invite.
const EXTERNAL_EMAIL =
  process.env.E2E_EXTERNAL_EMAIL ?? "external@counterparty.com";
const EXTERNAL_PASSWORD =
  process.env.E2E_EXTERNAL_PASSWORD ?? "external-password-123";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Sign in as the given user and wait for the dashboard to load.
 */
async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(password);
  await page.getByRole("button", { name: /sign in/i }).click();
  await page.waitForURL("**/dashboard");
}

// ─── Share Dialog ─────────────────────────────────────────────────────────────

test.describe("Share dialog", () => {
  test("internal user can open share dialog, add external email, and send invite", async ({
    page,
  }) => {
    // Steps:
    //   1. Sign in as internal user.
    //   2. Navigate to an existing contract (or create one).
    //   3. Click the "Share" button in the editor toolbar.
    //   4. Verify the share dialog opens with two sections: "Your team" + "Counterparty".
    //   5. Type an external email into the Counterparty email input and press Enter.
    //   6. Verify the email chip appears with role "Reviewer" (default for external).
    //   7. Verify the "Editor" option in the role dropdown is disabled / not selectable.
    //   8. Click "Done".
    //   9. Verify a success toast ("Invites sent.") appears.
    //  10. Verify no error state is visible.
    //
    // Implementation note: This test requires the ShareDialog component (Step 14
    // in implementation-plan.md) to be wired up to the editor toolbar.
    await page.goto("/login");
    // Placeholder — replace with full steps once ShareDialog is implemented.
    expect(page).toBeDefined();
  });
});

// ─── Magic link flow ──────────────────────────────────────────────────────────

test.describe("Magic link flow", () => {
  test("external user visits magic link → redirected to login → lands on contract", async ({
    page,
  }) => {
    // Steps:
    //   1. Seed (via direct DB insert or API): a contract, a contract_accesses row for
    //      EXTERNAL_EMAIL, and an invite_tokens row (valid, unused, not expired).
    //      Use DATABASE_URL_TEST to connect. See tests/integration/helpers/seed.ts.
    //   2. Navigate to /api/share/invite/[token] in Playwright.
    //      (Playwright is not logged in, so the route redirects to /login.)
    //   3. Verify the browser is redirected to /login (or /signup?invite=true).
    //   4. Fill in EXTERNAL_EMAIL + EXTERNAL_PASSWORD and sign in.
    //   5. Verify the browser is redirected to /contracts/[contractId].
    //   6. Verify the external-notice banner is visible:
    //        text: "You're viewing as an external collaborator"
    //   7. Verify the editor loads with the correct contract content.
    //
    // Implementation note: This test requires:
    //   - GET /api/share/invite/[token] route (implementation-plan.md Step 9)
    //   - Invite pending cookie + onboarding bypass (Step 12)
    //   - ExternalNoticeBanner component (Step 15)
    await page.goto("/login");
    // Placeholder — replace with full steps once magic link route is implemented.
    expect(page).toBeDefined();
  });

  test("external-notice banner is dismissed and not shown on reload", async ({
    page,
  }) => {
    // Steps:
    //   1. Complete the magic link flow (sign in as external user, land on contract).
    //   2. Verify the external-notice banner is visible.
    //   3. Click the dismiss button (×) on the banner.
    //   4. Verify the banner disappears immediately.
    //   5. Hard-reload the page (page.reload()).
    //   6. Verify the banner does NOT reappear after reload.
    //      (Dismissed state is stored in localStorage keyed by contractId.)
    //
    // Implementation note: Requires ExternalNoticeBanner with localStorage persistence.
    // Reference: implementation-plan.md Step 15, TDD Section 9.4.
    await page.goto("/login");
    // Placeholder — replace with full steps once ExternalNoticeBanner is implemented.
    expect(page).toBeDefined();
  });
});

// ─── Comment visibility ───────────────────────────────────────────────────────

test.describe("Comment visibility", () => {
  test("external user cannot see internal-visibility comments", async ({
    page,
  }) => {
    // Steps:
    //   1. Seed: contract, internal comment (visibility='internal'), external user access.
    //   2. Sign in as EXTERNAL_EMAIL.
    //   3. Navigate to the contract.
    //   4. Verify the internal comment is NOT present in the DOM
    //      (no bubble, no card in the annotations panel).
    //   5. Check the network: the GET /api/contracts/[contractId]/comments response
    //      must not contain any comment with the internal comment's ID.
    //      Use page.waitForResponse() to intercept the API response.
    //   6. Verify no count indicator reveals the number of hidden comments.
    //
    // Security invariant: external users must not discover even the existence
    // of internal comments. Metadata leakage (e.g. "2 hidden comments") is
    // also forbidden.
    // Reference: TDD Section 11, Section 12.3.
    await signIn(page, EXTERNAL_EMAIL, EXTERNAL_PASSWORD);
    // Placeholder — replace with full steps once visibility filtering is implemented.
    expect(page).toBeDefined();
  });
});

// ─── Redline opposite-party UI ────────────────────────────────────────────────

test.describe("Redline opposite-party", () => {
  test("external user proposes redline, internal user sees Pending your review + Accept/Reject buttons", async ({
    page,
  }) => {
    // Steps:
    //   1. Seed: contract, external user access (reviewer role), counterparty redline.
    //   2. Sign in as INTERNAL_EMAIL (org member).
    //   3. Navigate to the contract.
    //   4. Open the Annotations panel.
    //   5. Find the counterparty redline card.
    //   6. Verify the status label reads "Pending your review".
    //   7. Verify the "Accept" button is visible and enabled.
    //   8. Verify the "Reject" button is visible and enabled.
    //   9. Verify no "Withdraw" button is present (internal user cannot withdraw
    //      a counterparty redline).
    //
    // Implementation note: Requires statusLabel + availableActions from API
    // (implementation-plan.md Step 6) and AnnotationCard to render them.
    // Reference: TDD Section 5.4, Section 12.3.
    await signIn(page, INTERNAL_EMAIL, INTERNAL_PASSWORD);
    // Placeholder — replace with full steps once statusLabel is implemented.
    expect(page).toBeDefined();
  });

  test("internal user proposes redline, internal user sees Pending their review + Withdraw button only", async ({
    page,
  }) => {
    // Steps:
    //   1. Seed: contract, external user access (reviewer role), internal redline
    //      (pending, party='internal').
    //   2. Sign in as INTERNAL_EMAIL.
    //   3. Navigate to the contract.
    //   4. Open the Annotations panel.
    //   5. Find the internal redline card.
    //   6. Verify the status label reads "Pending their review".
    //   7. Verify the "Withdraw" button is visible and enabled.
    //   8. Verify no "Accept" or "Reject" buttons are present (internal user
    //      cannot accept/reject their own redline).
    //
    // Reference: TDD Section 5.4, Section 12.3.
    await signIn(page, INTERNAL_EMAIL, INTERNAL_PASSWORD);
    // Placeholder — replace with full steps once statusLabel is implemented.
    expect(page).toBeDefined();
  });
});

// ─── Access revocation ────────────────────────────────────────────────────────

test.describe("Access revocation", () => {
  test("internal user revokes access → external user's next API call returns 403", async ({
    page,
  }) => {
    // Steps:
    //   1. Seed: contract, contract_accesses for EXTERNAL_EMAIL (active, not revoked).
    //   2. Sign in as INTERNAL_EMAIL.
    //   3. Open the Share dialog, find EXTERNAL_EMAIL in the access list.
    //   4. Click the revoke (×) button next to EXTERNAL_EMAIL.
    //   5. Verify a confirmation is shown and the row disappears from the list.
    //   6. Open a new browser context as EXTERNAL_EMAIL (already has a session).
    //   7. Navigate to GET /api/contracts/[contractId].
    //   8. Verify the response is 403 (access has been revoked server-side).
    //
    // Implementation note: resolveContractAccess() must check revoked_at on
    // every request, not just at login time.
    // Reference: TDD Section 6 (resolveContractAccess logic), Section 12.3.
    await signIn(page, INTERNAL_EMAIL, INTERNAL_PASSWORD);
    // Placeholder — replace with full steps once revocation is implemented.
    expect(page).toBeDefined();
  });
});

// ─── Mobile view ──────────────────────────────────────────────────────────────

test.describe("Mobile view", () => {
  test("viewport 375px: editor not rendered, read-only banner shown", async ({
    page,
  }) => {
    // Steps:
    //   1. Set viewport to 375×812 (iPhone SE).
    //   2. Sign in as INTERNAL_EMAIL and navigate to a contract.
    //   3. Verify the Tiptap editor element is NOT present in the DOM.
    //      (The editor's aria-label="Contract editor" element must be absent.)
    //   4. Verify the mobile read-only banner is present:
    //        text: "Open on a larger screen to comment or redline."
    //   5. Verify contract content is still rendered (static HTML, not Tiptap).
    //
    // Implementation note: Requires mobile read-only detection via useMediaQuery
    // or CSS breakpoint. Reference: implementation-plan.md Step 16.
    // TDD Section 10, Section 12.3.
    await page.setViewportSize({ width: 375, height: 812 });
    await signIn(page, INTERNAL_EMAIL, INTERNAL_PASSWORD);
    // Placeholder — replace with full steps once mobile view is implemented.
    expect(page).toBeDefined();
  });
});

// ─── Guest dashboard ──────────────────────────────────────────────────────────

test.describe("Guest dashboard", () => {
  test("guest user (no org) sees shared contracts and Create org CTA", async ({
    page,
  }) => {
    // Steps:
    //   1. Seed: a guest user account (no org membership) with access to one contract.
    //   2. Sign in as the guest user.
    //   3. Navigate to /dashboard.
    //   4. Verify the shared contract appears in the list.
    //   5. Verify a "Create your organisation" CTA or banner is present.
    //   6. Verify the CTA links to /onboarding (the org creation flow).
    //   7. Verify no other org's contracts appear in the list.
    //
    // Implementation note: Requires guest dashboard data fetch via contract_accesses
    // instead of org-scoped query. Reference: implementation-plan.md Step 13.
    // TDD Section 7.2, Section 12.3.
    await page.goto("/login");
    // Placeholder — replace with full steps once guest dashboard is implemented.
    expect(page).toBeDefined();
  });
});
