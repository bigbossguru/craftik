import { defineConfig, devices } from "@playwright/test";

const CI = !!process.env.CI;

/** Samsung Galaxy S23 with Samsung Internet, its default browser (Chromium-based).
 * Same screen as the Galaxy S24 profile: 360 x 780 CSS px at 3x. */
const galaxyS23 = {
  ...devices["Galaxy S24"],
  userAgent:
    "Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) " +
    "SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure" },
  projects: [
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /csp\.spec/ },
    { name: "webkit-iphone", use: { ...devices["iPhone 17"] }, testIgnore: /csp\.spec/ },
    { name: "chromium-galaxy-s23", use: galaxyS23, testIgnore: /csp\.spec/ },
    // The built site as the web container serves it, with its real security headers.
    {
      name: "production",
      testMatch: /csp\.spec/,
      use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:3100" },
    },
  ],
  webServer: [
    {
      command: "uv run uvicorn craftik.main:app --port 8000",
      cwd: "../backend",
      url: "http://localhost:8000/api/v1/health",
      env: {
        CRAFTIK_COOKIE_SECURE: "false",
        CRAFTIK_STORAGE_DIR: "storage-e2e",
        CRAFTIK_INLINE_WORKER: "true",
        // every test comes from the same address: the production limits would stop the run
        CRAFTIK_RATE_OPERATIONS_PER_HOUR: "100000",
        CRAFTIK_RATE_STEPS_PER_HOUR: "100000",
        CRAFTIK_RATE_UPLOADS_PER_HOUR: "100000",
      },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
    {
      command: "pnpm build && node e2e/static-server.mjs",
      url: "http://localhost:3100",
      reuseExistingServer: !CI,
      timeout: 300_000,
    },
    {
      command: "pnpm dev",
      url: "http://localhost:3000",
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
