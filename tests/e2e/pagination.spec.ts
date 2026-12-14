import "dotenv/config";
import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, createHmac } from "node:crypto";
const db = new PrismaClient();
test.afterAll(() => db.$disconnect());
test("все страницы без потерь на 16 и 32 px", async ({
  page,
  context,
}, info) => {
  test.setTimeout(300000);
  const raw = randomBytes(32).toString("hex");
  const user = await db.user.create({
    data: {
      email: `pagination-${info.project.name}-${Date.now()}@example.test`,
    },
  });
  const order = await db.order.create({
    data: { userId: user.id, mode: "mock", status: "succeeded" },
  });
  await db.entitlement.create({
    data: { userId: user.id, orderId: order.id, copyCode: "МТ·TEST" },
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
  await page.setViewportSize({ width: 390, height: 844 });
  for (const size of [16, 32]) {
    await page.addInitScript(
      (size) =>
        localStorage.setItem(
          "readerSettings",
          JSON.stringify({
            size,
            line: 1.6,
            width: 64,
            serif: true,
            theme: "paper",
            mode: "pages",
            motion: false,
          }),
        ),
      size,
    );
    for (let number = 2; number <= 56; number++) {
      await page.goto(`/read?page=${number}`);
      await expect(page.locator("article [data-block]").first()).toBeVisible();
      await expect(page.getByText("Открываем страницу…")).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(80);
      const expected = await page.evaluate(
        async (n) =>
          (
            await fetch(`/api/reader/pages/${n}`).then((r) => r.json())
          ).fragments
            .map((f: { text: string }) => f.text || "\u00a0")
            .join(""),
        number,
      );
      let actual = "";
      for (let screen = 0; screen < 100; screen++) {
        actual += await page
          .locator("article [data-block]")
          .evaluateAll((els) => els.map((e) => e.textContent).join(""));
        const label = await page.locator("footer small").textContent();
        const parts = label?.match(/Экран (\d+) из (\d+)/);
        expect(!!parts).toBe(true);
        if (parts![1] === parts![2]) break;
        await page.getByRole("button", { name: "Следующий экран" }).click();
        await page.waitForTimeout(20);
      }
      expect(actual === expected, `Страница ${number}, кегль ${size}`).toBe(
        true,
      );
    }
  }
});
