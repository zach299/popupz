import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against a local dev server with mock providers
 * (SIGNAL_MOCK_MODE=true, ALLOW_DEV_AUTH=true). They never touch live SMS,
 * Stripe or CRM accounts. The global setup seeds the fictional demo workspace.
 */
const PORT = Number(process.env.E2E_PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "off", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "pnpm dev",
        url: baseURL,
        reuseExistingServer: true,
        timeout: 180_000,
        env: { SIGNAL_MOCK_MODE: "true", ALLOW_DEV_AUTH: "true", AI_PROVIDER: "mock" },
      },
});
