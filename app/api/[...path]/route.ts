import { NextRequest, NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  HttpError,
  hash,
  token,
  equal,
  session,
  entitlement,
  csrf,
  origin,
  limit,
  ip,
  mockEnabled,
} from "@/lib/security";
import { toc, pageContent } from "@/lib/book";
import {
  newOrder,
  webhook,
  reconcile,
  applyPayment,
  refund,
  mode,
} from "@/lib/payments";
export const dynamic = "force-dynamic";
const anchor = z.object({
  bookVersion: z.string().regex(/^[a-f0-9]{64}$/),
  sectionId: z.number().int().min(0).max(22),
  blockId: z.string().max(40),
  offset: z.number().int().nonnegative(),
  pdfPage: z.number().int().min(2).max(56),
  mode: z.enum(["scroll", "pages"]),
});
async function body(req: NextRequest) {
  if (Number(req.headers.get("content-length") || 0) > 10000)
    throw new HttpError(400, "Слишком большой запрос");
  return req.json();
}
const json = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await params).path.join("/"),
      method = req.method;
    if (path === "book/toc" && method === "GET") return json(await toc());
    if (path === "book/preview" && method === "GET")
      return json(await pageContent(2));
    if (path === "me" && method === "GET") {
      const s = await session(req, false);
      return json(
        s
          ? {
              userId: s.userId,
              email: s.user.email,
              csrf: s.csrf,
              access: !!(await entitlement(s.userId)),
              demo: mode() !== "live",
              mock: mockEnabled(),
            }
          : {
              userId: null,
              access: false,
              demo: mode() !== "live",
              mock: mockEnabled(),
            },
      );
    }
    if (path === "auth/request-code" && method === "POST") {
      origin(req);
      await limit(`auth-ip:${ip(req)}`, 20, 600);
      const { email } = z
        .object({
          email: z
            .string()
            .email()
            .max(254)
            .transform((v) => v.trim().toLowerCase()),
        })
        .parse(await body(req));
      await limit(`auth-email:${email}`, 1, 60);
      const id = token(),
        code = String(randomInt(0, 1000000)).padStart(6, "0");
      await db.emailChallenge.create({
        data: {
          id: hash(id),
          email,
          codeHash: hash(`${id}:${code}`),
          expiresAt: new Date(Date.now() + 600000),
        },
      });
      await db.outbox.create({
        data: {
          key: `auth:${hash(id)}`,
          recipient: email,
          subject: "Ваш код для входа",
          body: `Код: ${code}\nДействует 10 минут. Если вы не запрашивали вход, проигнорируйте письмо.`,
        },
      });
      return json({
        challenge: id,
        message: "Код отправлен. Проверьте почту.",
      });
    }
    if (path === "auth/verify-code" && method === "POST") {
      origin(req);
      await limit(`verify:${ip(req)}`, 40, 600);
      const { challenge, code } = z
        .object({
          challenge: z.string().length(64),
          code: z.string().regex(/^\d{6}$/),
        })
        .parse(await body(req));
      const result = await db.$transaction(async (tx) => {
        const id = hash(challenge);
        await tx.$queryRaw`SELECT id FROM "EmailChallenge" WHERE id=${id} FOR UPDATE`;
        const c = await tx.emailChallenge.findUnique({ where: { id } });
        if (!c || c.consumed || c.attempts >= 5 || c.expiresAt < new Date())
          return null;
        await tx.emailChallenge.update({
          where: { id },
          data: { attempts: { increment: 1 } },
        });
        if (!equal(c.codeHash, hash(`${challenge}:${code}`))) return null;
        await tx.emailChallenge.update({
          where: { id },
          data: { consumed: true },
        });
        const user = await tx.user.upsert({
          where: { email: c.email },
          create: { email: c.email },
          update: {},
        });
        const raw = token();
        const old = req.cookies.get("reader_session")?.value;
        if (old) await tx.session.deleteMany({ where: { id: hash(old) } });
        await tx.session.create({
          data: {
            id: hash(raw),
            userId: user.id,
            csrf: token(),
            expiresAt: new Date(Date.now() + 30 * 86400000),
          },
        });
        return raw;
      });
      if (!result)
        throw new HttpError(400, "Код неверен или истёк. Запросите новый код.");
      const r = json({ ok: true });
      r.cookies.set("reader_session", result, {
        httpOnly: true,
        secure: process.env.APP_URL?.startsWith("https:"),
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 86400,
      });
      return r;
    }
    if (path === "auth/logout" && method === "POST") {
      const s = await csrf(req);
      const b = await body(req);
      await db.session.deleteMany({
        where: b.all ? { userId: s.userId } : { id: s.id },
      });
      const r = json({ ok: true });
      r.cookies.delete("reader_session");
      return r;
    }
    if (path === "payments/webhook" && method === "POST") {
      await limit(`webhook:${ip(req)}`, 120, 60);
      await webhook(await body(req));
      return json({ ok: true });
    }
    const s = method === "GET" ? await session(req) : await csrf(req);
    if (!s) throw new HttpError(401, "Войдите");
    if (path === "orders" && method === "POST") {
      await limit(`order:${s.userId}`, 10, 60);
      const o = await newOrder(s.userId);
      return json({
        id: o.id,
        status: o.status,
        url: o.attempts[0].confirmationUrl,
        mock: o.mode === "mock",
      });
    }
    if (path.startsWith("orders/") && method === "GET") {
      const id = path.split("/")[1];
      const o = await db.order.findFirst({ where: { id, userId: s.userId } });
      if (!o) throw new HttpError(404, "Заказ не найден");
      await limit(`status:${s.userId}`, 30, 60);
      if (o.status === "pending") await reconcile(id);
      return json(
        await db.order.findUnique({
          where: { id },
          select: {
            id: true,
            status: true,
            amount: true,
            currency: true,
            mode: true,
          },
        }),
      );
    }
    if (path === "demo/payment" && method === "POST" && mockEnabled()) {
      const { orderId, action } = z
        .object({
          orderId: z.string(),
          action: z.enum(["success", "cancel", "refund", "pending"]),
        })
        .parse(await body(req));
      const o = await db.order.findFirst({
        where: { id: orderId, userId: s.userId, mode: "mock" },
        include: { attempts: true },
      });
      if (!o) throw new HttpError(404, "Заказ не найден");
      if (action === "pending") return json({ ok: true });
      if (action === "refund") {
        await refund(o.id, true, `mock:${o.id}`);
        return json({ ok: true });
      }
      const providerId = `mock-${o.id}`;
      await db.paymentAttempt.update({
        where: { id: o.attempts[0].id },
        data: { providerPaymentId: providerId },
      });
      await applyPayment({
        id: providerId,
        status: action === "success" ? "succeeded" : "canceled",
        paid: action === "success",
        test: true,
        amount: { value: "490.00", currency: "RUB" },
        metadata: { order_id: o.id },
      });
      return json({ ok: true });
    }
    const access = await entitlement(s.userId);
    if (!access)
      throw new HttpError(403, "Для этой страницы нужен доступ к книге");
    if (path.startsWith("reader/pages/") && method === "GET") {
      await limit(`read:${s.userId}`, 240, 60);
      const n = z.coerce
        .number()
        .int()
        .min(2)
        .max(56)
        .parse(path.split("/")[2]);
      const version = req.nextUrl.searchParams.get("version") || undefined;
      if (version && !/^[a-f0-9]{64}$/.test(version))
        throw new HttpError(400, "Неверная редакция");
      return json({
        ...(await pageContent(n, version)),
        copyCode: n === 56 ? null : access.copyCode,
      });
    }
    if (path === "reader/progress" && method === "GET")
      return json(
        await db.progress.findUnique({ where: { userId: s.userId } }),
      );
    if (path === "reader/progress" && method === "PUT") {
      const a = anchor
        .extend({
          revision: z.number().int().nonnegative(),
          sequence: z.number().int().nonnegative(),
        })
        .parse(await body(req));
      if (a.pdfPage === 2) return json({ preview: true });
      await checkAnchor(a);
      const result = await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id=${s.userId} FOR UPDATE`;
        const old = await tx.progress.findUnique({
          where: { userId: s.userId },
        });
        if (
          (old && old.revision !== a.revision) ||
          (old && old.sessionId === s.id && old.sequence >= a.sequence)
        )
          return { conflict: true, progress: old };
        return {
          progress: await tx.progress.upsert({
            where: { userId: s.userId },
            create: { ...a, userId: s.userId, sessionId: s.id, revision: 1 },
            update: { ...a, sessionId: s.id, revision: { increment: 1 } },
          }),
        };
      });
      return json(result, result.conflict ? 409 : 200);
    }
    if (path === "reader/bookmarks" && method === "GET")
      return json(
        await db.bookmark.findMany({
          where: { userId: s.userId },
          orderBy: { pdfPage: "asc" },
        }),
      );
    if (path === "reader/bookmarks" && method === "POST") {
      const a = anchor.parse(await body(req));
      await checkAnchor(a);
      const { mode: _mode, ...data } = a;
      void _mode;
      return json(
        await db.bookmark.upsert({
          where: {
            userId_blockId_offset: {
              userId: s.userId,
              blockId: a.blockId,
              offset: a.offset,
            },
          },
          create: { ...data, userId: s.userId },
          update: {},
        }),
      );
    }
    if (path === "reader/bookmarks" && method === "DELETE") {
      const { id } = z.object({ id: z.string() }).parse(await body(req));
      await db.bookmark.deleteMany({ where: { id, userId: s.userId } });
      return json({ ok: true });
    }
    throw new HttpError(404, "Страница не найдена");
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return json({ error: "Проверьте введённые данные" }, 400);
    return json(
      { error: "Сервис временно недоступен. Попробуйте ещё раз." },
      503,
    );
  }
}
async function checkAnchor(a: z.infer<typeof anchor>) {
  const b = await db.block.findFirst({
    where: {
      sourceId: a.blockId,
      section: { versionId: a.bookVersion, number: a.sectionId },
    },
  });
  if (!b || a.offset > Array.from(b.text).length)
    throw new HttpError(400, "Позиция чтения не найдена");
  const page = await pageContent(a.pdfPage, a.bookVersion);
  if (
    !page.fragments.some(
      (f) =>
        f.id === a.blockId &&
        a.offset >= f.offset &&
        a.offset <= f.offset + Array.from(f.text).length,
    )
  )
    throw new HttpError(400, "Позиция не соответствует странице");
}
export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
