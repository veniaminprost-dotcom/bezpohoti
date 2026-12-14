import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "./db";
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const secret = () => {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error("AUTH_SECRET не настроен");
  return s;
};
export const hash = (s: string) =>
  createHmac("sha256", secret()).update(s).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export const equal = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export async function session(req: NextRequest, required = true) {
  const raw = req.cookies.get("reader_session")?.value;
  const s = raw
    ? await db.session.findUnique({
        where: { id: hash(raw) },
        include: { user: true },
      })
    : null;
  if (!s || s.expiresAt < new Date()) {
    if (required) throw new HttpError(401, "Войдите, чтобы продолжить чтение");
    return null;
  }
  return s;
}
export async function entitlement(userId: string) {
  return db.entitlement.findFirst({
    where: { userId, active: true, bookId: "bez-pohoti" },
  });
}
export function origin(req: NextRequest) {
  const allowed = new URL(process.env.APP_URL || "http://localhost:3000");
  const o = req.headers.get("origin");
  if (!o || o !== allowed.origin)
    throw new HttpError(403, "Обновите страницу и повторите действие");
}
export async function csrf(req: NextRequest) {
  origin(req);
  const s = await session(req);
  if (!equal(req.headers.get("x-csrf-token") || "", s!.csrf))
    throw new HttpError(403, "Обновите страницу и повторите действие");
  return s!;
}
export async function limit(key: string, max: number, seconds: number) {
  const bucket = Math.floor(Date.now() / 1000 / seconds);
  const id = hash(`${key}:${bucket}`);
  const r = await db.rateLimit.upsert({
    where: { id },
    create: {
      id,
      count: 1,
      expiresAt: new Date((bucket + 1) * seconds * 1000),
    },
    update: { count: { increment: 1 } },
  });
  if (r.count > max)
    throw new HttpError(
      429,
      "Слишком много запросов. Подождите немного и повторите.",
    );
}
export const ip = (req: NextRequest) =>
  process.env.TRUST_PROXY === "true"
    ? req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local"
    : "local";
export const mockEnabled = () =>
  process.env.PAYMENT_MODE === "mock" && process.env.NODE_ENV !== "production";
