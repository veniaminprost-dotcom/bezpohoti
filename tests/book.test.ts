import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {
  validateBook,
  fragmentsForPage,
  toUtf16,
  toCodePoints,
} from "../lib/book-format";
const source = JSON.parse(readFileSync("private/book.json", "utf8"));
describe("Рукопись и страницы", () => {
  it("проверяет все 23 раздела", () =>
    expect(validateBook(source).length).toBe(23));
  it("все 55 текстовых страниц точно собираются в исходные блоки", () => {
    const book = validateBook(source);
    const rendered = new Map<string, string>();
    for (let page = 2; page <= 56; page++) {
      const fragments = fragmentsForPage(book, page);
      expect(fragments.length > 0).toBe(true);
      for (const f of fragments)
        rendered.set(f.id, (rendered.get(f.id) || "") + f.text);
    }
    for (const s of book)
      for (const b of s.blocks)
        expect(rendered.get(b.id) === b.text, `Проверка блока ${b.id}`).toBe(
          true,
        );
  });
  it("отклоняет изменение прав и повтор ID", () => {
    const b = structuredClone(source);
    b[1].access = "free";
    expect(() => validateBook(b)).toThrow();
    const c = structuredClone(source);
    c[1].blocks[1].id = c[1].blocks[0].id;
    expect(() => validateBook(c)).toThrow();
  });
  it("смещения Unicode обратимы", () => {
    const s = "А😀е́Б";
    for (let n = 0; n <= Array.from(s).length; n++)
      expect(toCodePoints(s, toUtf16(s, n))).toBe(n);
  });
  it("сдвиг печатного перехода не теряет слово", () => {
    const b = [
      {
        id: 1,
        title: "Тест",
        access: "paid" as const,
        copy: false,
        blocks: [
          {
            id: "test",
            text: "один длинноеслово два",
            pages: [
              [0, 3],
              [9, 4],
            ] as [number, number][],
          },
        ],
      },
    ];
    expect(
      fragmentsForPage(b, 3)[0].text + fragmentsForPage(b, 4)[0].text,
    ).toBe(b[0].blocks[0].text);
    expect(fragmentsForPage(b, 4)[0].text.startsWith("длинноеслово")).toBe(
      true,
    );
  });
});
