import { expect, test } from "@playwright/test";
import path from "node:path";

import { readSizes } from "./pdf";

const PHOTO = path.join(__dirname, "fixtures", "doc-photo.jpg");
const FLAT = path.join(__dirname, "fixtures", "doc-flat.jpg");
const CAMERA = path.join(__dirname, "fixtures", "doc-camera.y4m");

// Chromium films the fixture through a fake camera; WebKit gets no camera at all.
test.use({
  launchOptions: [
    async ({ browserName }, use) =>
      use(
        browserName === "chromium"
          ? {
              args: [
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                `--use-file-for-fake-video-capture=${CAMERA}`,
              ],
            }
          : {},
      ),
    { scope: "worker" },
  ],
});

test("two photos become a PDF of two A4 pages", async ({ page }) => {
  await page.goto("/photo-to-pdf");
  await page.getByLabel("Выбрать файлы").setInputFiles([PHOTO, FLAT]);
  const sheets = page.getByTestId("scan-page");
  await expect(sheets).toHaveCount(2);
  await expect(sheets.locator("img")).toHaveCount(2, { timeout: 30_000 });

  // Turning a page shows at once on its thumbnail (so nobody turns it twice by mistake).
  const thumb = sheets.first().locator("img");
  const before = await thumb.getAttribute("src");
  await sheets.first().getByRole("button", { name: "Повернуть" }).click();
  await expect(thumb).not.toHaveAttribute("src", before!, { timeout: 15_000 });

  await page.getByRole("button", { name: "Создать PDF (2)" }).click();
  const result = page.getByTestId("result-card");
  await expect(result).toContainText("Документ.pdf", { timeout: 30_000 });
  const href = await result.getByRole("link", { name: "Скачать" }).getAttribute("href");
  const sizes = await readSizes(page.request, href!);
  expect(sizes).toHaveLength(2);
  for (const [w, h] of sizes) expect([w, h].sort()).toEqual([595, 842]);
});

for (const [type, place] of [["ID-карта", "Сторона"], ["Паспорт", "Разворот"]]) {
  test(`${type}: two photos share one A4 sheet`, async ({ page }, info) => {
    await page.goto("/photo-to-pdf");
    await page.getByRole("button", { name: type }).click();
    await page.getByLabel("Выбрать файлы").setInputFiles([PHOTO, FLAT]);
    const sheets = page.getByTestId("scan-page");
    await expect(sheets.locator("img")).toHaveCount(2, { timeout: 30_000 });
    await expect(sheets.nth(1)).toContainText(`Лист 1 · ${place} 2`);
    await expect(page.getByText("Ориентация")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("screen.png"), fullPage: true });

    await page.getByRole("button", { name: "Создать PDF (1 лист A4)" }).click();
    const result = page.getByTestId("result-card");
    await expect(result).toContainText("Документ.pdf", { timeout: 30_000 });
    const href = await result.getByRole("link", { name: "Скачать" }).getAttribute("href");
    const sizes = await readSizes(page.request, href!);
    expect(sizes.map((s) => s.map(Math.round))).toEqual([[595, 842]]);
  });
}

test("a sensor photo of another shape than the video is cropped by its own edges", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium has ImageCapture");
  // Phones film 16:9 but photograph 4:3; this camera also has no flash and refuses to fire it.
  await page.addInitScript(() => {
    ImageCapture.prototype.takePhoto = async (settings) => {
      if (settings?.fillLightMode === "flash") throw new Error("no flash");
      const video = document.querySelector("video")!;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = Math.round(video.videoHeight * 1.34);
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#262c34";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(video, 0, (canvas.height - video.videoHeight) / 2);
      return new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), "image/jpeg", 0.95));
    };
  });
  await page.goto("/photo-to-pdf");
  await page.getByRole("button", { name: "Снять камерой" }).click();
  await expect(page.getByRole("button", { name: "Готово (1)" })).toBeVisible({ timeout: 30_000 });

  const flash = page.getByRole("button", { name: /^Вспышка/ });
  await flash.click();
  await flash.click();
  await expect(flash).toHaveAccessibleName(/Вспышка: вкл/);
  await page.getByRole("button", { name: "Сделать снимок" }).click();
  await expect(page.getByText("Вспышка недоступна в этом браузере")).toBeVisible();
  await expect(flash).toHaveCount(0);

  const cropped = page.waitForRequest((r) => r.url().endsWith("/scan/preview") && !!r.postDataJSON().corners);
  await page.getByRole("button", { name: "Готово (2)" }).click();
  const [[, top]] = (await cropped).postDataJSON().corners;
  expect(top).toBeGreaterThan(0.15); // 0.07 on the video, 0.18 on the taller photo
});

test("a card on a video frame is measured by the server, not by the viewfinder", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium has a fake camera");
  await page.addInitScript(() => Reflect.deleteProperty(window, "ImageCapture"));
  await page.goto("/photo-to-pdf");
  await page.getByRole("button", { name: "ID-карта" }).click();
  await page.getByRole("button", { name: "Снять камерой" }).click();
  await expect(page.getByRole("button", { name: "Готово (1)" })).toBeVisible({ timeout: 30_000 });
  // The viewfinder's quick outline cuts the print near the rounded corners of a card.
  const detect = page.waitForRequest((r) => r.url().endsWith("/scan/detect"), { timeout: 10_000 });
  await page.getByRole("button", { name: "Готово (1)" }).click();
  expect((await detect).postDataJSON().document_type).toBe("id_card");
});

test("the camera finds the sheet and takes the picture by itself", async ({ page, browserName }) => {
  await page.goto("/photo-to-pdf");
  await page.getByRole("button", { name: "Снять камерой" }).click();
  if (browserName !== "chromium") {
    // No camera, or access refused: say so and offer the gallery.
    await expect(page.getByText("Камера недоступна")).toBeVisible();
    await page.getByLabel("Выбрать из галереи").setInputFiles(PHOTO);
  } else {
    await expect(page.getByRole("button", { name: "Готово (1)" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Готово (1)" }).click();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("scan-page")).toHaveCount(1);
  await expect(page.getByTestId("scan-page").locator("img")).toBeVisible({ timeout: 30_000 });
});
