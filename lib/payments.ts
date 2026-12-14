import { randomUUID, randomBytes } from "node:crypto";
import { db } from "./db";
import { HttpError, mockEnabled } from "./security";
export const mode = () => process.env.PAYMENT_MODE || "disabled";
function providerConfig() {
  if (mode() !== "sandbox")
    throw new HttpError(
      503,
      "Реальные продажи отключены. Доступен только настроенный тестовый магазин.",
    );
  if (!process.env.YOOKASSA_SHOP_ID || !process.env.YOOKASSA_SECRET_KEY)
    throw new HttpError(503, "Тестовый магазин ещё не подключён");
  return Buffer.from(
    `${process.env.YOOKASSA_SHOP_ID}:${process.env.YOOKASSA_SECRET_KEY}`,
  ).toString("base64");
}
async function provider(path: string, init: RequestInit = {}) {
  const res = await fetch(`https://api.yookassa.ru/v3/${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${providerConfig()}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new HttpError(
      502,
      "Платёжный сервис временно недоступен. Проверьте заказ позже.",
    );
  return res.json();
}
export async function newOrder(userId: string) {
  if (!mockEnabled() && mode() !== "sandbox")
    throw new HttpError(503, "Оплата отключена");
  const order = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} FOR UPDATE`;
    if (await tx.entitlement.findFirst({ where: { userId, active: true } }))
      throw new HttpError(409, "Книга уже открыта");
    const pending = await tx.order.findFirst({
      where: { userId, status: "pending", mode: mode() },
      include: { attempts: true },
    });
    return (
      pending ||
      tx.order.create({
        data: {
          userId,
          mode: mode(),
          attempts: { create: { idempotenceKey: randomUUID() } },
        },
        include: { attempts: true },
      })
    );
  });
  const attempt = order.attempts[0];
  if (!attempt.providerPaymentId && mode() === "sandbox") {
    const p = await provider("payments", {
      method: "POST",
      headers: { "Idempotence-Key": attempt.idempotenceKey },
      body: JSON.stringify({
        amount: { value: "490.00", currency: "RUB" },
        capture: true,
        confirmation: {
          type: "redirect",
          return_url: `${process.env.APP_URL}/payment/return?order=${order.id}`,
        },
        description: "Доступ к электронной книге",
        metadata: { order_id: order.id },
      }),
    });
    if (!p.test) throw new HttpError(502, "Ожидался тестовый платёж");
    await db.paymentAttempt.update({
      where: { id: attempt.id },
      data: {
        providerPaymentId: p.id,
        confirmationUrl: p.confirmation?.confirmation_url,
      },
    });
  }
  return db.order.findUniqueOrThrow({
    where: { id: order.id },
    include: { attempts: true },
  });
}
export type VerifiedPayment = {
  id: string;
  status: string;
  paid: boolean;
  test: boolean;
  amount: { value: string; currency: string };
  metadata: { order_id: string };
  recipient?: { account_id: string };
};
export function validatePayment(
  p: VerifiedPayment,
  order: { id: string; amount: number; currency: string; mode: string },
  providerId: string,
) {
  if (
    p.id !== providerId ||
    p.metadata?.order_id !== order.id ||
    p.amount?.value !== (order.amount / 100).toFixed(2) ||
    p.amount?.currency !== order.currency ||
    p.test !== (order.mode !== "live") ||
    (order.mode === "sandbox" &&
      p.recipient?.account_id !== process.env.YOOKASSA_SHOP_ID)
  )
    throw new HttpError(400, "Данные платежа не совпадают с заказом");
}
export async function applyPayment(p: VerifiedPayment) {
  const attempt = await db.paymentAttempt.findUnique({
    where: { providerPaymentId: p.id },
    include: { order: { include: { user: true } } },
  });
  if (!attempt) throw new HttpError(404, "Заказ не найден");
  validatePayment(p, attempt.order, p.id);
  if (!["succeeded", "canceled"].includes(p.status)) return;
  if (p.status === "succeeded" && !p.paid)
    throw new HttpError(400, "Платёж не подтверждён");
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${attempt.orderId} FOR UPDATE`;
    const fresh = await tx.order.findUniqueOrThrow({
      where: { id: attempt.orderId },
    });
    if (fresh.status === "refunded" || fresh.status === "succeeded") return;
    const eventId = `${p.id}:${p.status}`;
    if (await tx.paymentEvent.findUnique({ where: { id: eventId } })) return;
    await tx.paymentEvent.create({
      data: { id: eventId, attemptId: attempt.id, kind: p.status },
    });
    await tx.paymentAttempt.update({
      where: { id: attempt.id },
      data: { status: p.status },
    });
    await tx.order.update({
      where: { id: attempt.orderId },
      data: { status: p.status },
    });
    if (p.status === "succeeded") {
      await tx.entitlement.upsert({
        where: { orderId: attempt.orderId },
        create: {
          orderId: attempt.orderId,
          userId: attempt.order.userId,
          copyCode: `МТ·${randomBytes(4).toString("hex").toUpperCase()}`,
        },
        update: {},
      });
      await tx.outbox.upsert({
        where: { key: `purchase:${attempt.orderId}` },
        create: {
          key: `purchase:${attempt.orderId}`,
          recipient: attempt.order.user.email,
          subject: "Доступ открыт",
          body: `Ваша покупка подтверждена. Войти: ${process.env.APP_URL}/login`,
        },
        update: {},
      });
    }
  });
}
export async function reconcile(orderId: string) {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { attempts: true },
  });
  if (order.mode === "sandbox" && order.attempts[0].providerPaymentId)
    await applyPayment(
      await provider(`payments/${order.attempts[0].providerPaymentId}`),
    );
}
export async function webhook(data: {
  event?: string;
  object?: { id?: string };
}) {
  if (mode() !== "sandbox") throw new HttpError(404, "Не найдено");
  const id = data.object?.id;
  if (!id || !/^[\w-]{1,100}$/.test(id))
    throw new HttpError(400, "Некорректное уведомление");
  if (data.event?.startsWith("payment."))
    await applyPayment(await provider(`payments/${id}`));
  else if (data.event === "refund.succeeded") {
    const r = await provider(`refunds/${id}`);
    if (r.status !== "succeeded") return;
    const a = await db.paymentAttempt.findUnique({
      where: { providerPaymentId: r.payment_id },
      include: { order: true },
    });
    if (!a) throw new HttpError(404, "Заказ не найден");
    const p = await provider(`payments/${r.payment_id}`);
    validatePayment(p, a.order, r.payment_id);
    if (r.amount.currency !== "RUB")
      throw new HttpError(400, "Валюта возврата не совпадает");
    await refund(a.orderId, r.amount.value === "490.00", id);
  }
}
export async function refund(orderId: string, full: boolean, eventId: string) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${orderId} FOR UPDATE`;
    const a = await tx.paymentAttempt.findFirstOrThrow({ where: { orderId } });
    if (
      await tx.paymentEvent.findUnique({ where: { id: `refund:${eventId}` } })
    )
      return;
    await tx.paymentEvent.create({
      data: {
        id: `refund:${eventId}`,
        attemptId: a.id,
        kind: full ? "refunded" : "manual_review",
      },
    });
    await tx.order.update({
      where: { id: orderId },
      data: { status: full ? "refunded" : "manual_review" },
    });
    if (full)
      await tx.entitlement.updateMany({
        where: { orderId },
        data: { active: false },
      });
  });
}
