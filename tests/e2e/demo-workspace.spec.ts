import { expect, test } from "@playwright/test";
import { devSignIn, trackErrors } from "./helpers";

const WS = "/app/northwind-demo";

test("the seeded issue report shows delivery numbers", async ({ page }) => {
  const errs = trackErrors(page);
  await devSignIn(page, "demo@example.com");
  await page.goto(`${WS}/issues`);
  await page.getByText("Issue #1 — Q3 pipeline velocity").click();
  await expect(page.getByText("Delivered").first()).toBeVisible();
  await expect(page.getByText("Reply STOP to opt out.")).toBeVisible();
  errs.expectNone();
});

test("sending an issue requires typing the exact recipient count (mock provider)", async ({ page }) => {
  const errs = trackErrors(page);
  await devSignIn(page, "demo@example.com");
  await page.goto(`${WS}/issues`);
  await page.getByText("Issue #2 — Forecast accuracy (draft)").click();
  await page.locator('button:visible:has-text("Review & send")').click();

  const dialog = page.getByRole("dialog");
  const label = dialog.getByText(/Type \d+ to confirm the recipient count/);
  await expect(label).toBeVisible();
  const count = (await label.textContent())!.match(/Type (\d+)/)![1]!;
  const sendButton = dialog.getByRole("button", { name: new RegExp(`^Send to ${count}$`) });

  const input = dialog.locator("input[inputmode=numeric]");
  await input.fill(String(Number(count) + 1));
  await expect(sendButton).toBeDisabled();
  await input.fill(count);
  await expect(sendButton).toBeEnabled();
  await sendButton.click();

  await expect(page.getByText("Sending now.")).toBeVisible();
  // The draft composer is replaced by the report once the issue leaves draft.
  await expect(page.locator("h1:visible", { hasText: "Issue #2" })).toBeVisible();
  await expect(page.locator('button:visible:has-text("Review & send")')).toHaveCount(0);
  errs.expectNone();
});

test("the hosted signup page captures a subscriber with separate SMS consent", async ({ page }) => {
  const errs = trackErrors(page);
  await page.goto("/p/northwind-demo/booth");
  const unique = Date.now() % 100;
  await page.getByPlaceholder("First name").fill("Morgan");
  await page.getByPlaceholder("Work email").fill(`booth-${Date.now()}@example.com`);
  await page.getByPlaceholder("Mobile number").fill(`(617) 555-01${String(unique).padStart(2, "0")}`);
  const consent = page.locator("input[type=checkbox]").first();
  await expect(consent).not.toBeChecked(); // never pre-checked
  await consent.check();
  await page.waitForTimeout(3000); // human-speed submission (bot timing check)
  await page.getByRole("button", { name: "Subscribe" }).click();
  await expect(page.getByText("You're almost in.")).toBeVisible();
  errs.expectNone();
});
