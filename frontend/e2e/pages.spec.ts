import { expect, test } from "@playwright/test";
import path from "node:path";
import { readPages } from "./pdf";

const FIVE = path.join(__dirname, "fixtures", "five-pages.pdf");
const PROTECTED = path.join(__dirname, "fixtures", "protected.pdf");
const sheet = (n: number) => new RegExp(`^Страница ${n}(,|$)`);

test("rotate, delete and reorder pages, then download the result", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Выбрать файлы").setInputFiles(FIVE);
  await page
    .getByRole("navigation", { name: "Продолжить с этим файлом" })
    .getByRole("link", { name: "Удалить и повернуть страницы" })
    .click();
  await expect(page.getByRole("button", { name: sheet(5) })).toBeVisible();

  await page.getByRole("button", { name: sheet(1) }).click();
  await page.getByRole("button", { name: "Повернуть вправо" }).click();
  await page.getByRole("button", { name: sheet(1) }).click();
  await page.getByRole("button", { name: sheet(3) }).click();
  await page.getByRole("button", { name: "Удалить", exact: true }).click();
  await expect(page.getByRole("button", { name: sheet(3) })).toHaveCount(0);

  // Move page 2 to the front with the keyboard (the same sortable list as dragging).
  await page.getByRole("button", { name: sheet(2) }).focus();
  for (const key of ["Space", "ArrowLeft", "Space"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(250); // dnd-kit measures positions between steps
  }
  await expect(page.getByRole("button", { name: sheet(2) })).toContainText(/^1/);

  await page.getByRole("button", { name: "Сохранить" }).click();
  const result = page.getByTestId("result-card");
  await expect(result).toContainText("five-pages_edited.pdf");
  const href = await result.getByRole("link", { name: "Скачать" }).getAttribute("href");
  expect(await readPages(page.request, href!)).toEqual([
    { title: "Страница 2", rotate: 0 },
    { title: "Страница 1", rotate: 90 },
    { title: "Страница 4", rotate: 0 },
    { title: "Страница 5", rotate: 0 },
  ]);
});

test("a protected PDF asks for its password before showing pages", async ({ page }) => {
  await page.goto("/pages");
  await page.getByLabel("Выбрать файлы").setInputFiles(PROTECTED);
  await expect(page.getByText("Файл защищён паролем")).toBeVisible();
  await page.getByLabel("Пароль").fill("1234");
  await page.getByRole("button", { name: "Открыть файл" }).click();
  await expect(page.getByRole("button", { name: sheet(5) })).toBeVisible();
});
