#!/usr/bin/env node
/**
 * İNGİLİZCE KÖŞE YAZISI PAYLAŞIM KARTLARI — SVG üretimi.
 *
 * Her yayımlanmış İngilizce köşe yazısı için `assets/columns/en/<slug>.svg`
 * yazar (başlık, bölüm, ABD biçiminde tarih). PNG eşi için ardından:
 *
 *   node scripts/generate-en-column-covers.mjs
 *   node scripts/generate-og-images.mjs        (tarayıcı ister)
 *
 * PNG'ler depoya işlenir. PNG'si olmayan yeni bir yazı paylaşımda genel
 * İngilizce karta düşer; yani bu adımı unutmak sayfayı bozmaz, yalnızca
 * kart başlıksız kalır.
 *
 * Yayından kalkan yazıların SVG/PNG'leri silinir.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { EN_COVER_DIR, enColumnCoverSvg } from "./lib/enShareCard.mjs";
import { teamOfWeekPitchSvg } from "./lib/teamOfWeekPitch.mjs";

const require = createRequire(import.meta.url);
const root = process.cwd();
const { publishedColumns } = require("../services/columnService.js");

export function englishColumnCovers(store) {
  const { columns } = publishedColumns(store, { locale: "en" });
  return columns
    .filter((column) => column.hasEnglish && column.path)
    .map((column) => {
      const slug = path.basename(column.path, ".html");
      return {
        slug,
        // Haftanın 11'i yazısında paylaşım kartı yerine saha dizilişi.
        svg: (column.teamOfWeek && teamOfWeekPitchSvg(column.teamOfWeek, "en")) || enColumnCoverSvg({
          title: column.title,
          section: column.articleSection,
          date: String(column.date || "").slice(0, 10)
        })
      };
    });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const store = JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8"));
  const covers = englishColumnCovers(store);
  const dir = path.join(root, EN_COVER_DIR);
  fs.mkdirSync(dir, { recursive: true });
  let written = 0;
  for (const { slug, svg } of covers) {
    const file = path.join(dir, `${slug}.svg`);
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === svg) continue;
    fs.writeFileSync(file, svg);
    written += 1;
  }
  const expected = new Set(covers.map((cover) => cover.slug));
  let removed = 0;
  for (const base of [root, path.join(root, "public")]) {
    const target = path.join(base, EN_COVER_DIR);
    if (!fs.existsSync(target)) continue;
    for (const file of fs.readdirSync(target)) {
      if (expected.has(file.replace(/\.(svg|png)$/, ""))) continue;
      fs.unlinkSync(path.join(target, file));
      removed += 1;
    }
  }
  console.log(`generate-en-column-covers: ${covers.length} yazı, ${written} SVG yazıldı, ${removed} eski dosya silindi`);
}
