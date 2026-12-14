import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
await mkdir(".runtime", { recursive: true });
const pg = new EmbeddedPostgres({
  databaseDir: ".runtime/postgres",
  user: "reader",
  password: "reader",
  port: 54329,
  persistent: true,
  postgresFlags: ["-h", "127.0.0.1"],
  onLog: () => {},
  onError: () => {},
});
if (!existsSync(".runtime/postgres/PG_VERSION")) await pg.initialise();
await pg.start();
const client = pg.getPgClient();
await client.connect();
if (
  !(await client.query("SELECT 1 FROM pg_database WHERE datname='reader'"))
    .rowCount
)
  await client.query("CREATE DATABASE reader");
await client.end();
console.log("PostgreSQL готова: 127.0.0.1:54329. Остановка: Ctrl+C.");
const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());
await new Promise(() => {});
