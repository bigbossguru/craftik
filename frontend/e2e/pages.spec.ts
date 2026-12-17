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
  // Select with the keyboard: Enter toggles selection, Space picks a page up for moving.
  await page.getByRole("button", { name: sheet(3) }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: sheet(3) })).toHaveAttribute("aria-pressed", "true");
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

test("on a phone, a long press and a drag move a page", async ({ page, isMobile, browserName }) => {
  test.skip(!isMobile, "touch only");
  // WebKit cannot construct Touch objects from a script, so touch is emulated in Chromium.
  test.skip(browserName !== "chromium", "synthetic touch needs Chromium");
  await page.goto("/pages");
  await page.getByLabel("Выбрать файлы").setInputFiles(FIVE);
  const from = page.getByRole("button", { name: sheet(3) });
  const to = page.getByRole("button", { name: sheet(1) });
  await expect(from).toBeVisible();
  const a = (await from.boundingBox())!;
  const b = (await to.boundingBox())!;

  // The order a real phone uses: pointerdown first, then touchstart.
  await from.evaluate((el, { x, y }) => {
    const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new PointerEvent("pointerdown", {
      pointerType: "touch", isPrimary: true, button: 0, buttons: 1, clientX: x, clientY: y, bubbles: true,
    }));
    el.dispatchEvent(new TouchEvent("touchstart", {
      touches: [touch], targetTouches: [touch], changedTouches: [touch], bubbles: true, cancelable: true,
    }));
  }, { x: a.x + a.width / 2, y: a.y + a.height / 2 });
  await page.waitForTimeout(400); // longer than the 250 ms long-press

  const steps = 8;
  for (let i = 1; i <= steps; i += 1) {
    const x = a.x + a.width / 2 + ((b.x - a.x) * i) / steps;
    const y = a.y + a.height / 2 + ((b.y - a.y) * i) / steps;
    await from.evaluate((el, { x, y }) => {
      const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
      // Touch events keep going to the element the touch started on.
      el.dispatchEvent(new TouchEvent("touchmove", {
        touches: [touch], targetTouches: [touch], changedTouches: [touch], bubbles: true, cancelable: true,
      }));
    }, { x, y });
    await page.waitForTimeout(30);
  }
  await from.evaluate((el, { x, y }) => {
    const touch = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
    el.dispatchEvent(new TouchEvent("touchend", {
      touches: [], targetTouches: [], changedTouches: [touch], bubbles: true, cancelable: true,
    }));
  }, { x: b.x + b.width / 2, y: b.y + b.height / 2 });

  await expect(page.getByRole("button", { name: sheet(3) })).toContainText(/^1/);
});
