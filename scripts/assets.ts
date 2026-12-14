import sharp from "sharp";
import { mkdir, copyFile } from "node:fs/promises";
await mkdir("public/art", { recursive: true });
await mkdir("public/fonts", { recursive: true });
for (const name of ["cover", "hands", "hands-realistic-v2"])
  for (const width of [480, 960, 1536]) {
    await sharp(`art/${name}.png`)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toFile(`public/art/${name}-${width}.webp`);
    await sharp(`art/${name}.png`)
      .resize({ width, withoutEnlargement: true })
      .avif({ quality: 65 })
      .toFile(`public/art/${name}-${width}.avif`);
  }
for (const font of ["literata", "golos-text"])
  for (const subset of ["latin", "cyrillic"])
    await copyFile(
      `node_modules/@fontsource-variable/${font}/files/${font}-${subset}-wght-normal.woff2`,
      `public/fonts/${font}-${subset}.woff2`,
    );
for (const font of ["literata", "golos-text"])
  await copyFile(
    `node_modules/@fontsource-variable/${font}/LICENSE`,
    `public/fonts/${font}-LICENSE.txt`,
  );
console.log("Изображения и локальные шрифты готовы");
