import { expect, test } from "@playwright/test";
import { trackErrors } from "./helpers";

test("marketing pages render and legal pages are marked as placeholders", async ({ page }) => {
  const errs = trackErrors(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("newsletter");
  await expect(page.getByText("fictional company")).toBeVisible();

  await page.goto("/pricing");
  await expect(page.getByText("$39").first()).toBeVisible();

  for (const path of ["/privacy", "/terms", "/sms-terms"]) {
    await page.goto(path);
    await expect(page.getByText(/placeholder/i).first()).toBeVisible();
  }
  errs.expectNone();
});
