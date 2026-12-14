import "dotenv/config";
import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, createHmac } from "node:crypto";
const db = new PrismaClient();
test.afterAll(() => db.$disconnect());
test("середина страницы 39 восстанавливается после входа, смены режима и кегля", async ({
  page,
  context,
  browser,
}, info) => {
  const raw = randomBytes(32).toString("hex");
  const user = await db.user.create({
    data: { email: `restore-${info.project.name}-${Date.now()}@example.test` },
  });
  const order = await db.order.create({
    data: { userId: user.id, mode: "mock", status: "succeeded" },
  });
  await db.entitlement.create({
    data: { userId: user.id, orderId: order.id, copyCode: "МТ·RESTORE" },
  });
  await db.session.create({
    data: {
      id: createHmac("sha256", process.env.AUTH_SECRET!)
        .update(raw)
        .digest("hex"),
      userId: user.id,
      csrf: randomBytes(32).toString("hex"),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const cookie = {
    name: "reader_session",
    value: raw,
    domain: "localhost",
    path: "/",
    httpOnly: true,
    sameSite: "Lax" as const,
  };
  await context.addCookies([cookie]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/read?page=39");
  await expect(page.locator("article [data-block]").first()).toBeVisible();
  await page.locator('[class*="viewport"]').evaluate((el) => {
    el.scrollTop = 420;
  });
  await page.waitForTimeout(1200);
  const saved = await db.progress.findUniqueOrThrow({
    where: { userId: user.id },
  });
  expect(saved.pdfPage).toBe(39);
  expect(saved.offset > 0).toBe(true);
  await page.goto("/read");
  await expect(page.locator("article [data-block]").first()).toBeVisible();
  await page.waitForTimeout(250);
  const isVisible = () =>
    page.evaluate((a) => {
      const el = Array.from(
        document.querySelectorAll<HTMLElement>("article [data-block]"),
      ).find((el) => el.dataset.block === a.blockId);
      if (!el?.firstChild) return false;
      const offset = a.offset - Number(el.dataset.offset);
      const at = Array.from(el.textContent || "")
        .slice(0, offset)
        .join("").length;
      const range = document.createRange();
      range.setStart(
        el.firstChild,
        Math.min(at, el.firstChild.textContent?.length || 0),
      );
      range.setEnd(
        el.firstChild,
        Math.min(at + 1, el.firstChild.textContent?.length || 0),
      );
      const rect = range.getBoundingClientRect(),
        v = document
          .querySelector('[class*="viewport"]')!
          .getBoundingClientRect();
      return rect.top >= v.top - 2 && rect.bottom <= v.bottom + 2;
    }, saved);
  expect(await isVisible()).toBe(true);
  await page.getByRole("button", { name: "Настройки чтения" }).click();
  await page.getByRole("button", { name: "Страницы", exact: true }).click();
  await page.getByLabel(/Размер текста/).focus();
  await page.keyboard.press("End");
  await page.getByRole("button", { name: "Закрыть", exact: true }).click();
  await page.waitForTimeout(200);
  expect(await isVisible()).toBe(true);
  const second = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  await second.addCookies([cookie]);
  const other = await second.newPage();
  await other.goto("http://localhost:3000/read");
  await expect(other.locator("article [data-block]").first()).toBeVisible();
  expect(await other.locator("footer").textContent()).toContain("Стр. 39");
  await second.close();
});
