/**
 * E2E tests for the contract editor (Phase 1).
 *
 * Prerequisites:
 *   - Next.js dev server running on http://localhost:3000
 *   - Hocuspocus collab server running on ws://localhost:1234
 *   - DATABASE_URL pointing to a dev database with the editor feature enabled
 *
 * These tests sign in as a test user, exercise the full contract lifecycle
 * through the UI, and verify that content persists across hard reloads.
 *
 * NOTE: These tests require a running backend. They are skipped in CI unless
 * a collab server is explicitly started. See the CI pipeline docs for setup.
 */

import { test, expect, type Page } from "@playwright/test";

// ─── Test credentials ─────────────────────────────────────────────────────────
// Loaded from environment variables so they don't live in source.
// Set E2E_EMAIL and E2E_PASSWORD in your local .env or CI secrets.

const TEST_EMAIL = process.env.E2E_EMAIL ?? "test@example.com";
const TEST_PASSWORD = process.env.E2E_PASSWORD ?? "test-password-123";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Signs in and returns once the dashboard is visible.
 * Reuses the Playwright storage state if already signed in.
 */
async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel(/email/i).fill(TEST_EMAIL);
  await page.getByLabel(/password/i).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: /sign in/i }).click();
  // Dashboard is the post-login destination.
  await page.waitForURL("**/dashboard");
}

/**
 * Opens the New Contract dialog, fills in a unique title, and starts blank.
 * Returns the contract ID extracted from the resulting URL.
 */
async function createBlankContract(page: Page, title: string): Promise<string> {
  await page.getByRole("button", { name: /new contract/i }).click();
  await page.getByLabel(/title/i).fill(title);
  await page.getByRole("button", { name: /start blank/i }).click();

  // Wait until we land on the editor URL.
  await page.waitForURL("**/contracts/**");
  const url = page.url();
  const contractId = url.split("/contracts/").pop() ?? "";
  expect(contractId).toBeTruthy();
  return contractId;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe("Contract editor", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page);
  });

  /**
   * Core persistence test:
   * 1. Create a contract via the dialog
   * 2. Navigate to the editor
   * 3. Type a sentence
   * 4. Hard-reload the page
   * 5. Assert the typed content is still present (Hocuspocus persisted it)
   */
  test("persists typed content across a hard reload", async ({ page }) => {
    const title = `Persistence Test ${Date.now()}`;
    const testSentence = "This is a test sentence for Phase 1 persistence.";

    // Create contract and land on editor.
    await createBlankContract(page, title);

    // Wait for the editor to be ready (connected to Hocuspocus).
    const editorEl = page.locator('[aria-label="Contract editor"]');
    await expect(editorEl).toBeVisible({ timeout: 15_000 });

    // Wait for the "Saved" status indicator — confirms Hocuspocus is connected.
    await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });

    // Click into the editor and type.
    await editorEl.click();
    await page.keyboard.type(testSentence);

    // Give Hocuspocus time to persist (debounced write).
    await page.waitForTimeout(2_000);

    // Hard reload — this is the critical part of the test.
    await page.reload();

    // Wait for editor to reconnect and load persisted content.
    await expect(page.locator('[aria-label="Contract editor"]')).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });

    // Assert the typed content survived the reload.
    await expect(page.locator('[aria-label="Contract editor"]')).toContainText(
      testSentence
    );
  });

  /**
   * Verify the contract appears on the dashboard after creation.
   */
  test("shows new contract in the dashboard list", async ({ page }) => {
    const title = `Dashboard Visibility Test ${Date.now()}`;

    await createBlankContract(page, title);

    // Navigate back to dashboard.
    await page.getByRole("link", { name: /contracts/i }).click();
    await page.waitForURL("**/dashboard");

    await expect(page.getByText(title)).toBeVisible();
  });

  /**
   * Verify the editor toolbar is visible and toolbar buttons are functional.
   */
  test("toolbar renders and bold toggle works", async ({ page }) => {
    const title = `Toolbar Test ${Date.now()}`;
    await createBlankContract(page, title);

    const editorEl = page.locator('[aria-label="Contract editor"]');
    await expect(editorEl).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Saved")).toBeVisible({ timeout: 15_000 });

    // Click the Bold button — it should become active (aria-pressed="true").
    const boldBtn = page.getByRole("button", { name: /bold/i });
    await expect(boldBtn).toBeVisible();
    await boldBtn.click();
    await expect(boldBtn).toHaveAttribute("aria-pressed", "true");

    // Click again to toggle off.
    await boldBtn.click();
    await expect(boldBtn).toHaveAttribute("aria-pressed", "false");
  });
});
