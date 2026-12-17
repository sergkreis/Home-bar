import { expect, test } from "@playwright/test";
import { expo } from "../app.json";

test("guest can inspect and cancel separate feedback drafts", async ({ page }) => {
  await page.goto("/");
  for (const name of ["Мне есть 18", "Стартовый", "Подобрать коктейли", "Открыть настройки аккаунта"]) {
    await page.getByRole("button", { name }).click();
  }
  await expect(page.getByText(`Версия ${expo.version}`, { exact: true })).toBeVisible();
  for (const name of ["Сообщить об ошибке", "Предложить улучшение"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByText("Предпросмотр письма")).toBeVisible();
    await expect(page.getByText("Кому: sergkreis@gmail.com")).toBeVisible();
    if (name.startsWith("Сообщить")) {
      await expect(page.getByText(/Код: MANUAL/)).toBeVisible();
    } else {
      await expect(page.getByText(/Что я предлагаю/)).toBeVisible();
      await expect(page.getByText(/Код: MANUAL/)).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Отмена", exact: true }).click();
    await expect(page.getByText("Предпросмотр письма")).toHaveCount(0);
  }
});
