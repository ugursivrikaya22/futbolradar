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
 *   - assets/og-poll.png|svg → og-poll-en (anket kartı "TARAFTAR ANKETİ"
 *     yazıyordu)
 * Sayfaya özel görseller (maç kartları, köşe yazısı kapakları) olduğu gibi
 * kalır.
 *
 * EKSİK ETİKETLER: kulüp, lig ve istatistik sayfalarının bir kısmı hiç
 * og:image / twitter:card bildirmiyordu; X'te bağlantı görselsiz, düz metin
 * çıkıyordu. Bu adım YALNIZCA eksik olan etiketleri sayfanın kendi <title>,
 * description ve canonical değerlerinden tamamlar; var olanı değiştirmez.
 *
 * Adım idempotent: ikinci çalıştırma hiçbir şey değiştirmez.
 *
 *   node scripts/apply-en-og-image.mjs
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const EN_DIR = path.join(root, "en");

const REPLACEMENTS = [
  ["https://www.futbolradar.com/assets/og-image.png", "https://www.futbolradar.com/assets/og-image-en.png"],
  [/(["'(\/])((?:\.\.\/)*assets\/)og-image\.svg(["')])/g, "$1$2og-image-en.svg$3"],
  [/(["'(\/])((?:\.\.\/)*assets\/)og-poll\.(png|svg)(["')])/g, "$1$2og-poll-en.$3$4"]
];

const DOMAIN = "https://www.futbolradar.com";
const DEFAULT_IMAGE = `${DOMAIN}/assets/og-image-en.png`;

function attr(html, pattern) {
  const match = html.match(pattern);
  return match ? match[1] : "";
}

function hasMeta(html, key, name) {
  return new RegExp(`<meta\\s[^>]*${key}=["']${name.replace(/:/g, "\\:")}["']`, "i").test(html);
}

/** Eksik Open Graph / Twitter etiketlerini tamamlar; var olana dokunmaz. */
export function fillMissingSocialTags(html) {
  if (!/<\/head>/i.test(html)) return html;
  const title = attr(html, /<title>([^<]*)<\/title>/i).trim();
  const description = attr(html, /<meta\s+name=["']description["']\s+content=["']([^"']*)["']/i);
  const canonical = attr(html, /<link\s+rel=["']canonical["']\s+href=["']([^"']*)["']/i);
  const hasImage = hasMeta(html, "property", "og:image");
  const tags = [];
  const add = (key, name, value) => {
    if (value && !hasMeta(html, key, name)) tags.push(`<meta ${key}="${name}" content="${String(value).replace(/"/g, "&quot;")}" />`);
  };
  add("property", "og:type", "website");
  add("property", "og:site_name", "FutbolRadar");
  add("property", "og:url", canonical);
  add("property", "og:title", title);
  add("property", "og:description", description);
  if (!hasImage) {
    add("property", "og:image", DEFAULT_IMAGE);
    add("property", "og:image:width", "1200");
    add("property", "og:image:height", "630");
  }
  add("name", "twitter:card", "summary_large_image");
  if (!hasMeta(html, "name", "twitter:image")) {
    const ogImage = attr(html, /<meta\s+property=["']og:image["']\s+content=["']([^"']*)["']/i) || DEFAULT_IMAGE;
    add("name", "twitter:image", ogImage);
  }
  if (!tags.length) return html;
  return html.replace(/(\s*)<\/head>/i, `\n    ${tags.join("\n    ")}$1</head>`);
}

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
  return fillMissingSocialTags(next);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const required of ["assets/og-image-en.png", "assets/og-image-en.svg", "assets/og-poll-en.png", "assets/og-poll-en.svg"]) {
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
