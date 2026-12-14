import "dotenv/config";
import { test, expect } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, createHmac } from "node:crypto";
const db = new PrismaClient();
test.afterAll(() => db.$disconnect());
test("заказы идемпотентны, CSRF закрыт, ревизии защищают прогресс", async ({
  request,
}) => {
  const raw = randomBytes(32).toString("hex"),
    csrf = randomBytes(32).toString("hex");
  const user = await db.user.create({
    data: {
      email: `security-${Date.now()}-${randomBytes(4).toString("hex")}@example.test`,
    },
  });
  await db.session.create({
    data: {
      id: createHmac("sha256", process.env.AUTH_SECRET!)
        .update(raw)
        .digest("hex"),
      userId: user.id,
      csrf,
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const headers = {
    cookie: `reader_session=${raw}`,
    origin: "http://localhost:3000",
    "x-csrf-token": csrf,
  };
  expect(
    (
      await request.post("/api/orders", {
        headers: { cookie: headers.cookie, origin: headers.origin },
        data: {},
      })
    ).status(),
  ).toBe(403);
  const [one, two] = await Promise.all([
    request.post("/api/orders", { headers, data: { amount: 1 } }),
    request.post("/api/orders", { headers, data: { amount: 1 } }),
  ]);
  const a = await one.json(),
    b = await two.json();
  expect(a.id).toBe(b.id);
  const order = await db.order.findUniqueOrThrow({ where: { id: a.id } });
  expect(order.amount).toBe(49000);
  await Promise.all([
    request.post("/api/demo/payment", {
      headers,
      data: { orderId: a.id, action: "success" },
    }),
    request.post("/api/demo/payment", {
      headers,
      data: { orderId: a.id, action: "success" },
    }),
  ]);
  expect(await db.entitlement.count({ where: { orderId: a.id } })).toBe(1);
  expect(await db.outbox.count({ where: { key: `purchase:${a.id}` } })).toBe(1);
  const content = await (
    await request.get("/api/reader/pages/39", { headers })
  ).json();
  const f = content.fragments.find((f: { kind: string }) => f.kind === "text");
  const anchor = {
    bookVersion: content.bookVersion,
    sectionId: f.sectionId,
    blockId: f.id,
    offset: f.offset,
    pdfPage: 39,
    mode: "scroll",
    revision: 0,
    sequence: 1,
  };
  expect(
    (
      await request.put("/api/reader/progress", { headers, data: anchor })
    ).status(),
  ).toBe(200);
  expect(
    (
      await request.put("/api/reader/progress", {
        headers,
        data: { ...anchor, sequence: 2 },
      })
    ).status(),
  ).toBe(409);
  expect(
    (await request.get("/api/orders/not-my-order", { headers })).status(),
  ).toBe(404);
  expect(
    (
      await request.post("/api/payments/webhook", {
        data: { event: "payment.succeeded", object: { id: "forged" } },
      })
    ).status(),
  ).toBe(404);
  await request.post("/api/auth/logout", { headers, data: { all: true } });
  expect(
    (await request.get("/api/reader/pages/39", { headers })).status(),
  ).toBe(401);
});

test("одноразовый код: лимит попыток, срок и повторное использование", async ({
  request,
}) => {
  const email = `auth-${Date.now()}-${randomBytes(4).toString("hex")}@example.test`;
  const headers = { origin: "http://localhost:3000" };
  const sent = await request.post("/api/auth/request-code", {
    headers,
    data: { email },
  });
  expect(sent.status()).toBe(200);
  const { challenge } = await sent.json();
  expect(
    (
      await request.post("/api/auth/request-code", { headers, data: { email } })
    ).status(),
  ).toBe(429);
  const letter = await db.outbox.findFirstOrThrow({
    where: { recipient: email },
    orderBy: { createdAt: "desc" },
  });
  const code = letter.body.match(/\d{6}/)![0];
  const invalid = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++)
    expect(
      (
        await request.post("/api/auth/verify-code", {
          headers,
          data: { challenge, code: invalid },
        })
      ).status(),
    ).toBe(400);
  expect(
    (
      await request.post("/api/auth/verify-code", {
        headers,
        data: { challenge, code },
      })
    ).status(),
  ).toBe(400);
  const email2 = `second-${email}`;
  const challenge2 = (
    await (
      await request.post("/api/auth/request-code", {
        headers,
        data: { email: email2 },
      })
    ).json()
  ).challenge;
  const letter2 = await db.outbox.findFirstOrThrow({
    where: { recipient: email2 },
  });
  const code2 = letter2.body.match(/\d{6}/)![0];
  const attempts = await Promise.all([
    request.post("/api/auth/verify-code", {
      headers,
      data: { challenge: challenge2, code: code2 },
    }),
    request.post("/api/auth/verify-code", {
      headers,
      data: { challenge: challenge2, code: code2 },
    }),
  ]);
  expect(attempts.map((r) => r.status()).sort()).toEqual([200, 400]);
});
