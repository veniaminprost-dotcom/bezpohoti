import { db } from "./db";
import { fragmentsForPage, Source } from "./book-format";
import { HttpError } from "./security";
const metrics = new Map<string, { total: number; before: number[] }>();
export async function currentVersion() {
  const v = await db.bookVersion.findFirst({ where: { active: true } });
  if (!v)
    throw new HttpError(503, "Книга ещё не импортирована. Повторите позже.");
  return v;
}
export async function toc() {
  const v = await currentVersion();
  return db.section.findMany({
    where: { versionId: v.id },
    orderBy: { number: "asc" },
    select: { number: true, title: true, startPage: true },
  });
}
export async function pageContent(number: number, versionId?: string) {
  const v = versionId
    ? await db.bookVersion.findUnique({ where: { id: versionId } })
    : await currentVersion();
  if (!v) throw new HttpError(404, "Редакция не найдена");
  const sections = await db.section.findMany({
    where: {
      versionId: v.id,
      ...(metrics.has(v.id) ? { startPage: { lte: number } } : {}),
    },
    include: { blocks: { orderBy: { position: "asc" } } },
    orderBy: { number: "asc" },
  });
  const book: Source = sections.map((s) => ({
    id: s.number,
    title: s.title,
    access: s.access as "free" | "paid",
    copy: s.copy,
    blocks: s.blocks.map((b) => ({
      id: b.sourceId,
      text: b.text,
      pages: b.pages as [number, number][],
    })),
  }));
  if (!metrics.has(v.id)) {
    let total = 0;
    const before: number[] = [];
    for (let n = 2; n <= 56; n++) {
      before[n] = total;
      total += fragmentsForPage(book, n).reduce(
        (sum, f) => sum + Array.from(f.text).length,
        0,
      );
    }
    metrics.set(v.id, { total, before });
  }
  const metric = metrics.get(v.id)!;
  return {
    totalCharacters: metric.total,
    charactersBefore: metric.before[number],
    bookVersion: v.id,
    pdfPage: number,
    fragments: fragmentsForPage(book, number),
  };
}
