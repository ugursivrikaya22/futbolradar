#!/usr/bin/env node
/**
 * /en SAYFALARINA İNGİLİZCE PAYLAŞIM KARTI.
 *
 * Sitenin varsayılan paylaşım görseli (assets/og-image.png) Türkçe metin
 * taşıyor: "Maçları skordan önce form ve momentumla oku." /en sayfaları da
 * bu görseli kullanıyordu; ABD okuru X/Facebook/WhatsApp önizlemesinde
 * Türkçe bir kart görüyordu.
 *
 * Yirmiden fazla İngilizce üretici varsayılan görseli kendi içinde yazıyor.
 * Hepsini tek tek değiştirmek yerine bu adım, derlemenin sonunda (public'e
 * kopyalamadan hemen önce) /en altındaki HTML'de YALNIZCA varsayılan
 * görseli İngilizce eşiyle değiştirir:
 *   - https://www.futbolradar.com/assets/og-image.png → og-image-en.png
 *     (og:image, twitter:image, JSON-LD)
 *   - assets/og-image.svg → assets/og-image-en.svg (köşe yazısı kapakları)
 * Sayfaya özel görseller (maç kartları, köşe yazısı kapakları, anket)
 * olduğu gibi kalır. Adım idempotent: ikinci çalıştırma hiçbir şey değiştirmez.
 *
 *   node scripts/apply-en-og-image.mjs
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const EN_DIR = path.join(root, "en");

const REPLACEMENTS = [
  ["https://www.futbolradar.com/assets/og-image.png", "https://www.futbolradar.com/assets/og-image-en.png"],
  [/(["'(\/])((?:\.\.\/)*assets\/)og-image\.svg(["')])/g, "$1$2og-image-en.svg$3"]
];

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile() && entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}

export function applyEnglishOgImage(html) {
  let next = html;
  for (const [from, to] of REPLACEMENTS) {
    next = typeof from === "string" ? next.split(from).join(to) : next.replace(from, to);
  }
  return next;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const required of ["assets/og-image-en.png", "assets/og-image-en.svg"]) {
    if (!fs.existsSync(path.join(root, required))) {
      console.error(`apply-en-og-image: ${required} yok — önce scripts/generate-og-images.mjs`);
      process.exit(1);
    }
  }
  let changed = 0;
  const files = walk(EN_DIR);
  for (const file of files) {
    const html = fs.readFileSync(file, "utf8");
    const next = applyEnglishOgImage(html);
    if (next !== html) {
      fs.writeFileSync(file, next);
      changed += 1;
    }
  }
  console.log(`apply-en-og-image: ${files.length} /en sayfası tarandı, ${changed} sayfada İngilizce paylaşım görseli ayarlandı`);
}
