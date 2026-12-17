import { expect, test } from "@playwright/test";
import path from "node:path";

// Runs on the "production" project: the built site from out/, with the headers of public/_headers.
const CAMERA = path.join(__dirname, "fixtures", "doc-camera.y4m");

test.use({
  launchOptions: {
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${CAMERA}`],
  },
});

test("the built site works under its own Content-Security-Policy: camera, detection, previews", async ({ page }) => {
  const refused: string[] = [];
  const collect = (text: string) => /Refused to|Content Security Policy/i.test(text) && refused.push(text);
  page.on("console", (m) => collect(m.text()));
  page.on("worker", (w) => w.on("console", (m) => collect(m.text())));

  const response = await page.goto("/photo-to-pdf");
  expect(response?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  await page.getByRole("button", { name: "Снять камерой" }).click();
  await expect(page.getByRole("button", { name: "Готово (1)" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Готово (1)" }).click();
  await expect(page.getByTestId("scan-page").locator("img")).toBeVisible({ timeout: 30_000 });
  expect(refused).toEqual([]);
});
