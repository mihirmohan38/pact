// E2E tests are added per phase.
// Phase 1: editor.spec.ts (load, type, persist)
// Phase 2: comments.spec.ts (visibility enforcement)
// Phase 5: sharing.spec.ts (external link flow)
// Phase 4: redlines.spec.ts (accept/reject)
import { test, expect } from "@playwright/test";

test("placeholder — app loads", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByText("Sign in to Pact")).toBeVisible();
});
