import { expect, test } from "@playwright/test";
import path from "node:path";

const FIVE = path.join(__dirname, "fixtures", "five-pages.pdf");

test("put a password on a PDF, then take it off", async ({ page }) => {
  await page.goto("/protect");
  await page.getByLabel("Выбрать файлы").setInputFiles(FIVE);
  await page.getByLabel("Пароль", { exact: true }).fill("secret-42");
  await page.getByLabel("Повторите пароль").fill("secret-4");
  await expect(page.getByText("Пароли не совпадают")).toBeVisible();
  await page.getByLabel("Повторите пароль").fill("secret-42");
  await page.getByLabel("Печатать").uncheck();
  await page.getByRole("button", { name: "Поставить пароль" }).click();

  const result = page.getByTestId("result-card");
  await expect(page.getByText("Пароль поставлен")).toBeVisible();
  await expect(result).toContainText("five-pages_protected.pdf");
  const href = await result.getByRole("link", { name: "Скачать" }).getAttribute("href");
  const fileId = href!.split("/").pop();

  await page.goto(`/protect?file=${fileId}`);
  await expect(page.getByRole("heading", { name: "Снять пароль" })).toBeVisible();
  await page.getByLabel("Пароль").fill("0000");
  await page.getByRole("button", { name: "Снять пароль" }).click();
  await expect(page.getByText("Неверный пароль")).toBeVisible();
  await page.getByLabel("Пароль").fill("secret-42");
  await page.getByRole("button", { name: "Снять пароль" }).click();
  await expect(page.getByText("Пароль снят")).toBeVisible();
  await expect(page.getByTestId("result-card")).toContainText("five-pages_protected_unlocked.pdf");
});
