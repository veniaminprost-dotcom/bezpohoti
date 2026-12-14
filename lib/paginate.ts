import type { Fragment } from "./book-format";
import { toCodePoints } from "./book-format";
export type Screen = Fragment[];
/** Measures grapheme boundaries in the same DOM and font used by the reader. */
export function paginate(
  container: HTMLElement,
  fragments: Fragment[],
  height: number,
): Screen[] {
  const screens: Screen[] = [[]];
  let screenTop: number | undefined;
  for (const [i, f] of fragments.entries()) {
    const el = container.children[i] as HTMLElement,
      node = el?.firstChild;
    if (!el || !node) {
      continue;
    }
    if (!f.text) {
      screens.at(-1)!.push(f);
      continue;
    }
    const breaks = Array.from(
      new Intl.Segmenter("ru", { granularity: "word" }).segment(f.text),
    ).map((s) => s.index);
    breaks.push(f.text.length);
    let start = 0;
    const range = document.createRange();
    for (let b = 0; b < breaks.length - 1; b++) {
      const index = breaks[b];
      range.setStart(node, index);
      range.setEnd(node, Math.min(index + 1, f.text.length));
      const rect = range.getClientRects()[0];
      if (!rect) continue;
      if (screenTop === undefined) screenTop = rect.top;
      if (rect.bottom - screenTop > height && index > start) {
        screens
          .at(-1)!
          .push({
            ...f,
            text: f.text.slice(start, index),
            offset: f.offset + toCodePoints(f.text, start),
          });
        screens.push([]);
        start = index;
        screenTop = rect.top;
      } else if (
        rect.bottom - screenTop > height &&
        index === start &&
        screens.at(-1)!.length
      ) {
        screens.push([]);
        screenTop = rect.top;
      }
      // A single unbroken word can span lines: fall back to safe grapheme boundaries.
      const end = breaks[b + 1];
      range.setEnd(node, end);
      const rects = range.getClientRects();
      if (
        rects.length > 1 &&
        rects[rects.length - 1].bottom - screenTop > height
      ) {
        for (const g of new Intl.Segmenter("ru", {
          granularity: "grapheme",
        }).segment(f.text.slice(index, end))) {
          const at = index + g.index;
          range.setStart(node, at);
          range.setEnd(node, at + g.segment.length);
          const r = range.getClientRects()[0];
          if (r && r.bottom - screenTop > height && at > start) {
            screens
              .at(-1)!
              .push({
                ...f,
                text: f.text.slice(start, at),
                offset: f.offset + toCodePoints(f.text, start),
              });
            screens.push([]);
            start = at;
            screenTop = r.top;
          }
        }
      }
    }
    screens
      .at(-1)!
      .push({
        ...f,
        text: f.text.slice(start),
        offset: f.offset + toCodePoints(f.text, start),
      });
  }
  return screens.filter((s) => s.length);
}
