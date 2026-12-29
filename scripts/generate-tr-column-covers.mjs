#!/usr/bin/env node
/**
 * TÜRKÇE KÖŞE YAZISI KAPAKLARI — SVG üretimi (bkz. scripts/lib/trCover.mjs).
 *
 *   node scripts/generate-tr-column-covers.mjs
 *   ONLY_MISSING=1 node scripts/generate-og-images.mjs     (PNG eşi, tarayıcı ister)
 *
 * Kendi kapağı olmayan (featuredImage boş ya da genel og-image.svg) ve
 * COVER_START'tan sonra yayımlanan yazılar kapsanır. PNG depoya işlenir;
 * PNG yoksa sayfa eski davranışla genel karta düşer.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { TR_COVER_DIR, trColumnCoverSvg } from "./lib/trCover.mjs";
import { writeVariants } from "./lib/newsHub.mjs";
import { NEWS_COVER_DIR, NEWS_COVERS } from "./lib/articleImage.mjs";

const require = createRequire(import.meta.url);
const { publishedColumns } = require("../services/columnService.js");
export const COVER_START = "2026-12-01";

export function turkishColumnCovers(store) {
  return publishedColumns(store).columns
    .filter((column) => column.path && String(column.date).slice(0, 10) >= COVER_START && (!column.featuredImage || column.featuredImage === "assets/og-image.svg"))
    .map((column) => {
      const slug = path.basename(column.path, ".html");
      return { slug, svg: trColumnCoverSvg({ slug, tags: column.tags }) };
    });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.cwd();
  const covers = turkishColumnCovers(JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8")))
    .map((cover) => ({ ...cover, dir: path.join(root, TR_COVER_DIR) }))
    // Haber sayfalarının takım kapakları (scripts/generate-news-pages.mjs).
    .concat(Object.entries(NEWS_COVERS).map(([slug, team]) => ({ slug, svg: trColumnCoverSvg({ slug: `haber-${slug}`, tags: team ? [team] : [] }), dir: path.join(root, NEWS_COVER_DIR) })));
  // Haberler sayfasındaki kartların çizimleri; sayfa içinde SVG yeter, PNG istemez.
  writeVariants(root, trColumnCoverSvg);
  let written = 0;
  for (const { slug, svg, dir } of covers) {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${slug}.svg`);
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === svg) continue;
    fs.writeFileSync(file, svg);
    // Çizim değiştiyse eski PNG bayattır; ONLY_MISSING yeniden üretsin.
    fs.rmSync(path.join(dir, `${slug}.png`), { force: true });
    written += 1;
  }
  console.log(`generate-tr-column-covers: ${covers.length} kapak, ${written} SVG yazıldı`);
}
