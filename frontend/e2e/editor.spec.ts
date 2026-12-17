import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { readText } from "./pdf";

const CONTRACT = path.join(__dirname, "fixtures", "contract.pdf");
const SCAN = path.join(__dirname, "fixtures", "scan.pdf");

async function open(page: Page, file: string) {
  await page.goto("/edit-pdf");
  await page.getByLabel("Выбрать файлы").setInputFiles(file);
}

async function savedHref(page: Page) {
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText(/Сохранено: contract_edited\.pdf|Сохранено: scan_edited\.pdf/)).toBeVisible({
    timeout: 20_000,
  });
  return (await page.getByRole("link", { name: "Скачать" }).first().getAttribute("href"))!;
}

test("fix a date in a Word PDF", async ({ page, isMobile }) => {
  await open(page, CONTRACT);
  await page.getByRole("button", { name: /^Текст: г\. Москва/ }).click();
  // Phones edit in a bottom panel, desktops right over the line.
  if (isMobile) await expect(page.getByRole("region", { name: "Правка текста" })).toBeVisible();
  const field = page.getByLabel("Текст строки");
  await field.fill((await field.inputValue()).replace("16.12.2026", "17.12.2026"));
  await page.getByRole("button", { name: "Готово" }).click();

  const text = await readText(page.request, await savedHref(page));
  expect(text).toContain("г. Москва 17.12.2026");
  expect(text).not.toContain("16.12.2026");
});

test("add a line of text", async ({ page }) => {
  await open(page, CONTRACT);
  await page.getByRole("button", { name: /^Текст: ДОГОВОР/ }).waitFor();
  await page.getByRole("button", { name: "Добавить текст" }).click();
  const sheet = page.locator("[data-page='0']");
  const box = (await sheet.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.15, box.y + box.height * 0.08);
  await page.getByLabel("Текст", { exact: true }).fill("Согласовано");
  await page.getByRole("button", { name: "Готово" }).click();

  expect(await readText(page.request, await savedHref(page))).toContain("Согласовано");
});

test("patch a date on a scan", async ({ page, isMobile, browserName }) => {
  // Drawing the patch is a drag; WebKit's iPhone emulation does not deliver a mouse drag and
  // cannot emulate touch, so on iPhone this is checked on a real device.
  test.skip(isMobile && browserName === "webkit", "drag not emulated in mobile WebKit");
  await open(page, SCAN);
  await page.getByRole("button", { name: "Заплатка" }).waitFor();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Заплатка" }).click();
  const sheet = page.locator("[data-page='0']");
  const box = (await sheet.boundingBox())!;
  // The date of the scanned contract sits at about 42-51 % across, 12.5-14 % down.
  const from = [box.x + box.width * 0.42, box.y + box.height * 0.122];
  const to = [box.x + box.width * 0.52, box.y + box.height * 0.142];
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps: 5 });
  await page.mouse.up();
  await page.getByLabel("Текст на заплатке").fill("17.12.2026");
  await page.getByRole("button", { name: "Готово" }).click();

  expect(await readText(page.request, await savedHref(page))).toContain("17.12.2026");
});

test("a tap on text over a background image edits the text; images are only selected", async ({ page }) => {
  await open(page, path.join(__dirname, "fixtures", "letterhead.pdf"));
  // The line sits on a full-page background image: the tap must open the line, not delete the image.
  await page.getByRole("button", { name: /^Текст: г\. Москва/ }).click();
  await expect(page.getByLabel("Текст строки")).toBeVisible();
  await page.getByRole("button", { name: "Отмена" }).click();

  const logo = page.getByRole("button", { name: "Картинка документа" });
  await expect(logo).toHaveCount(1); // the background is not offered for deletion
  await logo.click();
  await expect(logo).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Удалить картинку" }).click();
  await expect(page.getByRole("button", { name: "Картинка документа" })).toHaveCount(0);
});
