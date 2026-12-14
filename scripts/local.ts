import "dotenv/config";
import { spawn, spawnSync, ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
const owned: ChildProcess[] = [];
const stop = () => {
  for (const p of owned) p.kill("SIGTERM");
};
process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});
function start(args: string[], binary = process.execPath) {
  const p = spawn(binary, args, { stdio: "inherit", env: process.env });
  owned.push(p);
  return p;
}
function listening(port: number) {
  return new Promise<boolean>((resolve) => {
    const socket = connect({ host: "127.0.0.1", port });
    socket.setTimeout(600);
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
    socket.once("timeout", () => {
      socket.destroy();
      resolve(false);
    });
  });
}
async function wait(port: number) {
  for (let i = 0; i < 60; i++) {
    if (await listening(port)) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Сервис на порту ${port} не запустился`);
}
function run(args: string[]) {
  const r = spawnSync(process.execPath, args, {
    stdio: "inherit",
    env: process.env,
  });
  if (r.status !== 0) throw Error("Команда завершилась с ошибкой");
}
try {
  if (!existsSync(".env"))
    throw Error("Скопируйте .env.example в .env и задайте AUTH_SECRET.");
  if (await listening(3000))
    throw Error(
      "Порт 3000 уже занят. Остановите прежний dev-сервер перед запуском npm run local.",
    );
  if (!(await listening(54329))) {
    start(["--import", "tsx", "scripts/local-db.ts"]);
    await wait(54329);
  }
  run(["node_modules/prisma/build/index.js", "generate"]);
  run(["node_modules/prisma/build/index.js", "migrate", "deploy"]);
  run(["--import", "tsx", "scripts/import-book.ts"]);
  if (!existsSync("public/art/cover-480.webp"))
    run(["--import", "tsx", "scripts/assets.ts"]);
  if (!(await listening(1025)) && existsSync(".runtime/mailpit/mailpit")) {
    start(
      [
        "--listen",
        "127.0.0.1:8025",
        "--smtp",
        "127.0.0.1:1025",
        "--database",
        ".runtime/mailpit.db",
        "--quiet",
      ],
      ".runtime/mailpit/mailpit",
    );
    await wait(1025);
  }
  if (await listening(1025)) start(["--import", "tsx", "scripts/outbox.ts"]);
  else console.log("Запустите Mailpit отдельно, чтобы получать коды входа.");
  const app = start([
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
  ]);
  app.on("exit", () => {
    stop();
    process.exit(0);
  });
  console.log(
    "Сайт: http://localhost:3000 · Почта: http://localhost:8025 · Остановка: Ctrl+C",
  );
} catch (e) {
  stop();
  console.error((e as Error).message);
  process.exit(1);
}
