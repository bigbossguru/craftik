import { expect, test } from "@playwright/test";
import path from "node:path";

import { download, gifFrames } from "./files";

const FRAMES = [1, 2, 3].map((n) => path.join(__dirname, "fixtures", `frame-${n}.png`));

test("three pictures become a boomerang GIF with a longer last frame", async ({ page }) => {
  await page.goto("/gif");
  await page.getByLabel("Выбрать файлы").setInputFiles(FRAMES);
  await expect(page.getByTestId("gif-frame")).toHaveCount(3);
  await page.getByLabel("Пауза кадра 3, секунды").fill("2");
  await page.getByRole("button", { name: "Туда-обратно" }).click();
  await page.getByRole("button", { name: "Создать GIF (3)" }).click();

  await expect(page.getByTestId("gif-preview")).toBeVisible({ timeout: 30_000 });
  const href = await page.getByTestId("result-card").getByRole("link", { name: "Скачать" }).getAttribute("href");
  // there and back again without repeating the ends: 1 2 3 2
  expect(gifFrames(await download(page.request, href!))).toEqual([500, 500, 2000, 500]);
});
