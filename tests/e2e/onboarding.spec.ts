import { expect, test } from "@playwright/test";
import { devSignIn, trackErrors } from "./helpers";

test("a new user onboards and lands in the popup builder", async ({ page }) => {
  const errs = trackErrors(page);
  await devSignIn(page, `e2e-${Date.now()}@example.com`);
  await page.waitForURL(/onboarding/);
  await page.fill("#name", "Contoso Research (e2e)");
  await page.fill("#website", "contoso.example");
  await page.locator('button:visible:has-text("Continue")').click();

  await page.waitForURL(/welcome/);
  // Brand discovery runs against an unreachable fictional domain and falls back to defaults.
  await page.locator('button:visible:has-text("Looks good")').click({ timeout: 60_000 });
  await expect(page.getByText("Your SMS newsletter")).toBeVisible();
  await page.locator('button:visible:has-text("Continue")').click();
  await expect(page.getByText("Design your first popup")).toBeVisible();
  await page.locator('button:visible:has-text("Generate with AI")').click();

  await page.waitForURL(/\/builder\//, { timeout: 90_000 });
  await expect(page.getByRole("tab", { name: "Consent" })).toBeVisible();
  // The live preview renders the widget inside a shadow root.
  await expect(page.locator("input[type=checkbox]").first()).toBeAttached();
  errs.expectNone();
});
