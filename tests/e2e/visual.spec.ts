import "dotenv/config";
import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
const db = new PrismaClient();
test.afterAll(() => db.$disconnect());
test("скриншоты главных состояний", async ({ page, context }, info) => {
  test.skip(info.project.name !== "chromium");
  await mkdir("private/screenshots", { recursive: true });
  const raw = randomBytes(32).toString("hex");
  const user = await db.user.create({
    data: { email: `visual-${Date.now()}@example.test` },
  });
  const order = await db.order.create({
    data: { userId: user.id, mode: "mock", status: "succeeded" },
  });
  await db.entitlement.create({
    data: { userId: user.id, orderId: order.id, copyCode: "МТ·PREVIEW" },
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
  for (const [name, width, height] of [
    ["mobile", 390, 844],
    ["desktop", 1440, 900],
  ] as const) {
    await context.clearCookies();
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.evaluate(() => localStorage.removeItem("introSeen"));
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Пропустить", exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: `private/screenshots/${name}-intro.png` });
    await page.getByRole("button", { name: "Пропустить", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Пропустить", exact: true }),
    ).toHaveCount(0);
    await page.screenshot({ path: `private/screenshots/${name}-cover.png` });
    if (name === "mobile") {
      const rect = await page
        .getByRole("link", { name: "Читать предисловие бесплатно" })
        .boundingBox();
      expect(rect!.y + rect!.height < height).toBe(true);
    }
    await page.goto("/checkout");
    await expect(page.getByLabel("Электронная почта")).toBeVisible();
    await page.screenshot({ path: `private/screenshots/${name}-checkout.png` });
    await context.addCookies([
      {
        name: "reader_session",
        value: raw,
        domain: "localhost",
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    await page.goto("/read?page=3");
    await expect(page.locator("article [data-block]").first()).toBeVisible();
    for (const [label, suffix] of [
      ["Страницы", "pages"],
      ["Прокрутка", "scroll"],
    ]) {
      await page.getByRole("button", { name: "Настройки чтения" }).click();
      await page.getByRole("button", { name: label, exact: true }).click();
      await page.getByRole("button", { name: "Закрыть", exact: true }).click();
      await page.screenshot({
        path: `private/screenshots/${name}-reader-${suffix}.png`,
      });
    }
    await page.goto("/read?page=56");
    await expect(
      page.getByRole("button", { name: "Скопировать список" }),
    ).toBeVisible();
    await page.screenshot({
      path: `private/screenshots/${name}-recommendations.png`,
    });
  }
});
