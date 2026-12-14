import "dotenv/config";
import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
test.afterAll(() => db.$disconnect());
async function login(page: import("@playwright/test").Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта").fill(email);
  await page.getByRole("button", { name: "Получить код", exact: true }).click();
  await expect(page.getByLabel("Код из письма")).toBeVisible();
  const letter = await db.outbox.findFirstOrThrow({
    where: { recipient: email },
    orderBy: { createdAt: "desc" },
  });
  const code = letter.body.match(/\d{6}/)![0];
  await page.getByLabel("Код из письма").fill(code);
  await page.getByRole("button", { name: "Подтвердить почту" }).click();
  await page.waitForURL("**/checkout");
}
test("публичная выдача закрыта; покупка, чтение, закладка, возврат", async ({
  page,
  request,
}, testInfo) => {
  const unauth = await request.get("/api/reader/pages/3");
  expect(unauth.status()).toBe(401);
  expect((await request.get("/private/book.json")).status()).toBe(404);
  await login(page, `test-${testInfo.project.name}-${Date.now()}@example.test`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Перейти к оплате · 490 ₽" }).click();
  await page.getByRole("button", { name: "Успешная тестовая оплата" }).click();
  await expect(
    page.getByRole("heading", { name: "Книга открыта" }),
  ).toBeVisible();
  const orderId = new URL(page.url()).searchParams.get("order")!;
  await page.getByRole("link", { name: "Читать книгу", exact: true }).click();
  await expect(page.locator("article h1")).toBeVisible();
  await page
    .getByRole("button", { name: "Добавить или снять закладку" })
    .click();
  await expect(
    page.getByRole("button", { name: "Добавить или снять закладку" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Настройки чтения" }).click();
  await page.getByRole("button", { name: "Прокрутка", exact: true }).click();
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  await expect(page.locator("article").first()).toBeVisible();
  const result = await page.evaluate(async (id) => {
    const me = await fetch("/api/me").then((r) => r.json());
    await fetch("/api/demo/payment", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-csrf-token": me.csrf },
      body: JSON.stringify({ orderId: id, action: "refund" }),
    });
    return (await fetch("/api/reader/pages/3")).status;
  }, orderId);
  expect(result).toBe(403);
});
test("предисловие и адаптивные размеры", async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [430, 932],
    [844, 390],
    [768, 1024],
    [1280, 800],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("introSeen", "1"));
    await page.reload();
    await expect(
      page.getByRole("link", { name: "Читать предисловие бесплатно" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      JSON.stringify({width,height,overflow:await page.locator("body *").evaluateAll(els=>els.filter(e=>e.getBoundingClientRect().right>innerWidth+1).map(e=>({tag:e.tagName,cls:e.className,right:e.getBoundingClientRect().right})).slice(0,10))}),
    ).toBe(true);
  }
  await page.goto("/preview");
  await expect(page.locator("article h1")).toHaveText("От автора");
  await page.getByRole("button", { name: "Настройки чтения" }).click();
  await page.getByRole("button", { name: "Прокрутка", exact: true }).click();
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Открыть всю книгу за 490 ₽" }),
  ).toBeVisible();
});
