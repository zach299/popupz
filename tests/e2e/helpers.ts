import { expect, type Page } from "@playwright/test";

/** Dev-only sign in (requires ALLOW_DEV_AUTH=true on the server). */
export async function devSignIn(page: Page, email: string) {
  await page.goto("/login");
  await page.fill("#dev-email", email);
  await page.locator('button:visible:has-text("Continue")').last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
}

/** Collects uncaught page errors so each test can assert there were none. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return {
    errors,
    expectNone: () => expect(errors, errors.join("\n")).toEqual([]),
  };
}
