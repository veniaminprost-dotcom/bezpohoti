import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { validateBook, fragmentsForPage } from "../lib/book-format";
const book = validateBook(
  JSON.parse(await readFile("private/book.json", "utf8")),
);
const fragments = fragmentsForPage(
  book.filter((s) => s.id === 0 && s.access === "free"),
  2,
);
if (!fragments.length || fragments.some((f) => f.sectionId !== 0))
  throw Error("Invalid public preview");
const data = {
  toc: book.map((s) => ({
    number: s.id,
    title: s.title,
    startPage: s.blocks[0].pages[0][1],
  })),
  page: {
    totalCharacters: fragments.reduce(
      (n, f) => n + Array.from(f.text).length,
      0,
    ),
    charactersBefore: 0,
    bookVersion:
      "preview-" +
      createHash("sha256")
        .update(JSON.stringify(fragments))
        .digest("hex")
        .slice(0, 16),
    pdfPage: 2,
    fragments,
  },
};
await writeFile("preview/data.json", JSON.stringify(data, null, 2) + "\n");
console.log("Public preface prepared; paid text excluded.");
