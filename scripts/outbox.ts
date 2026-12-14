import "dotenv/config";
import nodemailer from "nodemailer";
import { db } from "../lib/db";
import { reconcile } from "../lib/payments";
let lastReconcile = 0;
const mail = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "127.0.0.1",
  port: Number(process.env.SMTP_PORT || 1025),
  secure: process.env.SMTP_SECURE === "true",
  ...(process.env.SMTP_USER
    ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } }
    : {}),
});
async function tick() {
  if (Date.now() - lastReconcile > 30000) {
    lastReconcile = Date.now();
    const pending = await db.order.findMany({
      where: { mode: "sandbox", status: "pending" },
      select: { id: true },
      take: 50,
      orderBy: { createdAt: "asc" },
    });
    for (const order of pending) {
      try {
        await reconcile(order.id);
      } catch {
        /* Retain pending state and retry without duplicate payment. */
      }
    }
  }

  const rows = await db.outbox.findMany({
    where: { sentAt: null },
    orderBy: { createdAt: "asc" },
    take: 20,
  });
  for (const row of rows) {
    try {
      await mail.sendMail({
        from: process.env.SMTP_FROM,
        to: row.recipient,
        subject: row.subject,
        text: row.body,
        messageId: `<${row.id}@reader.local>`,
      });
      await db.outbox.update({
        where: { id: row.id },
        data: { sentAt: new Date(), body: "", attempts: { increment: 1 } },
      });
    } catch {
      await db.outbox.update({
        where: { id: row.id },
        data: { attempts: { increment: 1 } },
      });
    }
  }
  await db.rateLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await db.emailChallenge.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 86400000) } },
  });
}
console.log("Почтовый worker запущен. Содержимое писем в журнал не выводится.");
let stopped = false;
process.on("SIGINT", () => {
  stopped = true;
});
while (!stopped) {
  await tick();
  if (process.argv.includes("--once")) break;
  await new Promise((r) => setTimeout(r, 3000));
}
await db.$disconnect();
