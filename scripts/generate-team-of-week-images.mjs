#!/usr/bin/env node
/**
 * HAFTANIN 11'İ SAHA GÖRSELLERİ — SVG üretimi.
 *
 * `teamOfWeek` alanı olan her yayımlanmış yazı için:
 *   • Türkçe: kaydın `featuredImage` yolu (assets/columns/<ad>.svg)
 *   • İngilizce: assets/columns/en/<en-slug>.svg (paylaşım kartı yerine saha)
 *
 * Ardından PNG eşleri (X/Facebook/WhatsApp SVG göstermez):
 *   ONLY_MISSING=1 node scripts/generate-og-images.mjs   (tarayıcı ister)
 * SVG değiştiyse eski PNG'yi silip aynı komutu çalıştırın.
 *
 * Her yeni Haftanın 11'i yazısında: kayda `teamOfWeek` + `featuredImage`
 * yazılır, bu betik ve og-image betiği çalıştırılır, SVG/PNG depoya işlenir.
 */
import fs from "node:fs";
import path from "node:path";
import { teamOfWeekPitchSvg } from "./lib/teamOfWeekPitch.mjs";

const root = process.cwd();

export function teamOfWeekImages(store) {
  const out = [];
  for (const entry of (store && store.columns) || []) {
    if (!entry || entry.status !== "published" || !entry.teamOfWeek) continue;
    const tr = teamOfWeekPitchSvg(entry.teamOfWeek, "tr");
    if (!tr) throw new Error(`teamOfWeek geçersiz (11 oyuncu, 1 kaleci olmalı): ${entry.slug}`);
    if (!/^assets\/columns\/[^/]+\.svg$/.test(entry.featuredImage || "")) {
      throw new Error(`Haftanın 11'i yazısının featuredImage alanı assets/columns/<ad>.svg olmalı: ${entry.slug}`);
    }
    out.push({ file: entry.featuredImage, svg: tr });
    if (entry.en && entry.en.slug) {
      out.push({ file: `assets/columns/en/${entry.en.slug}.svg`, svg: teamOfWeekPitchSvg(entry.teamOfWeek, "en") });
    }
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const store = JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8"));
  const images = teamOfWeekImages(store);
  let written = 0;
  for (const { file, svg } of images) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (fs.existsSync(target) && fs.readFileSync(target, "utf8") === svg) continue;
    fs.writeFileSync(target, svg);
    const png = target.replace(/\.svg$/, ".png");
    if (fs.existsSync(png)) fs.unlinkSync(png); // eskiyen PNG yeniden rasterlensin
    written += 1;
  }
  console.log(`generate-team-of-week-images: ${images.length} görsel, ${written} yazıldı`);
}
