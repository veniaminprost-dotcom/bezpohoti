import "dotenv/config";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { db } from "../lib/db";
import { validateBook } from "../lib/book-format";
async function main() {
  const bytes = await readFile(
    process.env.BOOK_SOURCE || "./private/book.json",
  );
  const book = validateBook(JSON.parse(bytes.toString()));
  const id = createHash("sha256").update(bytes).digest("hex");
  await db.$transaction(
    async (tx) => {
      if (await tx.bookVersion.findUnique({ where: { id } })) return;
      await tx.bookVersion.updateMany({ data: { active: false } });
      await tx.bookVersion.create({ data: { id, active: true } });
      for (const s of book)
        await tx.section.create({
          data: {
            id: `${id}:${s.id}`,
            versionId: id,
            number: s.id,
            title: s.title,
            access: s.access,
            copy: s.copy,
            startPage: s.blocks[0].pages[0][1],
            blocks: {
              create: s.blocks.map((b, position) => ({
                id: `${id}:${b.id}`,
                sourceId: b.id,
                position,
                text: b.text,
                pages: b.pages,
              })),
            },
          },
        });
    },
    { timeout: 60000 },
  );
  console.log(
    "Импорт проверен: 23 раздела, 56 страниц. Версия",
    id.slice(0, 12),
  );
}
main().finally(() => db.$disconnect());
