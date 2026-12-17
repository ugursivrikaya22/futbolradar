#!/usr/bin/env node
/**
 * TIKLAMA ORANI (CTR) BAŞLIK/AÇIKLAMA GEÇERSİZ KILMALARI.
 *
 * data/ctr-meta-overrides.json içindeki her sayfa için YALNIZCA <head>
 * içindeki <title> ve <meta name="description"> değerini yazar. İçerik,
 * H1, canonical, og/twitter ve JSON-LD'ye dokunmaz. Kök ve public/
 * kopyaları birlikte güncellenir.
 *
 * Neden zincirde: sayfaların çoğu her derlemede üreticilerden yeniden
 * yazılıyor; bu adım normalize-meta'dan SONRA koştuğu için son söz onda.
 * İdempotent. Geri almak için ilgili kaydı JSON'dan silmek yeterli
 * (eski değerler kayıtta oldTitle/oldDescription olarak durur).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataFile = path.join(root, "data", "ctr-meta-overrides.json");

export function escapeText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export function escapeAttr(value) {
  return escapeText(value).replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

export function filesForUrl(url) {
  const base = String(url).replace(/^\/+/, "").replace(/\.html$/, "").replace(/\/+$/, "");
  return [base + ".html", "public/" + base + ".html"];
}

export function applyOverride(html, { title, description }) {
  const headEnd = html.search(/<\/head>/i);
  if (headEnd < 0) return html;
  let head = html.slice(0, headEnd);
  const rest = html.slice(headEnd);
  head = head.replace(/<title>[\s\S]*?<\/title>/i, "<title>" + escapeText(title) + "</title>");
  head = head.replace(/(<meta\s+name="description"\s+content=")[^"]*(")/i, (_, a, b) => a + escapeAttr(description) + b);
  return head + rest;
}

function main() {
  if (!fs.existsSync(dataFile)) return console.log("ctr-meta-overrides: veri dosyası yok, atlandı.");
  const { pages = [] } = JSON.parse(fs.readFileSync(dataFile, "utf8"));
  let changed = 0;
  let seen = 0;
  for (const page of pages) {
    for (const rel of filesForUrl(page.url)) {
      const file = path.join(root, rel);
      if (!fs.existsSync(file)) continue;
      seen += 1;
      const html = fs.readFileSync(file, "utf8");
      const next = applyOverride(html, page);
      if (next !== html) {
        fs.writeFileSync(file, next);
        changed += 1;
      }
    }
  }
  console.log("ctr-meta-overrides: " + pages.length + " sayfa, " + seen + " dosya, " + changed + " güncellendi.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
