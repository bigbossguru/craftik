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
    { name: "chromium-desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit-iphone", use: { ...devices["iPhone 17"] } },
    { name: "chromium-galaxy-s23", use: galaxyS23 },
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
      },
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
    {
      command: "pnpm dev",
      url: "http://localhost:3000",
      reuseExistingServer: !CI,
      timeout: 120_000,
    },
  ],
});
