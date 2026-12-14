import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
const root = process.cwd();
const stage = resolve(".preview-build");
await rm(stage, { recursive: true, force: true });
await rm("preview-dist", { recursive: true, force: true });
await mkdir(stage + "/app/preview", { recursive: true });
await mkdir(stage + "/components", { recursive: true });
await mkdir(stage + "/lib", { recursive: true });
for (const name of [
  "Landing.tsx",
  "Landing.module.css",
  "Art.tsx",
  "Reader.tsx",
  "Reader.module.css",
])
  await cp("components/" + name, stage + "/components/" + name);
const landing = await readFile(stage + "/components/Landing.tsx", "utf8");
await writeFile(
  stage + "/components/Landing.tsx",
  landing
    .replace(
      "<main inert={intro}>",
      '<main inert={intro}><p className="demo" style={{textAlign: "center"}}>Предварительный просмотр · продажи ещё не открыты</p>',
    )
    .replace(
      "Сейчас работает демонстрационный режим: деньги не списываются.",
      "Продажи ещё не открыты. В этой версии доступно бесплатное предисловие.",
    ),
);
for (const name of ["book-format.ts", "paginate.ts"])
  await cp("lib/" + name, stage + "/lib/" + name);
await cp("public", stage + "/public", { recursive: true });
await cp("preview/data.json", stage + "/lib/preview-data.json");
await cp("app/globals.css", stage + "/app/globals.css");
await cp("app/page.tsx", stage + "/app/page.tsx");
await cp("app/preview/page.tsx", stage + "/app/preview/page.tsx");
await writeFile(
  stage + "/app/layout.tsx",
  (await readFile("app/layout.tsx", "utf8")).replace(
    'export const dynamic = "force-dynamic";',
    "",
  ),
);
const client = await readFile("lib/client.ts", "utf8");
await writeFile(
  stage + "/lib/client.ts",
  client.slice(0, client.indexOf("export async function api")) +
    `
import data from './preview-data.json';
export async function api<T>(path: string, _options: RequestInit = {}, _csrf?: string): Promise<T> {
  if (path === 'me') return { userId: null, access: false, demo: false, mock: false } as T;
  if (path === 'book/toc') return data.toc as T;
  if (path === 'book/preview') return data.page as T;
  throw new Error('В версии для просмотра покупки и вход пока недоступны.');
}
` +
    client.slice(client.indexOf("export const TEASER")),
);
const pages: Record<string, [string, string]> = {
  checkout: [
    "Покупка скоро откроется",
    "Сейчас сайт доступен для предварительного просмотра. Приём платежей ещё не подключён. Вы можете бесплатно прочитать предисловие.",
  ],
  login: [
    "Вход скоро откроется",
    "Это версия для предварительного просмотра. Вход и доступ к полной книге появятся после запуска продаж.",
  ],
  read: [
    "Полная книга",
    "Чтение полной книги откроется после запуска продаж. Сейчас доступно бесплатное предисловие.",
  ],
  "payment/return": [
    "Оплата пока недоступна",
    "Этот сайт ещё не принимает платежи.",
  ],
  help: [
    "Помощь читателю",
    "Откройте предисловие: в читалке можно изменить размер шрифта, тему и режим чтения. Покупки и вход в этой версии пока недоступны.",
  ],
  offer: [
    "Оферта",
    "Продажи ещё не открыты. Условия покупки и реквизиты продавца будут опубликованы перед запуском оплаты.",
  ],
  privacy: [
    "Конфиденциальность",
    "В этой версии нет регистрации и приёма платежей. Настройки чтения и отметка о просмотре вступления сохраняются в браузере на вашем устройстве.",
  ],
  contacts: [
    "Контакты",
    "Контакты поддержки будут опубликованы перед запуском продаж.",
  ],
};
for (const [route, [title, body]] of Object.entries(pages)) {
  await mkdir(stage + "/app/" + route, { recursive: true });
  await writeFile(
    stage + "/app/" + route + "/page.tsx",
    `import Link from 'next/link';
export default function Page() { return <main className="simple"><Link href="/">Без похоти · Марк Тикоцкий</Link><p className="demo">Предварительный просмотр</p><h1>${title}</h1><p>${body}</p><nav><Link href="/preview">Читать предисловие</Link><Link href="/">На главную</Link></nav></main>; }`,
  );
}
await writeFile(
  stage + "/next.config.mjs",
  `export default { output: 'export', trailingSlash: true, images: { unoptimized: true }, turbopack: { root: ${JSON.stringify(root)} } };`,
);
const tsconfig = JSON.parse(await readFile("tsconfig.json", "utf8"));
tsconfig.exclude = ["node_modules"];
await writeFile(stage + "/tsconfig.json", JSON.stringify(tsconfig));
await writeFile(
  stage + "/package.json",
  JSON.stringify({ name: "bez-pohoti-preview", private: true, type: "module" }),
);
const result = spawnSync(
  process.execPath,
  [resolve("node_modules/next/dist/bin/next"), "build", stage],
  { stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } },
);
if (result.status !== 0) process.exit(result.status || 1);
await cp(stage + "/out", "preview-dist", { recursive: true });
console.log("Static preview ready in preview-dist");
