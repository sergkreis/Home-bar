import { expect, test, type Page } from "@playwright/test";

async function confirmAgeIfShown(page: Page) {
  const hasConfirmedAge = await page.evaluate(
    () => window.localStorage.getItem("domashniy-bar:age-confirmed") === "true",
  );

  if (hasConfirmedAge) {
    return;
  }

  const confirmAgeButton = page.getByRole("button", { name: "Мне есть 18" });
  await expect(confirmAgeButton).toBeVisible();
  await confirmAgeButton.click();
}

test("privacy policy is visible before age confirmation, on guest account, and before login", async ({ page }) => {
  await page.goto("/");
  const privacy = page.getByRole("link", { name: /Политика конфиденциальности/ });
  await expect(page.getByRole("button", { name: "Мне есть 18" })).toBeVisible();
  await expect(privacy).toBeVisible();
  await page.getByRole("button", { name: "Мне есть 18" }).click();
  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();
  await page.getByRole("button", { name: "Открыть настройки аккаунта" }).click();
  await expect(privacy).toBeVisible();
  const signIn = page.getByRole("button", { name: "Войти или создать аккаунт" });
  if (await signIn.isVisible()) {
    await signIn.click();
    await expect(page.getByRole("dialog").getByRole("link", { name: /Политика конфиденциальности/ })).toBeVisible();
  }
});

test("home page supports the core mobile flow", async ({ page }) => {
  await page.goto("/");
  await confirmAgeIfShown(page);

  await expect(page.getByText("Домашний бар")).toBeVisible();
  await expect(page.getByText("Что можно смешать из того, что есть дома?")).toBeVisible();
  await expect(page.getByText("Аккаунт можно создать позже")).toBeVisible();

  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();

  await expect(page.getByText("Быстрый выбор")).toBeVisible();

  await page.getByRole("button", { name: /Что-то свежее/ }).click();
  await expect(page.getByText("Фильтр рецептов")).toBeVisible();

  await page.getByRole("button", { name: "Перейти на вкладку Бар" }).click();
  await expect(page.getByPlaceholder("Поиск по бутылкам, сокам и ингредиентам")).toBeVisible();

  await page.getByPlaceholder("Поиск по бутылкам, сокам и ингредиентам").fill("джин");
  await expect(page.getByText("Джин", { exact: true }).first()).toBeVisible();
});

test("saved starter bar opens the main app after reload", async ({ page }) => {
  await page.goto("/");
  await confirmAgeIfShown(page);

  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();
  await expect(page.getByText("Быстрый выбор")).toBeVisible();

  await page.reload();

  await expect(page.getByText("Быстрый выбор")).toBeVisible();
  await expect(page.getByText("Что можно смешать из того, что есть дома?")).toBeHidden();
});

test("account entry opens the current sync account flow", async ({ page }) => {
  await page.goto("/");
  await confirmAgeIfShown(page);

  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();
  await expect(page.getByText("Быстрый выбор")).toBeVisible();

  const openAuthButton = page.getByRole("button", { name: "Открыть вход в аккаунт" });

  if (await openAuthButton.isVisible()) {
    await openAuthButton.click();
    await expect(page.getByText("Вход откроет бар и избранное именно из аккаунта.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Войти" })).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();

    const passwordInput = page.getByRole("textbox", { name: "Пароль" });
    await expect(passwordInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Показать пароль" }).click();
    await expect(passwordInput).not.toHaveAttribute("type", "password");
    return;
  }

  await expect(page.getByText("Локально")).toBeVisible();
});

test("cocktail routes support browser back and direct links", async ({ page }) => {
  await page.goto("/");
  await confirmAgeIfShown(page);

  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();
  await expect(page).toHaveURL(/\/today$/);

  await page.getByRole("button", { name: "Открыть Американо", exact: true }).click();
  await expect(page).toHaveURL(/\/cocktails\/americano$/);
  await expect(page.getByText("Американо", { exact: true }).first()).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText("Быстрый выбор")).toBeVisible();

  await page.goto("/cocktails/americano");
  await confirmAgeIfShown(page);
  await expect(page.getByText("Американо", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Вернуться к списку коктейлей" }).click();
  await expect(page).toHaveURL(/\/today$/);
});

test("compact header and navigation fit a 320px phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "small-phone");

  await page.goto("/");
  await confirmAgeIfShown(page);
  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();
  await expect(page.getByText("Быстрый выбор")).toBeVisible();

  const brand = page.getByText("Домашний", { exact: true });
  const favoritesButton = page.getByRole("button", { name: "Перейти на вкладку Любимые" });
  const brandBox = await brand.boundingBox();
  const favoritesBox = await favoritesButton.boundingBox();
  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );

  expect(brandBox?.height).toBeLessThanOrEqual(18);
  expect(favoritesBox?.width).toBeGreaterThan(0);
  expect(horizontalOverflow).toBeLessThanOrEqual(0);
  // Whole lime is required for Caipirinha; starter lime juice does not replace it.
  await expect(page.getByText("почти", { exact: true }).locator("..").getByText("55", { exact: true })).toBeVisible();
  await expect(page.getByText("Любим...", { exact: true })).toHaveCount(0);
});

test("section panels stay readable on a 320px phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "small-phone");

  await page.goto("/");
  await confirmAgeIfShown(page);
  await page.getByRole("button", { name: "Стартовый" }).click();
  await page.getByRole("button", { name: "Подобрать коктейли" }).click();

  const quickChoiceHeading = page.getByRole("heading", {
    name: "Быстрый выбор",
  });
  await expect(quickChoiceHeading).toBeVisible();
  const quickChoiceBox = await quickChoiceHeading.boundingBox();

  await page.getByRole("button", { name: /Что-то свежее/ }).click();

  const filterHeading = page.getByRole("heading", {
    name: "Фильтр рецептов",
  });
  const filterHint = page.getByText(
    "Поиск и настроение влияют на порядок выдачи. Готовые варианты остаются выше.",
  );
  await expect(filterHeading).toBeVisible();
  await expect(filterHint).toBeVisible();

  const viewportWidth = page.viewportSize()?.width ?? 320;
  const visibleBoxes = [
    quickChoiceBox,
    await filterHeading.boundingBox(),
    await filterHint.boundingBox(),
  ];
  for (const box of visibleBoxes) {
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewportWidth);
  }

  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(horizontalOverflow).toBeLessThanOrEqual(0);
});

test("quick choice counts all matching recipes", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("domashniy-bar:age-confirmed", "true");
    localStorage.setItem("domashniy-bar:has-entered-app", "true");
  });
  await page.goto("/today");
  const quick = page.getByRole("button", { name: /Что-то свежее/ });
  const label = await quick.getAttribute("aria-label");
  await quick.click();
  await expect(page.getByText("Фильтр рецептов")).toBeVisible();
  const matches = await page.getByRole("progressbar").count();
  expect(matches).toBeGreaterThan(4);
  expect(label).toContain(`: ${matches} коктейлей`);
});

test("recipe search survives opening a recipe and returning", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("domashniy-bar:age-confirmed", "true");
    localStorage.setItem("domashniy-bar:has-entered-app", "true");
  });
  await page.goto("/recipes");
  const search = page.getByPlaceholder("Найти по названию, базе или ингредиенту");
  await search.fill("Американо");
  await page.getByRole("button", { name: /^Открыть Американо\./ }).first().click();
  await expect(page).toHaveURL(/\/cocktails\/americano$/);
  await page.goBack();
  await expect(search).toHaveValue("Американо");
});
