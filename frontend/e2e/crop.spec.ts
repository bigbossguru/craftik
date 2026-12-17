import { expect, test } from "@playwright/test";
import path from "node:path";

import { download, pngSize, storedZip } from "./files";

const fx = (name: string) => path.join(__dirname, "fixtures", name);

test("three pictures cropped square into one ZIP", async ({ page }) => {
  await page.goto("/batch-crop");
  await page.getByLabel("Выбрать файлы").setInputFiles([fx("doc-photo.jpg"), fx("doc-flat.jpg"), fx("frame-1.png")]);
  await expect(page.getByTestId("crop-item")).toHaveCount(3);
  await page.getByRole("button", { name: "PNG", exact: true }).click();
  await page.getByRole("button", { name: "Обрезать (3)" }).click();

  const result = page.getByTestId("result-card");
  await expect(result).toContainText("Кадрирование.zip", { timeout: 30_000 });
  const href = await result.getByRole("link", { name: "Скачать" }).getAttribute("href");
  const files = storedZip(await download(page.request, href!));
  expect([...files.keys()].sort()).toEqual(["doc-flat_cropped.png", "doc-photo_cropped.png", "frame-1_cropped.png"]);
  for (const png of files.values()) {
    const [w, h] = pngSize(png);
    expect(w).toBe(h);
  }
});
