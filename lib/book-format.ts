import { z } from "zod";
export const sourceSchema = z.array(
  z.object({
    id: z.number().int(),
    title: z.string(),
    access: z.enum(["free", "paid"]),
    copy: z.boolean(),
    blocks: z.array(
      z.object({
        id: z.string(),
        text: z.string(),
        pages: z.array(
          z.tuple([
            z.number().int().nonnegative(),
            z.number().int().min(2).max(56),
          ]),
        ),
      }),
    ),
  }),
);
export type Source = z.infer<typeof sourceSchema>;
export type Fragment = {
  id: string;
  sectionId: number;
  title: string;
  copy: boolean;
  text: string;
  offset: number;
  kind: "rubric" | "title" | "subtitle" | "text";
};
export function validateBook(input: unknown): Source {
  const book = sourceSchema.parse(input),
    ids = new Set<string>(),
    pages = new Set<number>();
  let last = 2;
  if (book.length !== 23) throw Error("Ожидается 23 раздела");
  for (const [i, s] of book.entries()) {
    if (
      s.id !== i ||
      s.access !== (i === 0 ? "free" : "paid") ||
      s.copy !== (i === 22)
    )
      throw Error("Неверный порядок или права раздела");
    for (const b of s.blocks) {
      if (ids.has(b.id) || !b.pages.length || b.pages[0][0] !== 0)
        throw Error("Неверный блок");
      ids.add(b.id);
      let offset = -1;
      for (const [o, p] of b.pages) {
        if (
          o <= offset ||
          o > Array.from(b.text).length ||
          p < last ||
          p > last + 1
        )
          throw Error("Неверная карта страниц");
        offset = o;
        last = p;
        pages.add(p);
      }
    }
  }
  if (
    pages.size !== 55 ||
    book[0].blocks[0].pages[0][1] !== 2 ||
    book[1].blocks[0].pages[0][1] !== 3 ||
    book[22].blocks[0].pages[0][1] !== 56
  )
    throw Error("Неполная карта страниц");
  return book;
}
// Offsets in the source are Unicode code points; DOM ranges use UTF-16.
export const toUtf16 = (s: string, n: number) =>
  Array.from(s).slice(0, n).join("").length;
export const toCodePoints = (s: string, n: number) =>
  Array.from(s.slice(0, n)).length;
export function fragmentsForPage(book: Source, page: number): Fragment[] {
  const out: Fragment[] = [];
  for (const s of book)
    for (const [index, b] of s.blocks.entries()) {
      const chars = Array.from(b.text);
      const boundaries = b.pages.map(([offset, p]) => {
        // Move an intra-word print break to the start of the word on both pages.
        while (
          offset > 0 &&
          offset < chars.length &&
          /\S/u.test(chars[offset]) &&
          /\S/u.test(chars[offset - 1])
        )
          offset--;
        return [offset, p] as const;
      });
      for (let i = 0; i < boundaries.length; i++)
        if (boundaries[i][1] === page) {
          const offset = boundaries[i][0],
            end = boundaries[i + 1]?.[0] ?? chars.length;
          if (end > offset || chars.length === 0)
            out.push({
              id: b.id,
              sectionId: s.id,
              title: s.title,
              copy: s.copy,
              text: chars.slice(offset, end).join(""),
              offset,
              kind:
                index === (s.id === 22 ? 0 : 1)
                  ? "title"
                  : index === 0
                    ? "rubric"
                    : s.id === 22 && [1, 3, 5, 7, 9].includes(index)
                      ? "subtitle"
                      : "text",
            });
        }
    }
  return out;
}
