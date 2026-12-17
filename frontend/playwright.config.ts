import { defineConfig, devices } from "@playwright/test";

const CI = !!process.env.CI;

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
