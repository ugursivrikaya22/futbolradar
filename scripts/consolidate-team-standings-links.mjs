#!/usr/bin/env node
/**
 * TAKIM PUAN DURUMU SAYFALARINDA TEK "İLGİLİ SAYFALAR" BÖLÜMÜ.
 *
 * Bir takımın `/<takım>-puan-durumu` sayfasında üç ayrı adım bağlantı
 * bloğu yazıyordu:
 *   1. üretici (generate-team-standings-pages.mjs) — kartlı ızgara,
 *   2. inject-team-cluster-links.mjs — "İlgili sayfalar" listesi,
 *   3. inject-related-pages.mjs — ikinci bir "İlgili sayfalar" listesi.
 * Aynı hedef hem `trabzonspor-maclari.html` hem `/trabzonspor-maclari`
 * olarak, birkaç kez görünüyordu.
 *
 * Bu adım (son işlem zincirinde related-pages'ten SONRA) üçünü tek
 * bölümde birleştirir: ızgara kalır, başlığı "İlgili sayfalar" olur, diğer
 * iki bloktaki YENİ hedefler ızgaraya eklenir, iki blok boşaltılır (işaretler
 * kalır, adım idempotent). Ardından sayfadaki TÜM iç bağlantılar hedef
 * sayfanın kendi `<link rel="canonical">` yoluna çevrilir; aynı hedefe giden
 * ikinci bağlantı ızgaradan düşer.
 *
 *   node scripts/consolidate-team-standings-links.mjs [--check]
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const CHECK_ONLY = process.argv.includes("--check");
const SITE = "https://www.futbolradar.com";
const GRID_SECTION = /<section class="trend-section"( data-related-links)?>\s*<div class="section-head"><div class="section-title"><span class="section-kicker">İç bağlantılar<\/span><h2>(?:İlgili ekranlar|İlgili sayfalar)<\/h2>[\s\S]*?<div class="trend-link-grid">([\s\S]*?)<\/div>\s*<\/section>/;
const CLUSTER_BLOCK = /(<!-- team-cluster:start -->)([\s\S]*?)(<!-- team-cluster:end -->)/;
const RELATED_BLOCK = /(<!-- related-pages:start -->)([\s\S]*?)(<!-- related-pages:end -->)/;

const canonicalCache = new Map();

/** İç bağlantının hedef dosyası (sayfa yoluna göre çözülür); yoksa null. */
function targetFile(pagePath, href) {
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) return null;
  const url = new URL(href.replace(/&amp;/g, "&"), `${SITE}/${pagePath}`);
  if (url.origin !== SITE) return null;
  const clean = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const candidates = clean === "" ? ["index.html"] : [clean, `${clean}.html`, path.posix.join(clean, "index.html")];
  for (const candidate of candidates) {
    const file = path.join(root, candidate);
    if (candidate.endsWith(".html") && fs.existsSync(file) && fs.statSync(file).isFile()) return { file, url };
  }
  return null;
}

function canonicalPathOf(file) {
  if (canonicalCache.has(file)) return canonicalCache.get(file);
  let value = null;
  try {
    const head = fs.readFileSync(file, "utf8").slice(0, 20000);
    const match = /<link\s+rel="canonical"\s+href="([^"]+)"/i.exec(head);
    if (match && match[1].startsWith(SITE)) value = new URL(match[1]).pathname || "/";
  } catch {
    value = null;
  }
  canonicalCache.set(file, value);
  return value;
}

/** href → kanonik yol (+ sorgu/çapa korunur). Çözülemezse olduğu gibi. */
export function canonicalHref(pagePath, href) {
  const target = targetFile(pagePath, href);
  if (!target) return href;
  const canonical = canonicalPathOf(target.file);
  if (!canonical) return href;
  return `${canonical}${target.url.search}${target.url.hash}`.replace(/&/g, "&amp;");
}

function linkKey(href) {
  return href.replace(/&amp;/g, "&").replace(/[?#].*$/, "").replace(/\.html$/, "").replace(/\/+$/, "") || "/";
}

function anchorsIn(fragment) {
  return [...fragment.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map((m) => ({ href: m[1], text: m[2].replace(/<[^>]+>/g, "").trim() }))
    .filter((a) => a.href && a.text);
}

export function consolidate(html, pagePath) {
  const grid = GRID_SECTION.exec(html);
  if (!grid) return html;
  const cluster = CLUSTER_BLOCK.exec(html);
  const related = RELATED_BLOCK.exec(html);
  let out = html;

  // 1) Tüm iç bağlantılar kanonik yola.
  out = out.replace(/(<a\b[^>]*\bhref=")([^"]+)(")/gi, (all, a, href, b) => a + canonicalHref(pagePath, href) + b);

  // 2) Izgara: tekrarları at, diğer bloklardaki yeni hedefleri ekle.
  const gridMatch = GRID_SECTION.exec(out);
  const tiles = [...gridMatch[2].matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>[\s\S]*?<\/a>/gi)];
  const seen = new Set([linkKey(`/${pagePath}`), linkKey(canonicalHref(pagePath, `/${pagePath}`))]);
  const kept = [];
  for (const tile of tiles) {
    const key = linkKey(tile[1]);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(tile[0]);
  }
  const extra = [];
  for (const block of [cluster, related]) {
    if (!block) continue;
    for (const link of anchorsIn(block[2])) {
      const href = canonicalHref(pagePath, link.href);
      const key = linkKey(href);
      if (seen.has(key)) continue;
      seen.add(key);
      extra.push(`<a href="${href}"><span>Sayfa</span><strong>${link.text}</strong></a>`);
    }
  }
  const newSection = gridMatch[0]
    .replace(/<section class="trend-section"(?: data-related-links)?>/, '<section class="trend-section" data-related-links>')
    .replace(/<h2>İlgili ekranlar<\/h2>/, "<h2>İlgili sayfalar</h2>")
    .replace(gridMatch[2], kept.join("") + extra.join(""));
  out = out.replace(gridMatch[0], newSection);

  // 3) İkinci/üçüncü "İlgili sayfalar" blokları boşaltılır (işaretler kalır).
  out = out.replace(CLUSTER_BLOCK, "$1\n$3").replace(RELATED_BLOCK, "$1\n$3");
  return out;
}

function teamStandingsPages() {
  return fs.readdirSync(root)
    .filter((name) => /^[a-z0-9-]+-puan-durumu\.html$/.test(name))
    .filter((name) => fs.readFileSync(path.join(root, name), "utf8").includes('id="team-standings-page"'));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const problems = [];
  let updated = 0;
  const pages = teamStandingsPages();
  for (const page of pages) {
    for (const file of [path.join(root, page), path.join(root, "public", page)].filter((f) => fs.existsSync(f))) {
      const original = fs.readFileSync(file, "utf8");
      const next = consolidate(original, page);
      if (next === original) continue;
      if (CHECK_ONLY) { problems.push(`${path.relative(root, file)}: bağlantı bölümü birleştirilmemiş`); continue; }
      fs.writeFileSync(file, next, "utf8");
      updated += 1;
    }
  }
  if (problems.length) {
    console.error("team-standings-links:");
    problems.forEach((p) => console.error(`  - ${p}`));
    process.exit(1);
  }
  console.log(`team-standings-links: ${pages.length} takım puan durumu sayfası, ${updated} dosya güncellendi.`);
}
