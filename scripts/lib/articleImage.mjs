/** Yazının/haberin KENDİNE ait görseli. Yoksa çağıran genel karta düşer. */
import fs from "node:fs";
import path from "node:path";
import { trCoverPngPath, trCoverSvgPath } from "./trCover.mjs";

export const GENERIC_IMAGE = "assets/og-image.svg";
export const NEWS_COVER_DIR = "assets/news";
/** Haber kapağı olan takımlar; diğer haberler `futbol` kapağını kullanır. */
export const NEWS_COVERS = { galatasaray: "Galatasaray", fenerbahce: "Fenerbahçe", besiktas: "Beşiktaş", trabzonspor: "Trabzonspor", futbol: null };

/** Türkçe yazının üretilmiş kapağı: yalnızca kendi görseli yoksa ve PNG depodaysa. */
export function trCover(column, root = process.cwd()) {
  if (column.featuredImage && column.featuredImage !== GENERIC_IMAGE) return null;
  const slug = path.basename(String(column.path || ""), ".html");
  if (!slug || !fs.existsSync(path.join(root, trCoverPngPath(slug)))) return null;
  return { png: trCoverPngPath(slug), svg: trCoverSvgPath(slug) };
}

export function coverPng(column, root) {
  const cover = trCover(column, root);
  if (cover) return cover.png;
  return column.featuredImage && column.featuredImage !== GENERIC_IMAGE ? column.featuredImage.replace(/\.svg$/i, ".png") : null;
}

export function newsCoverPng(article, root = process.cwd()) {
  const key = Object.keys(NEWS_COVERS).find((id) => NEWS_COVERS[id] && NEWS_COVERS[id] === article.team) || "futbol";
  const file = `${NEWS_COVER_DIR}/${key}.png`;
  return fs.existsSync(path.join(root, file)) ? file : null;
}
