import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const PDF = path.join(__dirname, "fixtures", "sample.pdf");

test("upload, see the timer, download and delete a file", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Выбрать файлы").setInputFiles(PDF);

  const card = page.getByTestId("file-card").filter({ hasText: "sample.pdf" });
  await expect(card).toBeVisible();
  await expect(card).toContainText(/Удалится через (59:\d\d|1:00:00)/);

  const download = page.waitForEvent("download");
  await card.getByRole("link", { name: "Скачать" }).click();
  expect((await download).suggestedFilename()).toBe("sample.pdf");

  await card.getByRole("button", { name: "Удалить сейчас" }).click();
  await expect(card).toHaveCount(0);
});

test("rejects unsupported files with a clear message", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Выбрать файлы").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await expect(page.getByText("Этот тип файла не поддерживается")).toBeVisible();
});

test("shows the six MVP tools", async ({ page }) => {
  await page.goto("/");
  const tools = page.getByTestId("tool-card");
  await expect(tools).toHaveCount(6);
  for (const title of [
    "Редактор PDF",
    "Фото → PDF",
    "Удалить и повернуть страницы",
    "Пароль на PDF",
    "Создать GIF",
    "Пакетное кадрирование",
  ]) {
    await expect(tools.filter({ hasText: title })).toHaveCount(1);
  }
});

test("first visit: several files at once all stay downloadable", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Выбрать файлы").setInputFiles([
    { name: "one.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(PDF) },
    { name: "two.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(PDF) },
    { name: "three.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(PDF) },
  ]);
  for (const name of ["one.pdf", "two.pdf", "three.pdf"]) {
    const card = page.getByTestId("file-card").filter({ hasText: name });
    await expect(card).toContainText("Удалится через");
    const href = await card.getByRole("link", { name: "Скачать" }).getAttribute("href");
    const response = await page.request.get(href!);
    expect(response.status(), name).toBe(200);
  }
});
