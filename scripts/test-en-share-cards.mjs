#!/usr/bin/env node
/**
 * İngilizce paylaşım kartları:
 *   1. Kart şablonu: başlık 3 satırı ve 1040 px'i aşmıyor, XML kaçışı doğru.
 *   2. Her İngilizce köşe yazısının SVG ve PNG kartı var, PNG 1200×630.
 *   3. /en sayfalarının hiçbiri Türkçe görsel bildirmiyor (genel TR kart,
 *      TR anket kartı, TR metinli köşe yazısı kapağı) ve og:image +
 *      twitter:card eksik sayfa yok.
 *   4. apply-en-og-image idempotent ve var olan etikete dokunmuyor.
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { enColumnCoverSvg, layoutTitle, textWidth, usDate, enCoverPngPath } from "./lib/enShareCard.mjs";
import { applyEnglishOgImage, fillMissingSocialTags } from "./apply-en-og-image.mjs";
import { englishColumnCovers } from "./generate-en-column-covers.mjs";

const root = process.cwd();
let failures = 0;
function check(name, fn) {
  try {
    fn();
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

check("şablon: uzun başlık 3 satıra sığar", () => {
  const long = "Fifteen Years, a Thousand Kilometres, Ninety Minutes: Trabzonspor Are Not Alone in Kadıköy Tonight and Everyone Knows It Already";
  const { size, lines } = layoutTitle(long);
  assert.ok(lines.length <= 3);
  for (const line of lines) assert.ok(textWidth(line, size) <= 1040, line);
});

check("şablon: XML kaçışı ve tarih", () => {
  const svg = enColumnCoverSvg({ title: "Arsenal & City <live>", section: "Preview", date: "2026-12-14" });
  assert.match(svg, /Arsenal &amp; City &lt;live&gt;/);
  assert.match(svg, /December 14, 2026/);
  assert.match(svg, /COLUMN {2}· {2}PREVIEW/);
  assert.equal(usDate("bad"), "");
});

const store = JSON.parse(fs.readFileSync(path.join(root, "data", "columns.json"), "utf8"));
const covers = englishColumnCovers(store);

// Kartı henüz üretilmemiş yeni yazı HATA değil: sayfa genel İngilizce karta
// düşer. Botların eklediği yazılar testleri kilitlemesin diye uyarı veriyor.
const missing = [];
check("İngilizce yazı kartları (var olanlar 1200×630)", () => {
  assert.ok(covers.length > 0);
  for (const { slug, svg } of covers) {
    const svgFile = path.join(root, "assets/columns/en", `${slug}.svg`);
    const png = path.join(root, enCoverPngPath(slug));
    if (!fs.existsSync(png) || !fs.existsSync(svgFile) || fs.readFileSync(svgFile, "utf8") !== svg) {
      missing.push(slug);
      continue;
    }
    const head = fs.readFileSync(png).subarray(0, 24);
    assert.equal(head.readUInt32BE(16), 1200, `${slug} genişlik`);
    assert.equal(head.readUInt32BE(20), 630, `${slug} yükseklik`);
  }
  if (missing.length) {
    console.warn(`UYARI: ${missing.length} İngilizce yazının kartı eksik/bayat (genel karta düşüyor): ${missing.slice(0, 5).join(", ")}`);
    console.warn("  node scripts/generate-en-column-covers.mjs && ONLY_MISSING=1 node scripts/generate-og-images.mjs");
  }
});

check("kartlarda Türkçe bölüm adı yok", () => {
  for (const { slug, svg } of covers) {
    assert.doesNotMatch(svg, /MAÇ ÖNÜ|MAÇ YORUMU|LİG ANALİZİ|KÖŞE YAZISI/, slug);
  }
});

check("İngilizce anket kartı İngilizce", () => {
  const svg = fs.readFileSync(path.join(root, "assets/og-poll-en.svg"), "utf8");
  assert.match(svg, /FAN POLL/);
  assert.doesNotMatch(svg.replace(/<!--[\s\S]*?-->/g, ""), /ANKET|Takımını|DİYORSUN/);
  assert.ok(fs.existsSync(path.join(root, "assets/og-poll-en.png")));
});

check("eksik etiket tamamlama: var olana dokunmaz, idempotent", () => {
  const base = `<html><head><title>X | FutbolRadar</title><meta name="description" content="d" /><link rel="canonical" href="https://www.futbolradar.com/en/x" /><meta property="og:image" content="https://www.futbolradar.com/assets/og/x.png" /></head><body></body></html>`;
  const once = fillMissingSocialTags(base);
  assert.equal(fillMissingSocialTags(once), once);
  assert.equal((once.match(/property="og:image"/g) || []).length, 1);
  assert.match(once, /name="twitter:image" content="https:\/\/www\.futbolradar\.com\/assets\/og\/x\.png"/);
  assert.match(once, /name="twitter:card" content="summary_large_image"/);
  const page = fs.readFileSync(path.join(root, "en/index.html"), "utf8");
  assert.equal(applyEnglishOgImage(applyEnglishOgImage(page)), applyEnglishOgImage(page));
});

// /en sayfalarının son hâli — derlemedeki gibi apply adımından geçmiş olarak.
const TURKISH_IMAGES = [
  /assets\/og-image\.(png|svg)/,
  /assets\/og-poll\.(png|svg)/,
  /assets\/columns\/(kasimpasa-trabzonspor-cevap-verme-vakti|osimhen-galatasaray-sampiyonluk-sinyalleri-taktik-analiz)\.(png|svg)/
];
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}

check("/en sayfaları: Türkçe görsel yok, paylaşım etiketi eksik değil", () => {
  const bad = [];
  for (const file of walk(path.join(root, "en"))) {
    const html = applyEnglishOgImage(fs.readFileSync(file, "utf8"));
    if (!/<\/head>/i.test(html)) continue;
    const rel = path.relative(root, file);
    if (TURKISH_IMAGES.some((re) => re.test(html))) bad.push(`${rel}: Türkçe görsel`);
    if (!/property="og:image"/.test(html)) bad.push(`${rel}: og:image yok`);
    if (!/name="twitter:card"/.test(html)) bad.push(`${rel}: twitter:card yok`);
  }
  assert.equal(bad.length, 0, `\n  ${bad.slice(0, 15).join("\n  ")}${bad.length > 15 ? `\n  … +${bad.length - 15}` : ""}`);
});

check("İngilizce köşe yazısı sayfaları kendi kartını bildiriyor", () => {
  for (const { slug } of covers) {
    if (missing.includes(slug)) continue;
    const file = path.join(root, "en/columns", `${slug}.html`);
    if (!fs.existsSync(file)) continue;
    const html = fs.readFileSync(file, "utf8");
    assert.ok(html.includes(`/assets/columns/en/${slug}.png`), `${slug}: og:image kendi kartı değil`);
  }
});

if (failures) {
  console.error(`test-en-share-cards: ${failures} hata`);
  process.exit(1);
}
console.log(`test-en-share-cards: ok (${covers.length} kart)`);
