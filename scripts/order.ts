import "dotenv/config";
import { db } from "../lib/db";
import { reconcile } from "../lib/payments";
const [command, id] = process.argv.slice(2);
if (!id || !["status", "reconcile", "resend"].includes(command))
  throw Error("Использование: npm run order -- status|reconcile|resend НОМЕР");
if (command === "reconcile") await reconcile(id);
if (command === "resend")
  await db.outbox.updateMany({
    where: { key: `purchase:${id}` },
    data: {
      sentAt: null,
      body: `Доступ к покупке подтверждён. Войти: ${process.env.APP_URL}/login`,
    },
  });
const o = await db.order.findUnique({
  where: { id },
  select: { id: true, status: true, amount: true, currency: true, mode: true },
});
console.log(o);
await db.$disconnect();
