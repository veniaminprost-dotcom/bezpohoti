import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { validateBook } from "../lib/book-format";
import { TEASER } from "../lib/client";
const book = validateBook(
  JSON.parse(
    await readFile(process.env.BOOK_SOURCE || "private/book.json", "utf8"),
  ),
);
const samples = book
  .filter((s) => s.access === "paid")
  .flatMap((s) =>
    s.blocks
      .filter((b) => b.text.length > 80 && b.text !== TEASER)
      .map((b) => b.text),
  );
async function files(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const item of await readdir(root, { withFileTypes: true })) {
    const p = path.join(root, item.name);
    if (item.isDirectory()) out.push(...(await files(p)));
    else if (/\.(js|json|map|html|txt)$/.test(p)) out.push(p);
  }
  return out;
}
let count = 0;
for (const root of process.env.BUILD_DIR
  ? [process.env.BUILD_DIR]
  : ["public", ".next/static", ".next/server"])
  for (const file of await files(root)) {
    const content = await readFile(file, "utf8");
    if (
      samples.some(
        (text) =>
          content.includes(text) ||
          content.includes(JSON.stringify(text).slice(1, -1)),
      )
    )
      throw new Error(`Обнаружен неразрешённый текст в сборке: ${file}`);
    count++;
  }
console.log(
  `Проверено ${count} файлов сборки и ${samples.length} платных фрагментов. Неразрешённых совпадений нет. Разрешённый тизер исключён.`,
);
